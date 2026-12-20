import type { Packet } from "../../payment-adapters/src/index.js";
import type { Snapshot } from "../../scenario-engine/src/model.js";
import { invoice } from "../../test-runner/src/scenarios.js";

export function initial(): Snapshot {
  return {
    invoice: "CREATED",
    payment: "UNSEEN",
    reason: "CREATED",
    ledger: "EMPTY",
    credits: 0,
    creditedZat: 0,
    fulfillments: 0,
    verified: false,
  };
}

export function recoveryPolicy(
  state: Snapshot,
  p: Packet,
  memo: string,
  min: number,
): Partial<Snapshot> | null {
  const { transaction: tx, receipt: r, network } = p.evidence;
  const reject = (reason: string, unknown = false): Partial<Snapshot> => ({
    invoice: state.ledger === "HELD" ? "REVALIDATION_REQUIRED" : unknown ? "UNKNOWN" : "PENDING",
    payment: unknown ? "UNKNOWN" : "OBSERVED",
    reason,
    verified: false,
  });
  if (p.invoice !== "invoice-1") return reject("WRONG_INVOICE");
  if (network !== "testnet" || tx.network !== network) return reject("WRONG_NETWORK");
  if (!p.indexed) return reject("INDEXER_BEHIND");
  if (tx.height !== null && p.tip < tx.height) return reject("STALE_TIP");
  if (state.credits && (!p.canonical || (tx.confirmations ?? 0) < min)) {
    return {
      invoice: "REVALIDATION_REQUIRED",
      payment: "REVALIDATION_REQUIRED",
      ledger: "HELD",
      verified: false,
      reason: "REVALIDATE",
    };
  }
  if (!p.canonical) return reject("NOT_CANONICAL");
  if (tx.height !== null && p.scan < tx.height) return reject("WALLET_BEHIND");
  if (!r) return reject("MISSING_RECEIPT", true);
  if (r.address !== invoice.address) return reject("WRONG_RECIPIENT");
  if (p.memo !== memo) return reject("WRONG_MEMO");
  const expected = p.installment ? (r.index === 0 ? 40000 : 60000) : invoice.amountZat;
  if (r.amountZat !== expected) return reject("WRONG_AMOUNT");
  if (tx.confirmations === null || (tx.height !== null && tx.confirmations !== p.tip - tx.height + 1))
    return reject("INVALID_RECEIPT", true);
  if (tx.confirmations < min) return { ...reject("LOW_DEPTH"), payment: "WALLET_DETECTED" };
  return null;
}
