import { z } from "zod";
export const networkFaults = [
  "latency",
  "jitter",
  "timeout",
  "disconnect",
  "outage",
  "http-503",
  "malformed",
] as const;
export const eventFaults = [
  "duplicate",
  "concurrent",
  "delay",
  "out-of-order",
  "missing",
  "replay",
  "lost-response",
] as const;
export const observationFaults = [
  "stale-height",
  "stale-scan",
  "delayed-index",
  "regression",
  "removed",
  "wrong-invoice",
  "wrong-recipient",
  "wrong-amount",
  "wrong-memo",
  "wrong-network",
  "missing-receipt",
] as const;
export const faultTypes = [...networkFaults, ...eventFaults, ...observationFaults] as const;
export const faultSchema = z
  .strictObject({
    type: z.enum(faultTypes),
    target: z.enum(["wallet-rpc", "indexer", "events", "chain", "wallet"]),
    delayMs: z.int().min(1).max(2000).optional(),
    count: z.int().min(2).max(10).optional(),
  })
  .superRefine((f, c) => {
    const allowed = targetsForFault(f.type);
    if (!allowed.includes(f.target))
      c.addIssue({ code: "custom", message: "Incompatible fault target" });
    if (["latency", "jitter", "delay"].includes(f.type) !== (f.delayMs !== undefined))
      c.addIssue({ code: "custom", message: "Delay required only for latency, jitter or delay" });
    if (["concurrent", "duplicate"].includes(f.type) !== (f.count !== undefined))
      c.addIssue({ code: "custom", message: "Count required only for duplication" });
  });
export type Fault = z.infer<typeof faultSchema>;
export function targetsForFault(type: Fault["type"]): Fault["target"][] {
  return networkFaults.some((t) => t === type)
    ? ["wallet-rpc", "indexer"]
    : eventFaults.some((t) => t === type)
      ? ["events"]
      : ["stale-height", "regression", "removed"].includes(type)
        ? ["chain"]
        : type === "delayed-index"
          ? ["indexer"]
          : ["wallet"];
}
export function jitter(seed: number, index: number, limit: number) {
  let n = (seed + Math.imul(index + 1, 0x9e3779b9)) >>> 0;
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
  return 1 + (((n ^ (n >>> 16)) >>> 0) % limit);
}
