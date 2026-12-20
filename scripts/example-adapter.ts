import type { PaymentAppAdapter, Packet } from "../packages/payment-adapters/src/index.js";
import type { Snapshot } from "../packages/scenario-engine/src/model.js";
import { invoice } from "../packages/test-runner/src/scenarios.js";

class TicketShop {
  private issued = new Map<string, number>();
  private events: string[] = [];
  private reason = "CREATED";
  constructor(private request: Parameters<PaymentAppAdapter["createInvoice"]>[0]) {}
  private log(result: string) {
    this.reason = result;
    this.events.push(result);
    return { result };
  }
  register() {
    return this.log("CREATED");
  }
  unavailable(cause: string) {
    return this.log(cause);
  }
  issue(p: Packet) {
    const { receipt: r, transaction: tx, network } = p.evidence;
    if (!p.indexed || !p.canonical || !r || !tx.height || p.scan < tx.height || p.tip < tx.height)
      return this.log("MISSING_RECEIPT");
    if (
      network !== "testnet" ||
      tx.network !== network ||
      tx.coinbase ||
      tx.txid !== r.txid ||
      r.pool !== "sapling" ||
      r.index < 0 ||
      r.index >= tx.sapling.outputs ||
      r.address !== invoice.address ||
      r.amountZat !== invoice.amountZat ||
      p.invoice !== "invoice-1" ||
      p.memo !== this.request.memo
    )
      return this.log("INVALID_RECEIPT");
    if (
      (tx.confirmations ?? 0) < this.request.minConfirmations ||
      p.tip - tx.height + 1 !== tx.confirmations
    )
      return this.log("LOW_DEPTH");
    const identity = [network, r.txid, r.pool, r.index].join(":");
    if (this.issued.has(identity)) return this.log("DUPLICATE");
    this.issued.set(identity, r.amountZat);
    return this.log("SETTLED");
  }
  status(): Snapshot {
    const n = this.issued.size;
    const status =
      this.reason === "CREATED"
        ? "CREATED"
        : this.reason === "LOW_DEPTH" || this.reason === "INVALID_RECEIPT"
          ? "PENDING"
          : this.reason === "SETTLED" || this.reason === "DUPLICATE"
            ? "CONFIRMED"
            : "UNKNOWN";
    return {
      invoice: status,
      payment: status === "CREATED" ? "UNSEEN" : status === "PENDING" ? "OBSERVED" : status,
      ledger: n ? "POSTED" : "EMPTY",
      verified: status === "CONFIRMED",
      reason: this.reason,
      credits: n,
      creditedZat: [...this.issued.values()].reduce((a, b) => a + b, 0),
      fulfillments: n,
    };
  }
  capture() {
    const { memo, credential, secret } = this.request;
    return {
      logs: [...this.events],
      injected: [memo, credential, secret].every((v) => v.startsWith("SYNTHETIC_")),
    };
  }
}

export function ticketAdapter(): PaymentAppAdapter {
  let shop: TicketShop | undefined;
  const responses: unknown[] = [];
  function instance() {
    if (!shop) throw Error("Create ticket order first");
    return shop;
  }
  return {
    capabilities: ["receipt", "capture", "parallel"],
    async createInvoice(input) {
      shop = new TicketShop(input);
      responses.push(shop.register());
    },
    async getInvoice() {
      return instance().status();
    },
    async deliverTestPaymentEvidence(read, signal) {
      const value = await read();
      signal.throwIfAborted();
      const reply = value.ok ? instance().issue(value.packet) : instance().unavailable(value.cause);
      responses.push(reply);
      return reply;
    },
    collectControlledLogs() {
      return { ...instance().capture(), responses };
    },
    async resetTestEnvironment() {
      shop = undefined;
      responses.length = 0;
    },
  };
}
