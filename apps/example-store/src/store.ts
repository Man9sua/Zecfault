import { randomUUID } from "node:crypto";
import type {
  Creation,
  Delivery,
  Entry,
  Inspection,
} from "../../../packages/payment-adapters/src/protocol.js";
import { addressInfo } from "../../../packages/core/src/index.js";

class Order {
  readonly id = randomUUID();
  state: Inspection["invoice"] = "CREATED";
  reason: Inspection["reason"] = "CREATED";
  lastSequence = 0;
  readonly parts = new Map<string, number>();
  readonly ledger: number[] = [];
  readonly tickets: string[] = [];
  constructor(readonly input: Creation) {}
  view(): Inspection {
    const posted = this.ledger.length > 0;
    const held = this.state === "REVALIDATION_REQUIRED";
    return {
      runId: this.input.runId,
      invoiceId: this.id,
      invoice: this.state,
      payment: this.state === "CREATED" ? "UNSEEN" : this.state === "PENDING" ? "OBSERVED" : this.state,
      expectedAmountZat: this.input.expectedAmountZat,
      creditedAmountZat: String(this.ledger.reduce((a, b) => a + b, 0)),
      credits: this.ledger.length,
      fulfillments: this.tickets.length,
      ledger: held ? "HELD" : posted ? "POSTED" : "EMPTY",
      verified: this.state === "CONFIRMED",
      reason: this.reason,
    };
  }
  update(state: Order["state"], reason: Order["reason"]) {
    this.state = state;
    this.reason = reason;
    return false;
  }
  issue(value: number) {
    this.ledger.push(value);
    this.tickets.push(randomUUID());
    this.update("CONFIRMED", "SETTLED");
    return true;
  }
}
export class TestStore {
  readonly orders = new Map<string, Order>();
  private readonly claimed = new Map<string, string>();
  readonly logs: Entry[] = [];
  readonly responses: Entry[] = [];
  constructor(private readonly unsafe: boolean) {}
  create(input: Creation) {
    if (!this.unsafe) {
      if (input.network !== "testnet" || !Number(input.expectedAmountZat)) return;
      try {
        if (!addressInfo(input.address).sapling) return;
      } catch {
        return;
      }
    }
    const order = new Order(input);
    this.orders.set(order.id, order);
    this.record(order, "created", true);
    return order.id;
  }
  private record(order: Order, event: Entry["event"], accepted: boolean) {
    const { secret, memo, address, customer, credential } = order.input;
    const entry = { invoiceId: order.id, event, accepted };
    this.logs.push(this.unsafe ? { ...entry, customer, address, memo, diagnostic: credential } : entry);
    this.responses.push(this.unsafe ? { ...entry, diagnostic: secret } : entry);
  }
  expire(id: string) {
    const order = this.orders.get(id);
    if (!order) return false;
    if (!order.ledger.length) order.update("EXPIRED", "EXPIRED");
    this.record(order, "expired", true);
    return true;
  }
  deliver(input: Delivery) {
    const order = this.orders.get(input.invoiceId);
    if (!order) return;
    const result = input.result;
    const accepted = this.unsafe
      ? order.issue(Number((result.ok && result.receipt?.amountZat) || order.input.expectedAmountZat))
      : this.apply(order, result);
    this.record(order, result.ok ? "payment" : "error", accepted);
    return {
      runId: input.runId,
      invoiceId: order.id,
      eventId: input.eventId,
      accepted,
      diagnostic: this.unsafe && !result.ok ? order.input.credential : undefined,
    };
  }
  private apply(order: Order, p: Delivery["result"]) {
    const bill = order.input;
    if (order.state === "EXPIRED") return false;
    if (!p.ok) return order.update("UNKNOWN", p.cause === "UNAVAILABLE" ? "MISSING_RECEIPT" : p.cause);
    if (p.sequence < order.lastSequence) return false;
    order.lastSequence = p.sequence;
    if (!p.canonical || p.confirmations < bill.minConfirmations) {
      if (order.ledger.length) return order.update("REVALIDATION_REQUIRED", "REVALIDATE");
      return order.update("PENDING", "LOW_DEPTH");
    }
    if (!p.indexed) return order.update("PENDING", "INDEXER_BEHIND");
    if (!p.height || p.height > p.scan) return order.update("PENDING", "WALLET_BEHIND");
    if (p.tip !== p.height + p.confirmations - 1) return order.update("PENDING", "STALE_TIP");
    const r = p.receipt;
    if (!r) return order.update("UNKNOWN", "MISSING_RECEIPT");
    if (p.network !== bill.network || p.txNetwork !== bill.network)
      return order.update("PENDING", "WRONG_NETWORK");
    if (p.transparent || p.txid !== r.txid || r.index >= p.outputCount || r.address !== bill.address)
      return order.update("PENDING", "INVALID_RECEIPT");
    if (p.reference !== "invoice-1" || p.memo !== bill.memo)
      return order.update("PENDING", "WRONG_INVOICE");
    const value = Number(r.amountZat),
      due = Number(bill.expectedAmountZat);
    if (!value || value > due || (!p.installment && value !== due))
      return order.update("PENDING", "WRONG_AMOUNT");
    const key = [p.network, p.txid, r.pool, r.index].join("/");
    const owner = this.claimed.get(key);
    if (owner && owner !== order.id) return false;
    if (order.ledger.length) {
      if (owner === order.id) order.update("CONFIRMED", "DUPLICATE");
      return false;
    }
    if (!owner) {
      const balance = [...order.parts.values()].reduce((a, b) => a + b, 0);
      if (value > due - balance) return order.update("PENDING", "WRONG_AMOUNT");
      this.claimed.set(key, order.id);
      order.parts.set(key, value);
    }
    const paid = [...order.parts.values()].reduce((a, b) => a + b, 0);
    if (paid !== due) return order.update("PENDING", "PARTIAL");
    return order.issue(paid);
  }
}
