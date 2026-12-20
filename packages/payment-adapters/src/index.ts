import type { Step, Snapshot, Level } from "../../scenario-engine/src/model.js";
import type { payment } from "../../test-runner/src/scenarios.js";
import { z } from "zod";
export type Packet = {
  evidence: ReturnType<typeof payment>;
  invoice: string;
  memo: string;
  tip: number;
  scan: number;
  indexed: boolean;
  canonical: boolean;
  sequence: number;
  installment: boolean;
};
export type ReadResult =
  | { ok: true; packet: Packet }
  | { ok: false; cause: "HTTP_503" | "TIMEOUT" | "MALFORMED" | "DISCONNECTED" };
export type Provider = () => Promise<ReadResult>;
export type Capability =
  "receipt" | "capture" | "parallel" | "revalidation" | "expiry" | "restart" | "partial";
export interface PaymentAppAdapter {
  capabilities: readonly Capability[];
  createInvoice(input: {
    memo: string;
    secret: string;
    credential: string;
    minConfirmations: number;
  }): Promise<void>;
  getInvoice(): Promise<Snapshot>;
  deliverTestPaymentEvidence(read: Provider, signal: AbortSignal): Promise<unknown>;
  collectControlledLogs():
    | { logs: unknown[]; responses: unknown[]; injected: boolean }
    | Promise<{ logs: unknown[]; responses: unknown[]; injected: boolean }>;
  resetTestEnvironment(): Promise<void>;
  expire?(): Promise<void>;
  restart?(): Promise<void>;
}
export interface ObservationProvider {
  level: Level;
  read(step: Step, signal: AbortSignal): Promise<ReadResult>;
  close(): Promise<void>;
}
export const snapshotSchema = z.object({
  invoice: z.enum(["CREATED", "PENDING", "CONFIRMED", "REVALIDATION_REQUIRED", "EXPIRED", "UNKNOWN"]),
  payment: z.enum([
    "UNSEEN",
    "OBSERVED",
    "WALLET_DETECTED",
    "VERIFIED",
    "CONFIRMED",
    "REVALIDATION_REQUIRED",
    "EXPIRED",
    "UNKNOWN",
  ]),
  ledger: z.enum(["EMPTY", "POSTED", "HELD"]),
  credits: z.int().nonnegative(),
  creditedZat: z.int().nonnegative(),
  fulfillments: z.int().nonnegative(),
  verified: z.boolean(),
  reason: z.enum([
    "CREATED",
    "VERIFIED",
    "SETTLED",
    "PARTIAL",
    "EXPIRED",
    "LOW_DEPTH",
    "WALLET_BEHIND",
    "INDEXER_BEHIND",
    "STALE_TIP",
    "STALE_EVENT",
    "REVALIDATE",
    "NOT_CANONICAL",
    "WRONG_NETWORK",
    "WRONG_AMOUNT",
    "WRONG_RECIPIENT",
    "WRONG_MEMO",
    "WRONG_INVOICE",
    "MISSING_RECEIPT",
    "INVALID_RECEIPT",
    "HTTP_503",
    "TIMEOUT",
    "MALFORMED",
    "DISCONNECTED",
    "DUPLICATE",
    "RESTORED",
  ]),
});
export function requiredCapabilities(steps: Step[]): Capability[] {
  const result: Capability[] = ["receipt", "capture"];
  if (steps.some((s) => s.fault?.type === "concurrent")) result.push("parallel");
  if (steps.some((s) => ["removed", "regression"].includes(s.fault?.type ?? "")))
    result.push("revalidation");
  if (steps.some((s) => s.action === "restart")) result.push("restart");
  if (steps.some((s) => s.action === "expire")) result.push("expiry");
  if (steps.some((s) => ["partial", "remainder"].includes(s.action))) result.push("partial");
  return result;
}
