import { checkout, checkoutStorage } from "./index.js";
import type { PaymentAppAdapter } from "../../../packages/payment-adapters/src/index.js";
import { initial, recoveryPolicy } from "../../../packages/recovery-engine/src/index.js";
import type { Target } from "../../../packages/shared/src/index.js";
import type { Checkout } from "../../../packages/test-runner/src/contract.js";
import { invoice, payment } from "../../../packages/test-runner/src/scenarios.js";

export function referenceCheckout(mode: Target): PaymentAppAdapter {
  const unsafe = mode === "vulnerable";
  let state = initial(),
    storage = checkoutStorage(),
    clock = 0,
    lastSequence = 0;
  let current: Checkout | undefined,
    id = "",
    memo = "",
    credential = "",
    secret = "",
    min = 0;
  const markers = new Set<string>(),
    logs: unknown[] = [],
    responses: unknown[] = [];
  function app() {
    if (!current) throw Error("Invoice not initialized");
    return current;
  }
  function boot() {
    current = checkout(
      mode,
      () => clock,
      storage,
    )({ minConfirmations: min, syntheticSecret: secret, confirmMarker: (value) => markers.add(value) });
  }
  async function flush() {
    const capture = await app().capture();
    logs.push(...capture.logs);
    responses.push(...capture.responses);
  }
  function respond(body: unknown) {
    responses.push(body);
    return body;
  }
  return {
    capabilities: ["receipt", "parallel", "capture", "revalidation", "expiry", "restart", "partial"],
    async createInvoice(input) {
      ({ memo, secret, credential, minConfirmations: min } = input);
      if (!/^SYNTHETIC_CREDENTIAL_[a-f0-9-]{36}$/.test(credential))
        throw Error("Synthetic credential required");
      markers.add(credential);
      boot();
      const created = await app().create({ ...invoice, memo });
      if (!created.id) throw Error("Invoice refused");
      id = created.id;
    },
    async getInvoice() {
      return { ...state };
    },
    async expire() {
      clock += 900001;
      if ((await app().status(id)).state === "EXPIRED") {
        Object.assign(state, {
          invoice: "EXPIRED",
          payment: "EXPIRED",
          reason: "EXPIRED",
          verified: false,
        });
      }
    },
    async restart() {
      await flush();
      storage = structuredClone(storage);
      state = structuredClone(state);
      boot();
      const view = await app().status(id);
      if (view.credits !== state.credits || view.creditedZat !== state.creditedZat)
        throw Error("Restore failed");
      state.reason = "RESTORED";
    },
    async deliverTestPaymentEvidence(read, signal) {
      const result = await read();
      signal.throwIfAborted();
      let failure: unknown;
      if (!result.ok) {
        logs.push(unsafe ? { error: result.cause, credential, memo } : { error: result.cause });
        failure = respond(unsafe ? { error: result.cause, secret } : { error: result.cause });
        if (!unsafe) {
          if (state.invoice !== "EXPIRED")
            Object.assign(state, {
              invoice: "UNKNOWN",
              payment: "UNKNOWN",
              reason: result.cause,
              verified: false,
            });
          return failure;
        }
      }
      if (state.invoice === "EXPIRED" && !unsafe) return respond({ accepted: false });
      if (result.ok && !unsafe) {
        const p = result.packet;
        if (p.sequence < lastSequence) {
          state.reason = "STALE_EVENT";
          return respond({ accepted: false });
        }
        lastSequence = p.sequence;
        const decision = recoveryPolicy(state, p, memo, min);
        if (decision) {
          Object.assign(state, decision);
          return respond({ accepted: false });
        }
      }
      const evidence = result.ok ? result.packet.evidence : { ...payment(0), receipt: undefined };
      const reply = await app().submit(id, evidence);
      const view = await app().status(id);
      if (!reply.accepted) {
        Object.assign(state, {
          invoice: "PENDING",
          payment: "OBSERVED",
          verified: false,
          reason: "INVALID_RECEIPT",
        });
      } else if (view.state === "CONFIRMED") {
        const added = view.credits - state.credits;
        if (added > 0) state.fulfillments += added;
        Object.assign(state, {
          credits: view.credits,
          creditedZat: view.creditedZat,
          invoice: "CONFIRMED",
          payment: "CONFIRMED",
          ledger: "POSTED",
          verified: !unsafe,
          reason: added > 0 || state.ledger === "HELD" ? "SETTLED" : "DUPLICATE",
        });
      } else {
        Object.assign(state, {
          invoice: "PENDING",
          payment: "VERIFIED",
          reason: "PARTIAL",
          verified: true,
        });
      }
      return failure ?? reply;
    },
    async collectControlledLogs() {
      await flush();
      return { logs, responses, injected: [memo, secret, credential].every((m) => markers.has(m)) };
    },
    async resetTestEnvironment() {
      current = undefined;
      storage = checkoutStorage();
      markers.clear();
      logs.length = responses.length = 0;
      memo = credential = secret = id = "";
      clock = lastSequence = 0;
      state = initial();
    },
  };
}
