import { setTimeout as wait } from "node:timers/promises";
import { referenceCheckout } from "../../../apps/demo-checkout/src/recovery.js";
import { openProxy, transport } from "../../../apps/fault-proxy/src/index.js";
import type { Fault } from "../../fault-engine/src/index.js";
import { audit, settled } from "../../invariant-engine/src/index.js";
import {
  type Packet,
  type PaymentAppAdapter,
  type ReadResult,
  requiredCapabilities,
  snapshotSchema,
} from "../../payment-adapters/src/index.js";
import { type RunTarget, targetSchema, StudioError } from "../../shared/src/index.js";
import { configHash, parseScenario } from "./catalog.js";
import { downstream, makePacket, type Portion, upstream } from "./fixtures.js";
import type {
  Event,
  FaultReport,
  FaultRun,
  Observation,
  Scenario,
  Snapshot,
  Source,
  Step,
} from "./model.js";

export { catalog, configHash, parseScenario, scenarioSchema } from "./catalog.js";
export { formatRun } from "../../evidence-engine/src/index.js";

export interface Integration {
  id: string;
  name: string;
  version: string;
  capabilities: PaymentAppAdapter["capabilities"];
  create: (
    signal: AbortSignal,
    trace: (kind: string, detail: string) => void,
    runId: string,
  ) => PaymentAppAdapter;
}
export function startRun(
  input: Scenario,
  requested: RunTarget[],
  signal?: AbortSignal,
  integration?: Integration,
) {
  const scenario = parseScenario(input);
  const targets = requested.map((t) => (integration?.id === t ? t : targetSchema.parse(t)));
  if (integration) {
    const missing = requiredCapabilities(scenario.steps).filter(
      (cap) => !integration.capabilities.includes(cap),
    );
    if (missing.length)
      throw new StudioError("CAPABILITY", `Unsupported capability · ${missing.join(", ")}`, 409);
  }
  if (!targets.length || new Set(targets).size !== targets.length)
    throw new StudioError("TARGET", "Choose one or both local checkouts.");
  const view: FaultRun = {
    schemaVersion: 1,
    provenance: integration ? "SYNTHETIC" : "FIXTURE",
    id: crypto.randomUUID(),
    scenario,
    targets,
    state: "RUNNING",
    reports: [],
    timelines: targets.map(() => []),
    completed: 0,
    total: scenario.steps.length * targets.length,
  };
  const done = Promise.all(
    targets.map((name, i) =>
      run(
        scenario,
        () => referenceCheckout(targetSchema.parse(name)),
        signal,
        name,
        view.timelines[i] ?? [],
        () => {
          view.completed++;
        },
        integration?.id === name ? integration : undefined,
        view.id,
      ),
    ),
  ).then((reports) => {
    view.reports = reports;
    view.state = reports.some((r) => r.status === "ERROR")
      ? "ERROR"
      : reports.some((r) => r.status === "CANCELLED")
        ? "CANCELLED"
        : "COMPLETE";
    return view;
  });
  return { view, done };
}
export function executeScenario(input: Scenario, create: () => PaymentAppAdapter, signal?: AbortSignal) {
  return run(parseScenario(input), create, signal, "custom", [], () => {});
}

function bounded<T>(task: Promise<T>, signal: AbortSignal) {
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    task.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}

async function run(
  s: Scenario,
  create: () => PaymentAppAdapter,
  cancel: AbortSignal | undefined,
  target: FaultReport["target"],
  timeline: Event[],
  advance: () => void,
  integration?: Integration,
  runId?: string,
): Promise<FaultReport> {
  const start = performance.now();
  const elapsed = () => Math.round(performance.now() - start);
  const report: FaultReport = {
    id: crypto.randomUUID(),
    scenario: s,
    hash: configHash(s),
    target,
    ...(integration
      ? {
          adapterVersion: integration.version,
          application: integration.name,
          provenance: "SYNTHETIC" as const,
        }
      : { provenance: "FIXTURE" as const }),
    environment: integration
      ? `Isolated test application · ${integration.version}`
      : transport.environment,
    level: "FIXTURE_SIMULATION",
    status: "ERROR",
    started: new Date().toISOString(),
    ended: "",
    durationMs: 0,
    recoveryMs: null,
    timeline,
    assertions: [],
    cleaned: false,
    final: null,
    limitations: [
      transport.limitation,
      "No consensus reorganization, live wallet verification, funds or external fulfillment.",
      "Privacy checks cover supplied markers in controlled logs and replies only.",
    ],
  };
  const stop = new AbortController();
  const deadline = AbortSignal.timeout(s.timeoutMs);
  const signal = AbortSignal.any([stop.signal, deadline, ...(cancel ? [cancel] : [])]);
  let step = 0,
    sequence = 0,
    closed = false;
  let fault: Fault | undefined, portion: Portion, removedAt: number | undefined;
  let proxy: Awaited<ReturnType<typeof openProxy<Packet>>> | undefined;
  let adapter: PaymentAppAdapter | undefined;
  const memo = `SYNTHETIC_MEMO_${crypto.randomUUID()}`,
    secret = `SYNTHETIC_KEY_${crypto.randomUUID()}`,
    credential = `SYNTHETIC_CREDENTIAL_${crypto.randomUUID()}`;
  const replies: unknown[] = [];
  let received = false,
    prepared: Packet | undefined,
    last: Packet | undefined;
  function emit(
    kind: string,
    detail: string,
    source: Source = "MOCK",
    extra: Partial<Pick<Event, "state" | "observation">> = {},
  ) {
    if (!closed)
      timeline.push({
        seq: timeline.length + 1,
        at: new Date().toISOString(),
        elapsedMs: elapsed(),
        step,
        kind,
        detail,
        source,
        ...extra,
      });
  }
  function observe(o: Observation) {
    emit("observation", `${o.layer} / ${o.evidenceType}`, o.source, { observation: o });
  }
  const assertions = audit(s.minConfirmations, memo, (a) => {
    report.assertions.push({ step, ...a, eventSeq: timeline.length + 1 });
    emit("assert", `${a.id} ${a.pass ? "PASS" : "FAIL"} / ${a.observed}`);
  });
  async function snapshot(app: PaymentAppAdapter) {
    const state = snapshotSchema.parse(await bounded(app.getInvoice(), signal));
    report.final = state;
    emit("state", `${state.invoice} / ${state.reason}`, integration ? "SYNTHETIC" : "MOCK", { state });
    return state;
  }
  function clear() {
    if (!fault) return;
    proxy?.clear();
    emit("fault-off", `${fault.type} / ${fault.target}`, fault.target === "events" ? "MOCK" : "FIXTURE");
    removedAt =
      report.final && !settled(report.final) && report.final.reason !== "PARTIAL"
        ? elapsed()
        : undefined;
    fault = undefined;
  }

  async function send(app: PaymentAppAdapter, packet: Packet, dropAcknowledgment = false) {
    signal.throwIfAborted();
    const before = report.final;
    if (!before || !proxy) throw Error();
    const service = proxy;
    let requested = false;
    let observed: ReadResult | undefined;
    const response = await bounded(
      app.deliverTestPaymentEvidence(async () => {
        if (requested) throw Error("Provider already read");
        requested = true;
        const index = await service.read("indexer", packet);
        const wallet = index.ok ? await service.read("wallet-rpc", index.body) : index;
        signal.throwIfAborted();
        const result: ReadResult = wallet.ok ? { ok: true, packet: wallet.body } : wallet;
        observed = structuredClone(result);
        upstream(packet, observed, index.ok, observe);
        if (!result.ok) emit("request-error", result.cause, "UNAVAILABLE");
        else if (
          result.packet.evidence.receipt &&
          result.packet.indexed &&
          result.packet.canonical &&
          result.packet.scan >= (result.packet.evidence.transaction.height ?? 0)
        )
          received = true;
        return result;
      }, signal),
      signal,
    );
    if (!observed || response === undefined) throw Error("Unobserved delivery");
    replies.push(response);
    const state = await snapshot(app);
    downstream(state, observe);
    assertions.inspect(before, state, observed);
    if (dropAcknowledgment) {
      emit("lost-response", "Application reply withheld after processing");
      return undefined;
    }
    return response;
  }
  async function deliver(app: PaymentAppAdapter, action: Step) {
    const type = fault?.type;
    const before = report.final;
    if (!before || !prepared) throw Error();
    const packet = makePacket(
      ++sequence,
      prepared.memo,
      action.depth ?? s.minConfirmations,
      portion,
      type,
      prepared.evidence.transaction.txid,
    );
    const sendCopy = () => send(app, structuredClone(packet));
    if (type === "missing") {
      emit("dropped", "Notification suppressed");
      assertions.inspect(before, await snapshot(app), undefined);
    } else {
      if (type === "delay") {
        emit("delay", `Holding notification for ${fault?.delayMs} ms`);
        await wait(fault?.delayMs, undefined, { signal });
      }
      const count = fault?.count ?? 1;
      const older = type === "out-of-order" ? makePacket(packet.sequence, memo, 1, portion) : undefined;
      if (older) packet.sequence = ++sequence;
      emit(
        "delivery",
        `${action.action} / sequence ${sequence} / ${type ?? "normal"} / ${count} scheduled`,
        "FIXTURE",
      );
      if (type === "concurrent") {
        await Promise.all(Array.from({ length: count }, sendCopy));
      } else if (older) {
        await sendCopy();
        emit("late-event", `Delivering older sequence ${older.sequence}`, "FIXTURE");
        await send(app, older);
      } else if (type === "lost-response") {
        const ack = await send(app, structuredClone(packet), true);
        if (ack === undefined) {
          emit("retry", "No acknowledgment received. Retrying the same notification.");
          await sendCopy();
        }
      } else {
        for (let i = 0; i < count; i++) await sendCopy();
        if (type === "replay") {
          emit(type, "Resubmitting a captured fixture.");
          await send(app, structuredClone(last ?? packet));
        }
      }
      last = packet;
    }
    const state = report.final;
    if (!state || !action.expect) throw Error();
    assertions.check("expected-state", action.expect, state.invoice, state.invoice === action.expect);
    if (action.action === "reconcile") emit("reconcile", `Reconciliation completed / ${state.invoice}`);
    if (!fault && removedAt !== undefined && settled(state) && report.assertions.every((a) => a.pass)) {
      report.recoveryMs = elapsed() - removedAt;
      emit("recovery", `Consistent settlement ${report.recoveryMs} ms after removal`);
      removedAt = undefined;
    }
  }
  async function perform(app: PaymentAppAdapter, action: Step) {
    emit("step", action.action);
    switch (action.action) {
      case "create": {
        await bounded(
          app.createInvoice({ memo, secret, credential, minConfirmations: s.minConfirmations }),
          signal,
        );
        const snap = await snapshot(app);
        assertions.check(
          "isolation",
          "New invoice, empty ledger and no delivery",
          `${snap.invoice} / ${snap.ledger} / ${snap.credits} credits`,
          snap.invoice === "CREATED" &&
            snap.ledger === "EMPTY" &&
            !snap.credits &&
            !snap.creditedZat &&
            !snap.fulfillments,
        );
        break;
      }
      case "prepare":
        prepared = makePacket(0, memo, 0, undefined);
        observe({
          layer: "broadcast",
          source: "FIXTURE",
          network: "testnet",
          timestamp: new Date().toISOString(),
          height: null,
          scanHeight: null,
          confirmations: null,
          evidenceType: `Simulated Sapling broadcast · ${prepared.evidence.transaction.txid}`,
          validation: "OBSERVED",
          limitations: "Prepared locally. No transaction sent.",
        });
        break;
      case "wait":
        await wait(action.ms, undefined, { signal });
        break;
      case "activate":
        if (!action.fault || !proxy) throw Error();
        fault = action.fault;
        proxy.activate(fault);
        emit(
          "fault-on",
          `${fault.type} / ${fault.target}`,
          fault.target === "events" ? "MOCK" : "FIXTURE",
        );
        break;
      case "clear":
        clear();
        break;
      case "reconcile":
      case "deliver":
        await deliver(app, action);
        break;
      case "expire":
      case "restart": {
        const fn = app[action.action],
          prior = report.final;
        if (!fn || !prior) throw Error();
        await bounded(fn.call(app), signal);
        const now = await snapshot(app);
        if (action.action === "restart")
          assertions.check(
            "restart",
            "Reload invoice and financial records",
            now.invoice,
            (Object.keys(prior) as (keyof Snapshot)[]).every(
              (key) => key === "reason" || prior[key] === now[key],
            ),
          );
        else
          assertions.check(
            "expiry",
            "Expire unpaid invoice",
            now.invoice,
            now.invoice === (prior.credits ? prior.invoice : "EXPIRED"),
          );
        break;
      }
      case "partial":
      case "remainder":
        portion = action.action;
        break;
    }
  }
  try {
    if (integration) {
      report.limitations.push(
        "Synthetic payment evidence exercises application behavior only. Repeated notifications are not an on-chain double spend.",
      );
      emit("adapter", `${integration.version} · ${integration.name} · ${runId}`, "SYNTHETIC");
    }
    adapter = integration
      ? integration.create(signal, (kind, detail) => emit(kind, detail, "SYNTHETIC"), runId ?? report.id)
      : create();
    signal.throwIfAborted();
    const missing = requiredCapabilities(s.steps).filter((c) => !adapter?.capabilities.includes(c));
    if (missing.length) {
      report.status = "SKIP";
      report.limitations.push(`Unsupported capabilities: ${missing.join(", ")}`);
      emit("skip", "Adapter capabilities unavailable", "UNAVAILABLE");
    } else {
      proxy = await openProxy<Packet>(s.seed, signal, (msg) => emit("transport", msg));
      for (const action of s.steps) {
        signal.throwIfAborted();
        step++;
        await perform(adapter, action);
        advance();
      }
      const capture = await bounded(Promise.resolve(adapter.collectControlledLogs()), signal);
      if (
        !Array.isArray(capture.logs) ||
        !Array.isArray(capture.responses) ||
        !capture.responses.length ||
        capture.injected !== true
      )
        throw Error("Missing capture");
      assertions.privacy(
        [memo, secret, credential],
        capture.logs,
        [...capture.responses, ...replies],
        capture.injected,
      );
      report.status = report.assertions.some((a) => !a.pass) ? "FAIL" : received ? "PASS" : "SKIP";
      if (!received)
        report.limitations.push("No available wallet receipt. Positive verification was not exercised.");
    }
  } catch (error) {
    report.status = cancel?.aborted ? "CANCELLED" : "ERROR";
    const message = cancel?.aborted
      ? "Cancelled by caller"
      : deadline.aborted
        ? "Scenario timeout"
        : error instanceof StudioError
          ? error.message
          : "Adapter, transport or capture unavailable";
    report.limitations.push(message);
    emit("error", message, "UNAVAILABLE");
  } finally {
    clear();
    stop.abort();
    const cleanup = await Promise.allSettled([
      proxy?.close(),
      bounded(
        Promise.resolve().then(() => adapter?.resetTestEnvironment()),
        AbortSignal.timeout(integration ? 3200 : 1000),
      ),
    ]);
    report.cleaned = !proxy?.listening && cleanup.every((a) => a.status === "fulfilled");
    if (!report.cleaned) {
      report.status = "ERROR";
      report.limitations.push("Cleanup incomplete. Check the test run in the connected store.");
    }
    emit("cleanup", report.cleaned ? transport.cleaned : "Cleanup failed");
    closed = true;
    report.ended = new Date().toISOString();
    report.durationMs = elapsed();
  }
  return report;
}
