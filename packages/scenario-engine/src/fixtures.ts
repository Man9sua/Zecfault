import type { Fault } from "../../fault-engine/src/index.js";
import type { Packet, ReadResult } from "../../payment-adapters/src/index.js";
import { testnetSamples } from "../../shared/src/index.js";
import { payment } from "../../test-runner/src/scenarios.js";
import type { Observation, Snapshot } from "./model.js";

export type Portion = "partial" | "remainder" | undefined;
export function makePacket(
  sequence: number,
  memo: string,
  depth: number,
  portion: Portion,
  type?: Fault["type"],
  txid?: string,
): Packet {
  const n = type === "regression" ? 1 : type === "removed" ? 0 : depth;
  const value = portion === "partial" ? 40000 : portion === "remainder" ? 60000 : 100000;
  const evidence = payment(n, type === "wrong-amount" ? value - 1 : value, txid);
  if (evidence.receipt) {
    if (type === "wrong-recipient") evidence.receipt.address = testnetSamples.unified;
    if (portion === "remainder") evidence.receipt.index = 1;
  }
  if (type === "wrong-network") evidence.network = "mainnet";
  if (
    type === "missing-receipt" ||
    type === "stale-scan" ||
    type === "delayed-index" ||
    type === "removed"
  )
    delete evidence.receipt;
  if (type === "removed") evidence.transaction.status = "ORPHANED";
  return {
    evidence,
    memo: type === "wrong-memo" ? "other" : memo,
    invoice: type === "wrong-invoice" ? "invoice-2" : "invoice-1",
    sequence,
    tip: type === "stale-height" ? 99 : 99 + n,
    scan: type === "stale-scan" ? 99 : 99 + n,
    indexed: type !== "delayed-index",
    canonical: type !== "removed",
    installment: !!portion,
  };
}

type Observe = (observation: Observation) => void;
function layer(
  name: Observation["layer"],
  validation: Observation["validation"],
  evidenceType: string,
  p?: Packet,
): Observation {
  const tx = p?.evidence.transaction;
  return {
    layer: name,
    validation,
    evidenceType,
    source: p ? "FIXTURE" : "UNAVAILABLE",
    timestamp: new Date().toISOString(),
    network: name === "wallet" && p ? p.evidence.network : "testnet",
    height: tx?.height ?? null,
    confirmations: tx?.confirmations ?? null,
    scanHeight: name === "wallet" ? (p?.scan ?? null) : null,
    tipHeight: p?.tip ?? null,
    limitations: "Synthetic Testnet model. No live wallet or consensus proof.",
  };
}
export function upstream(p: Packet, result: ReadResult, observedIndex: boolean, record: Observe) {
  const tx = p.evidence.transaction;
  record(
    layer(
      "blockchain",
      p.canonical ? "OBSERVED" : "INVALID",
      p.canonical ? "Transaction observed" : "Absent from canonical chain",
      p,
    ),
  );
  record(
    layer(
      "inclusion",
      !p.canonical ? "INVALID" : !tx.height ? "UNKNOWN" : tx.height > p.tip ? "INVALID" : "VALID",
      tx.status,
      p,
    ),
  );
  record(
    layer(
      "indexer",
      !observedIndex || !p.indexed ? "UNKNOWN" : p.canonical ? "OBSERVED" : "INVALID",
      !observedIndex
        ? "Index unavailable"
        : !p.indexed
          ? "Index delayed"
          : p.canonical
            ? "Indexed"
            : "Removed",
      observedIndex ? p : undefined,
    ),
  );
  const r = p.evidence.receipt;
  const seen = p.canonical && p.indexed && !!r && p.scan >= (tx.height ?? 0);
  const wallet = layer(
    "wallet",
    !result.ok || !seen ? "UNKNOWN" : "OBSERVED",
    !result.ok
      ? result.cause
      : seen && r
        ? `Sapling output ${r.index} / ${r.amountZat} zat`
        : "No usable wallet receipt",
    result.ok ? p : undefined,
  );
  record(wallet);
}
export function downstream(s: Snapshot, record: Observe) {
  const emit = (name: Observation["layer"], validation: Observation["validation"], value: string) => {
    record({
      ...layer(name, validation, value),
      source: "MOCK",
      limitations: "Observed local checkout state. No external delivery.",
    });
  };
  emit("merchant", s.verified ? "VALID" : s.payment === "UNKNOWN" ? "UNKNOWN" : "INVALID", s.reason);
  emit("invoice", "OBSERVED", s.invoice);
  emit("fulfillment", "OBSERVED", `${s.ledger} / ${s.fulfillments} delivered`);
}
