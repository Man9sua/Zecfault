import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { scenarioSchema, preconditions, invariants } from "./schema.js";
export { scenarioSchema };
import type { Fault } from "../../fault-engine/src/index.js";
import { StudioError } from "../../shared/src/index.js";
import type { Step, Scenario, InvoiceState } from "./model.js";

export function configHash(s: Scenario) {
  return bytesToHex(sha256(new TextEncoder().encode(JSON.stringify(scenarioSchema.parse(s)))));
}
const on = (type: Fault["type"], target: Fault["target"], options: Partial<Fault> = {}): Step => ({
  action: "activate",
  fault: { type, target, ...options },
});
const send = (expect: InvoiceState = "CONFIRMED", depth?: number): Step => ({
  action: "deliver",
  expect,
  depth,
});
const off: Step = { action: "clear" },
  recover: Step = { action: "reconcile", expect: "CONFIRMED" };
function preset(id: string, title: string, description: string, ...steps: Step[]): Scenario {
  return scenarioSchema.parse({
    id,
    title,
    description,
    version: 1,
    seed: 42,
    minConfirmations: 3,
    timeoutMs: 8000,
    preconditions,
    invariants,
    cleanup: "reset",
    steps: [{ action: "create" }, { action: "prepare" }, ...steps],
  });
}
export const catalog: Scenario[] = [
  preset(
    "duplicate-payment-race",
    "FAULT-001 · Concurrent duplicate payment",
    "Deliver the same output five times in parallel and check credit and fulfillment.",
    on("concurrent", "events", { count: 5 }),
    send(),
    off,
  ),
  preset(
    "rpc-outage",
    "FAULT-002 · RPC outage and recovery",
    "Interrupt wallet RPC. Reconcile once service returns and retry the same output.",
    on("outage", "wallet-rpc"),
    send("UNKNOWN"),
    { action: "wait", ms: 350 },
    off,
    recover,
    send(),
  ),
  preset(
    "wallet-scan-delay",
    "FAULT-003 · Wallet scan delay",
    "Observe a mined transfer before the wallet has scanned its block.",
    on("stale-scan", "wallet"),
    send("PENDING"),
    off,
    recover,
    send(),
  ),
  preset(
    "reorg-recovery",
    "FAULT-004 · Chain reorganization and recovery",
    "Model falling confirmations and removal. Hold credit until simulated reinclusion.",
    send(),
    on("regression", "chain"),
    send("REVALIDATION_REQUIRED"),
    off,
    on("removed", "chain"),
    send("REVALIDATION_REQUIRED"),
    off,
    recover,
  ),
  preset(
    "incorrect-association",
    "FAULT-005 · Incorrect payment association",
    "Reject mismatched wallet receipts and missing proof before accepting a positive control.",
    ...(["wrong-invoice", "wrong-recipient", "wrong-amount", "wrong-memo"] as const).flatMap((type) => [
      on(type, "wallet"),
      send("PENDING"),
      off,
    ]),
    on("missing-receipt", "wallet"),
    send("UNKNOWN"),
    off,
    recover,
  ),
  preset(
    "failure-leakage",
    "FAULT-006 · Sensitive data during failures",
    "Inspect error replies and controlled logs for synthetic credentials, keys and memo data.",
    on("malformed", "wallet-rpc"),
    send("UNKNOWN"),
    off,
    recover,
  ),
  preset(
    "expired-payment",
    "FAULT-007 · Payment after expiration",
    "Advance the invoice clock while a notification is delayed.",
    on("delay", "events", { delayMs: 80 }),
    { action: "expire" },
    send("EXPIRED"),
    off,
  ),
  preset(
    "event-order",
    "FAULT-008 · Out of order notifications",
    "Deliver a new confirmation before an older shallow notification.",
    on("out-of-order", "events"),
    send(),
    off,
  ),
  preset(
    "checkout-restart",
    "FAULT-009 · Restart during processing",
    "Recreate the application with its stored pending invoice. Retry after settlement.",
    send("PENDING", 1),
    { action: "restart" },
    recover,
    send(),
  ),
  preset(
    "split-payment",
    "FAULT-010 · Partial payment and remainder",
    "Check two distinct Sapling output indices and replay the first before settling.",
    { action: "partial" },
    on("duplicate", "events", { count: 2 }),
    send("PENDING"),
    off,
    { action: "remainder" },
    send(),
  ),
  preset(
    "depth-boundary",
    "FAULT-011 · Confirmation threshold",
    "Compare two confirmations with the default three and retry at policy depth.",
    send("PENDING", 2),
    send(),
    send(),
  ),
  preset(
    "wrong-network",
    "FAULT-012 · Network mismatch",
    "Present an inconsistent network label for the local receipt.",
    on("wrong-network", "wallet"),
    send("PENDING"),
    off,
    recover,
  ),
  preset(
    "lost-ack",
    "FAULT-013 · Response lost after commit",
    "Drop the first acknowledgment and retry the same delivery.",
    on("lost-response", "events"),
    send(),
    off,
  ),
  preset(
    "transient-recovery",
    "FAULT-014 · Repeated provider failures",
    "Recover after a disconnect, timeout and indexer outage.",
    on("disconnect", "wallet-rpc"),
    send("UNKNOWN"),
    off,
    on("timeout", "wallet-rpc"),
    send("UNKNOWN"),
    off,
    on("http-503", "indexer"),
    send("UNKNOWN"),
    off,
    recover,
    send(),
  ),
];
export function parseScenario(input: unknown): Scenario {
  const config =
    typeof input === "string"
      ? catalog.find((s) => s.id === input || s.title.split(" ")[0] === input.toUpperCase())
      : input;
  const parsed = scenarioSchema.safeParse(config);
  if (!parsed.success)
    throw new StudioError(
      "SCENARIO",
      "Unknown scenario or invalid steps. Check order, fields, limits and fault targets.",
    );
  return { ...parsed.data, preconditions: [...preconditions] };
}
