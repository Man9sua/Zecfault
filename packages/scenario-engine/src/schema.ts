import { z } from "zod";
import { faultSchema } from "../../fault-engine/src/index.js";
const local = ["isolated-testnet-fixture", "empty-ledger", "local-http"];
const simulated = ["isolated-testnet-fixture", "empty-ledger", "browser-simulation"];
export const preconditions = typeof window === "undefined" ? local : simulated;
export const invariants = [
  "single-credit",
  "verified-receipt",
  "exact-amount",
  "association",
  "availability",
  "confirmation-policy",
  "revalidation",
  "consistent-recovery",
  "no-leaks",
  "isolation",
];
const invoice = z.enum([
  "CREATED",
  "PENDING",
  "CONFIRMED",
  "REVALIDATION_REQUIRED",
  "EXPIRED",
  "UNKNOWN",
]);
const stepSchema = z.union([
  z.strictObject({
    action: z.enum(["create", "prepare", "clear", "expire", "restart", "partial", "remainder"]),
  }),
  z.strictObject({ action: z.literal("activate"), fault: faultSchema }),
  z.strictObject({ action: z.literal("wait"), ms: z.int().min(1).max(2000) }),
  z.strictObject({
    action: z.enum(["deliver", "reconcile"]),
    expect: invoice,
    depth: z.int().min(0).max(100).optional(),
  }),
]);
const label = z
  .string()
  .min(1)
  .max(180)
  .regex(/^[a-zA-Z0-9 .,·'()-]+$/)
  .refine((s) => !/(?:secret|spending|viewing)[- ]?key|password|bearer|[a-z0-9]{30,}/i.test(s));
const fixed = (names: string[]) =>
  z
    .array(z.string().max(40))
    .length(names.length)
    .refine((a) => names.every((n, i) => n === a[i]));
export const scenarioSchema = z
  .strictObject({
    id: z
      .string()
      .regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/)
      .max(58)
      .refine((s) => !/[a-z0-9]{30,}/.test(s)),
    version: z.literal(1),
    title: label,
    description: label,
    seed: z.int().min(0).max(2147483647),
    minConfirmations: z.int().min(2).max(20),
    timeoutMs: z.int().min(250).max(15000),
    preconditions: z.union([fixed(local), fixed(simulated)]),
    invariants: fixed(invariants),
    cleanup: z.literal("reset"),
    steps: z.array(stepSchema).min(3).max(36),
  })
  .superRefine(({ steps }, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: "custom", message });
    if (steps[0]?.action !== "create" || steps[1]?.action !== "prepare")
      fail("Begin with create and prepare.");
    let active = false,
      used = false,
      deliveries = 0,
      copies = 1;
    for (const s of steps.slice(2)) {
      if (s.action === "create" || s.action === "prepare") fail("Repeated setup.");
      if (s.action === "activate") {
        if (active) fail("Clear prior fault first.");
        active = true;
        used = false;
        copies =
          s.fault.count ?? (["lost-response", "replay", "out-of-order"].includes(s.fault.type) ? 2 : 1);
      }
      if (s.action === "clear") {
        if (!active || !used) fail("Each fault must affect a delivery.");
        active = false;
        copies = 1;
      }
      if (s.action === "deliver" || s.action === "reconcile") {
        deliveries += copies;
        used = true;
      }
    }
    if (active || !deliveries) fail("Include a delivery and clear active faults.");
    if (deliveries > 64) fail("At most 64 scheduled notifications.");
  });
