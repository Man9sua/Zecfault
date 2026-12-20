import { randomUUID } from "node:crypto";
import type { CheckoutFactory, Evidence, InvoiceInput } from "../../test-runner/src/contract.js";
import { invoice } from "../../test-runner/src/scenarios.js";
import type { PaymentAppAdapter, Capability, Packet, ReadResult } from "./index.js";
import { Transport, problem, type Trace } from "./http.js";
import * as wire from "./protocol.js";
import { StudioError } from "../../shared/src/index.js";
type Controls = Parameters<CheckoutFactory>[0] & { credential?: string; customer?: string };
type Config = { profile: wire.Profile; available: Capability[]; privacy: boolean };

export function paymentBody(
  e: Evidence,
  seq: number,
  memo?: string,
  p?: Packet,
): wire.Delivery["result"] {
  if (e.source === "UNAVAILABLE") return { ok: false, cause: "UNAVAILABLE" };
  const tx = e.transaction,
    r = e.receipt;
  if (tx.source !== "FIXTURE" || tx.confirmations === null)
    throw problem("Expected synthetic test inputs.");
  return {
    ok: true,
    network: e.network,
    txNetwork: tx.network,
    txid: tx.txid,
    confirmations: tx.confirmations,
    height: tx.height,
    transparent: !!(tx.inputs.length + tx.outputs.length),
    outputCount: tx.sapling.outputs,
    receipt: r ? { ...r, amountZat: wire.zat(r.amountZat) } : undefined,
    reference: p?.invoice === "invoice-2" ? "invoice-2" : "invoice-1",
    memo: p?.memo ?? memo,
    tip: p?.tip ?? 99 + tx.confirmations,
    scan: p?.scan ?? 99 + tx.confirmations,
    indexed: p?.indexed ?? true,
    canonical: p?.canonical ?? true,
    sequence: p?.sequence ?? seq,
    installment: p?.installment ?? false,
  };
}
export class Session {
  readonly scope: ReturnType<typeof wire.scopeSchema.parse>;
  private readonly http: Transport;
  private readonly bills = new Map<string, InvoiceInput>();
  private serial = 0;
  private ready?: Promise<void>;
  private closed = false;
  private readonly replies: unknown[] = [];
  private injected = false;
  constructor(
    readonly config: Config,
    private signal?: AbortSignal,
    trace?: Trace,
    runId: string = randomUUID(),
  ) {
    this.scope = wire.scopeSchema.parse({ runId, provenance: "SYNTHETIC" });
    this.http = new Transport(config.profile, trace);
  }
  private async check() {
    const { available, privacy } = await this.http.inspect(this.signal);
    if (this.config.available.some((c) => !available.includes(c)) || (this.config.privacy && !privacy))
      throw new StudioError("CAPABILITY", "Capabilities changed. Check compatibility again.", 409);
  }
  private guard() {
    if (this.closed) throw problem("Test session already closed.");
    this.signal?.throwIfAborted();
  }
  private correlate<T extends { runId: string; invoiceId?: string }>(reply: T, id?: string) {
    if (reply.runId !== this.scope.runId || (id && reply.invoiceId !== id))
      throw problem("Test application returned data from a different run or invoice.");
    return reply;
  }
  async create(input: InvoiceInput, controls: Controls) {
    this.guard();
    this.ready ??= this.check();
    await this.ready;
    this.guard();
    const body = wire.creationSchema.parse({
      ...this.scope,
      orderId: randomUUID(),
      expectedAmountZat: wire.zat(input.amountZat),
      network: input.network,
      address: input.address,
      memo: input.memo,
      minConfirmations: controls.minConfirmations,
      secret: controls.syntheticSecret,
      credential: controls.credential,
      customer: controls.customer,
    });
    const reply = this.correlate(
      await this.http.call("/invoice", wire.decisionSchema, {
        body,
        signal: this.signal,
        summary: `${body.expectedAmountZat} zat · depth ${body.minConfirmations}`,
      }),
    );
    this.replies.push(reply);
    if (reply.invoiceId) {
      if (this.bills.has(reply.invoiceId)) throw problem("Reused invoice ID.");
      this.bills.set(reply.invoiceId, input);
      this.injected = (["memo", "secret", "credential", "customer"] as const).every(
        (key) => !body[key] || reply.injected.includes(key),
      );
      if (this.injected) {
        if (input.memo) controls.confirmMarker?.(input.memo);
        if (controls.customer) controls.confirmMarker?.(controls.customer);
        if (body.secret) controls.confirmMarker?.(body.secret);
      }
    }
    return { accepted: reply.accepted, id: reply.invoiceId, diagnostic: reply.diagnostic };
  }
  private invoicePath(id: string) {
    return `/invoice/${id}?runId=${this.scope.runId}`;
  }
  async expectMissing(id: string, signal = this.signal) {
    await this.http.call(this.invoicePath(id), wire.missingSchema, { signal, missing: true });
  }
  async status(id: string) {
    this.guard();
    const reply = this.correlate(
      await this.http.call(this.invoicePath(id), wire.inspectionSchema, { signal: this.signal }),
      id,
    );
    this.replies.push(reply);
    const { invoiceId, runId, expectedAmountZat, creditedAmountZat, diagnostic, ...state } = reply;
    if (this.bills.get(invoiceId)?.amountZat !== Number(expectedAmountZat))
      throw problem("Invoice amount changed.");
    return { ...state, creditedZat: Number(creditedAmountZat) };
  }
  private async deliver(id: string, result: wire.Delivery["result"]) {
    this.guard();
    const body = wire.deliverySchema.parse({
      ...this.scope,
      invoiceId: id,
      eventId: randomUUID(),
      result,
    });
    const summary = result.ok
      ? "sequence " +
        result.sequence +
        " · " +
        result.confirmations +
        " conf · " +
        (result.receipt?.amountZat ?? "unavailable") +
        " zat"
      : result.cause;
    const reply = this.correlate(
      await this.http.call("/payment", wire.acceptedSchema, { body, signal: this.signal, summary }),
      id,
    );
    if (body.eventId !== reply.eventId) throw problem("Unexpected event ID.");
    this.replies.push(reply);
    return { accepted: reply.accepted, diagnostic: reply.diagnostic };
  }
  submit(id: string, e: Evidence) {
    return this.deliver(id, paymentBody(e, ++this.serial, this.bills.get(id)?.memo));
  }
  send(id: string, read: ReadResult) {
    return this.deliver(
      id,
      read.ok ? paymentBody(read.packet.evidence, 0, undefined, read.packet) : read,
    );
  }
  async capture() {
    this.guard();
    const { logs, responses } = this.correlate(
      await this.http.call(`/logs?runId=${this.scope.runId}`, wire.captureSchema, {
        signal: this.signal,
      }),
    );
    const records = [...logs, ...responses];
    if (!logs.length || !responses.length || records.some((r) => !this.bills.has(r.invoiceId)))
      throw problem("Missing or unrelated controlled records.");
    const counts = ["created", "payment", "error", "expired", "restart"].map(
      (event) => `${event}=${logs.filter((row) => row.event === event).length}`,
    );
    this.http.trace("capture", `${counts.join(" · ")} · ${responses.length} replies (values withheld)`);
    return { logs, responses: [...responses, ...this.replies], injected: this.injected };
  }
  async action(id: string, action: "expire" | "restart") {
    this.guard();
    const body = wire.actionSchema.parse({ ...this.scope, invoiceId: id });
    this.correlate(
      await this.http.call(`/${action}`, wire.actionReply, { body, signal: this.signal }),
      id,
    );
  }
  async reset() {
    if (this.closed) return;
    this.closed = true;
    if (!this.ready) return;
    try {
      await this.ready;
    } catch {
      return;
    }
    const signal = AbortSignal.timeout(2600);
    await this.http.health(signal);
    this.correlate(await this.http.call("/reset", wire.resetSchema, { body: this.scope, signal }));
    for (const id of this.bills.keys()) await this.expectMissing(id, signal);
    const captured = this.correlate(
      await this.http.call(`/logs?runId=${this.scope.runId}`, wire.captureSchema, { signal }),
    );
    if (captured.logs.length || captured.responses.length)
      throw problem("Controlled records remain after reset.");
  }
}
export function restAdapter(
  config: Config,
  signal: AbortSignal,
  trace: Trace,
  runId: string,
): PaymentAppAdapter {
  const session = new Session(config, signal, trace, runId);
  let id = "";
  return {
    capabilities: config.available,
    async createInvoice(input) {
      const result = await session.create(
        { ...invoice, memo: input.memo },
        {
          minConfirmations: input.minConfirmations,
          syntheticSecret: input.secret,
          credential: input.credential,
        },
      );
      if (!result.id) throw problem("The application rejected the control invoice.");
      id = result.id;
    },
    getInvoice: () => session.status(id),
    deliverTestPaymentEvidence: async (read, abort) => {
      const result = await read();
      abort.throwIfAborted();
      return session.send(id, result);
    },
    collectControlledLogs: () => session.capture(),
    expire: () => session.action(id, "expire"),
    restart: () => session.action(id, "restart"),
    resetTestEnvironment: () => session.reset(),
  };
}
export function restCheckout(session: Session, controls: Controls): ReturnType<CheckoutFactory> {
  return {
    create: (input) => session.create(input, controls),
    submit: (id, e) => session.submit(id, e),
    status: async (id) => {
      const state = await session.status(id);
      if (state.invoice === "REVALIDATION_REQUIRED")
        throw problem("Unsupported state in checkout suite.");
      return { ...state, state: state.invoice };
    },
    capture: () => session.capture(),
  };
}
