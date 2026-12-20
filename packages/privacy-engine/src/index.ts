import type { Classification, Finding, Transaction, Inspection } from "../../shared/src/index.js";
export function classify(tx: Transaction): Classification {
  if (tx.unsupported || tx.joinsplits > 0) return "Unknown";
  const transparent = tx.inputs.length + tx.outputs.length > 0;
  const shielded = tx.sapling.spends + tx.sapling.outputs + tx.orchard.actions + tx.ironwood.actions > 0;
  if (transparent) return shielded ? "Mixed" : "Transparent-only";
  return shielded ? "Shielded-only" : "Unknown";
}

export function analyze(tx: Transaction): Inspection {
  const classification = classify(tx);
  const findings: Finding[] = [];
  const limitations = [
    "A public TXID cannot establish a shielded recipient, note amount, memo or invoice payment.",
    "The RPC provider can associate a lookup with your IP. Structure alone cannot measure anonymity.",
  ];
  const count = tx.inputs.length + tx.outputs.length;
  findings.push({
    id: "OBS-001",
    severity: count ? "MEDIUM" : "INFO",
    title: count ? "Transparent components present" : "No standard transparent transfers observed",
    evidence: `${tx.inputs.length} input outpoints, ${tx.outputs.length} transparent outputs`,
    explanation: count
      ? "Outpoints and output scripts can link activity. Transparent output values are public."
      : "No standard transparent payment endpoints appear in the decoded fields.",
    confidence: classification === "Unknown" ? "Partial structure" : "Decoded fields",
    recommendation: "Check for transparent fallback and avoid address reuse.",
  });
  if (tx.sapling.spends + tx.sapling.outputs + tx.orchard.actions + tx.ironwood.actions > 0) {
    findings.push({
      id: "OBS-002",
      severity: "INFO",
      title: "Shielded bundles visible",
      explanation:
        "Note contents are hidden from a public observer. Action counts include possible padding or change.",
      evidence: `Sapling spends / outputs ${tx.sapling.spends} / ${tx.sapling.outputs}, Orchard actions ${tx.orchard.actions}, Ironwood actions ${tx.ironwood.actions}`,
      confidence: "Public counts only",
      recommendation:
        "Use authorized wallet data for receipt checks. Never count actions as recipients.",
    });
  }
  const balances = [
    ["Sapling", tx.sapling.balanceZat],
    ["Orchard", tx.orchard.balanceZat],
    ["Ironwood", tx.ironwood.balanceZat],
  ] as const;
  if (balances.some(([, b]) => b !== 0))
    findings.push({
      id: "OBS-003",
      severity: "MEDIUM",
      title: "Public net pool movements",
      explanation:
        "A positive balance moves value out of a pool. A negative one moves value in. Fees or other transfers may contribute.",
      evidence: balances.map(([k, b]) => `${k} ${b} zat`).join(", "),
      confidence: "Net balances only",
      recommendation:
        "Review linkable amounts and timing across pools. A balance cannot identify a note value.",
    });
  if (tx.coinbase)
    limitations.push(
      "Block reward transaction. Coinbase issuance is distinct from an ordinary transparent input.",
    );
  if (classification === "Unknown")
    limitations.push("Empty, unsupported or legacy structure. Classification is incomplete.");
  return { ...tx, classification, findings, limitations };
}
