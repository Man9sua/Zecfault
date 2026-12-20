import type { Fault } from "../../fault-engine/src/index.js";
import type { Provenance, RunTarget } from "../../shared/src/index.js";
export type Source =
  Provenance | "REAL_REGTEST" | "DARKSIDE_SIMULATION" | "FIXTURE" | "MOCK" | "UNAVAILABLE";
export type Level = "REAL_REGTEST_REORG" | "DARKSIDE_SIMULATION" | "FIXTURE_SIMULATION";
export type InvoiceState =
  "CREATED" | "PENDING" | "CONFIRMED" | "REVALIDATION_REQUIRED" | "EXPIRED" | "UNKNOWN";
export interface Snapshot {
  invoice: InvoiceState;
  payment:
    | "UNSEEN"
    | "OBSERVED"
    | "WALLET_DETECTED"
    | "VERIFIED"
    | "CONFIRMED"
    | "REVALIDATION_REQUIRED"
    | "EXPIRED"
    | "UNKNOWN";
  ledger: "EMPTY" | "POSTED" | "HELD";
  credits: number;
  creditedZat: number;
  fulfillments: number;
  verified: boolean;
  reason: string;
}
export interface Observation {
  layer:
    | "broadcast"
    | "blockchain"
    | "inclusion"
    | "indexer"
    | "wallet"
    | "merchant"
    | "invoice"
    | "fulfillment";
  source: Source;
  network: "testnet" | "mainnet";
  timestamp: string;
  height: number | null;
  confirmations: number | null;
  scanHeight: number | null;
  tipHeight?: number | null;
  evidenceType: string;
  validation: "OBSERVED" | "VALID" | "INVALID" | "UNKNOWN";
  limitations: string;
}
export interface Event {
  seq: number;
  at: string;
  elapsedMs: number;
  step: number;
  kind: string;
  detail: string;
  source: Source;
  state?: Snapshot;
  observation?: Observation;
}
export interface Assertion {
  eventSeq?: number;
  step: number;
  id: string;
  expected: string;
  observed: string;
  pass: boolean;
}
export type Step = {
  action:
    | "create"
    | "prepare"
    | "activate"
    | "clear"
    | "deliver"
    | "reconcile"
    | "wait"
    | "expire"
    | "restart"
    | "partial"
    | "remainder";
  fault?: Fault;
  ms?: number;
  expect?: InvoiceState;
  depth?: number;
};
export interface Scenario {
  id: string;
  version: 1;
  title: string;
  description: string;
  seed: number;
  minConfirmations: number;
  timeoutMs: number;
  steps: Step[];
  preconditions: string[];
  invariants: string[];
  cleanup: "reset";
}
export interface FaultReport {
  id: string;
  scenario: Scenario;
  hash: string;
  target: RunTarget;
  adapterVersion?: string;
  application?: string;
  provenance?: Provenance;
  environment: string;
  level: Level;
  status: "PASS" | "FAIL" | "SKIP" | "ERROR" | "CANCELLED";
  started: string;
  ended: string;
  durationMs: number;
  recoveryMs: number | null;
  timeline: Event[];
  assertions: Assertion[];
  limitations: string[];
  final: Snapshot | null;
  cleaned: boolean;
}
export interface FaultRun {
  schemaVersion?: 1;
  provenance?: Provenance;
  id: string;
  scenario: Scenario;
  targets: RunTarget[];
  state: "RUNNING" | "COMPLETE" | "ERROR" | "CANCELLED";
  reports: FaultReport[];
  timelines: Event[][];
  completed: number;
  total: number;
}
