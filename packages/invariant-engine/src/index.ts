import type { ReadResult } from "../../payment-adapters/src/index.js";
import type { Assertion, Snapshot } from "../../scenario-engine/src/model.js";
import { invoice } from "../../test-runner/src/scenarios.js";
import { containsMarker } from "../../test-runner/src/markers.js";

export function audit(min: number, memo: string, record: (a: Omit<Assertion, "step">) => void) {
  const outputs = new Map<number, number>();
  let newest = 0;
  function check(id: string, expected: string, observed: string, pass: boolean) {
    record({ id, expected, observed, pass });
  }
  function integrity(s: Snapshot) {
    check(
      "single-credit",
      "At most one posting and one delivery",
      `${s.credits} credits, ${s.fulfillments} deliveries`,
      s.credits <= 1 && s.fulfillments <= 1 && s.fulfillments <= s.credits,
    );
    check(
      "exact-amount",
      "100000 zat per posted invoice or zero before settlement",
      `${s.creditedZat} zat`,
      s.creditedZat === (s.credits ? invoice.amountZat : 0) &&
        (s.ledger === "EMPTY") === (s.credits === 0),
    );
    if (s.invoice === "CONFIRMED")
      check(
        "consistent-recovery",
        "One posted credit and one fulfillment with verified payment",
        [s.payment, s.ledger, s.credits, s.fulfillments, s.verified].join(" / "),
        settled(s),
      );
  }
  function inspect(before: Snapshot, s: Snapshot, read: ReadResult | undefined) {
    integrity(s);
    const unchanged =
      s.credits === before.credits &&
      s.creditedZat === before.creditedZat &&
      s.fulfillments === before.fulfillments;
    const noRelease =
      unchanged &&
      s.invoice !== "CONFIRMED" &&
      !s.verified &&
      (before.ledger !== "HELD" || s.ledger === "HELD");
    const summary = [
      s.invoice,
      s.reason,
      s.ledger,
      `${s.creditedZat} zat`,
      `${s.fulfillments} delivered`,
    ].join(" / ");
    if (!read) {
      check(
        "missing-event",
        "No change without delivery",
        summary,
        unchanged && s.invoice === before.invoice,
      );
      return;
    }
    if (!read.ok) {
      check(
        "availability",
        "UNKNOWN or expired, no new posting or fulfillment",
        summary,
        noRelease && (s.invoice === "UNKNOWN" || s.invoice === "EXPIRED"),
      );
      return;
    }
    const p = read.packet;
    const { transaction: t, receipt: r } = p.evidence;
    if (p.sequence < newest) {
      check(
        "ordering",
        "Ignore older event without regressing state",
        summary,
        unchanged && before.invoice === s.invoice && before.ledger === s.ledger,
      );
      return;
    }
    newest = p.sequence;
    if (before.invoice === "EXPIRED") {
      check("expiry", "No settlement after expiration", summary, noRelease && s.invoice === "EXPIRED");
      return;
    }
    const depth = t.confirmations ?? -1;
    if (!p.canonical || depth < min) {
      if (before.credits > 0) {
        check(
          "revalidation",
          "Hold existing credit, retain fulfillment and revalidate",
          summary,
          noRelease &&
            s.invoice === "REVALIDATION_REQUIRED" &&
            s.ledger === "HELD" &&
            s.payment === "REVALIDATION_REQUIRED",
        );
      } else
        check(
          "confirmation-policy",
          `Canonical inclusion with depth at least ${min} before credit`,
          summary,
          noRelease,
        );
      return;
    }
    if (!p.indexed || t.height === null || t.height > p.scan || p.tip !== t.height + depth - 1 || !r) {
      const waiting = !p.indexed || (t.height !== null && t.height > p.scan);
      check(
        "verified-receipt",
        "Wait for consistent index, scan and receipt",
        summary,
        noRelease && (waiting || !!r || s.invoice === "UNKNOWN"),
      );
      return;
    }
    const associated =
      p.evidence.network === "testnet" &&
      t.network === "testnet" &&
      r.txid === t.txid &&
      r.pool === "sapling" &&
      r.address === invoice.address &&
      p.invoice === "invoice-1" &&
      p.memo === memo &&
      r.index >= 0 &&
      r.index < t.sapling.outputs &&
      (p.installment
        ? r.amountZat === (r.index === 0 ? 40000 : 60000)
        : r.amountZat === invoice.amountZat);
    if (!associated) {
      check("association", "Reject unrelated or mismatched evidence", summary, noRelease);
      return;
    }
    outputs.set(r.index, r.amountZat);
    const sum = [...outputs.values()].reduce((a, b) => a + b, 0);
    if (sum !== invoice.amountZat) {
      check(
        "underpayment",
        `No credit or fulfillment for ${sum} zat`,
        summary,
        unchanged && !s.credits && s.invoice === "PENDING",
      );
    } else
      check(
        "verified-receipt",
        "Settle matching authorized test receipt exactly once",
        summary,
        settled(s),
      );
  }
  function privacy(markers: string[], logs: unknown[], responses: unknown[], injected: boolean) {
    if (!injected || !logs.length || !responses.length) throw Error("Capture unavailable");
    for (const [i, key] of ["memo", "key", "credential"].entries()) {
      const marker = markers[i];
      if (!marker) throw Error("Missing probe");
      const matches = [
        containsMarker(logs, marker) ? "logs" : "",
        containsMarker(responses, marker) ? "responses" : "",
      ].filter(Boolean);
      check(
        `no-leaks-${key}`,
        "No marker in controlled logs or replies",
        matches.length ? `Detected in ${matches.join(" and ")}` : "No match",
        matches.length === 0,
      );
    }
  }
  return { check, inspect, privacy };
}
export function settled(s: Snapshot) {
  return (
    s.invoice === "CONFIRMED" &&
    s.payment === "CONFIRMED" &&
    s.verified &&
    s.credits === 1 &&
    s.creditedZat === invoice.amountZat &&
    s.ledger === "POSTED" &&
    s.fulfillments === 1
  );
}
