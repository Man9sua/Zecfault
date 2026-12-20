import { z } from "zod";

export const txidSchema = z.string().regex(/^[0-9a-fA-F]{64}$/);
export const networkSchema = z.enum(["testnet", "mainnet"]);
export type Network = z.infer<typeof networkSchema>;
export type Source = "LIVE" | "FIXTURE" | "UNAVAILABLE";
export type Severity = "HIGH" | "MEDIUM" | "INFO";
export const targetSchema = z.enum(["secure", "vulnerable"]);
export type Target = z.infer<typeof targetSchema>;
export const integrationId = z.string().regex(/^app:[a-z][a-z0-9-]{1,35}$/);
export const runTargetSchema = z.union([targetSchema, integrationId]);
export type RunTarget = z.infer<typeof runTargetSchema>;
export const provenanceSchema = z.enum([
  "LIVE_TESTNET",
  "LIVE_MAINNET_READ_ONLY",
  "SYNTHETIC",
  "FIXTURE",
  "IMPORTED",
  "UNKNOWN",
]);
export type Provenance = z.infer<typeof provenanceSchema>;
export const formatSchema = z.enum(["json", "markdown", "junit"]);
export type Format = z.infer<typeof formatSchema>;
export const MAX_ZAT = 2100000000000000;
export const MAX_URI = 32768;

export class StudioError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

export function publicError(e: unknown) {
  if (e instanceof StudioError) return e;
  if (e instanceof z.ZodError)
    return new StudioError("INVALID_INPUT", "Check required fields, lengths and input format.");
  return new StudioError("INTERNAL", "Operation failed. Check local configuration.", 500);
}

export type Pool = { actions: number; balanceZat: number };
export interface Transaction {
  txid: string;
  network: "testnet";
  source: "LIVE" | "FIXTURE";
  version: number;
  size: number | null;
  height: number | null;
  confirmations: number | null;
  status: "CONFIRMED" | "PENDING" | "UNKNOWN" | "ORPHANED";
  coinbase: boolean;
  inputs: { txid: string; vout: number }[];
  outputs: { index: number; valueZat: number; script: string; addresses: string[] }[];
  sapling: { spends: number; outputs: number; balanceZat: number };
  orchard: Pool;
  ironwood: Pool;
  joinsplits: number;
  unsupported: boolean;
  rawHex?: string;
}
export type Classification = "Transparent-only" | "Shielded-only" | "Mixed" | "Unknown";
export interface Finding {
  id: string;
  severity: Severity;
  title: string;
  explanation: string;
  evidence: string;
  recommendation: string;
  confidence: string;
}
export type Inspection = Transaction & {
  classification: Classification;
  findings: Finding[];
  limitations: string[];
};

export const testnetSamples = {
  sapling: "ztestsapling10yy2ex5dcqkclhc7z7yrnjq2z6feyjad56ptwlfgmy77dmaqqrl9gyhprdx59qgmsnyfska2kez",
  transparent: "tmEZhbWHTpdKMw5it8YDspUXSMGQyFwovpU",
  unified:
    "utest10c5kutapazdnf8ztl3pu43nkfsjx89fy3uuff8tsmxm6s86j37pe7uz94z5jhkl49pqe8yz75rlsaygexk6jpaxwx0esjr8wm5ut7d5s",
};
export const observedTxid = "4470cfe5d98aaea412d45f0e936f2e4f8cbb9a6432a5a7c0d3212d89ad6db51a";
export const observedTransfer = "d8646b70734d6a75f874221d7fc3aa2647462aa2a35ddb1805803d53035265c1";
export const observedOrchard = "d9725d1a62d5e1a20a9bf14e0269d64fc445c6beffe311a9a90437a44dade849";
