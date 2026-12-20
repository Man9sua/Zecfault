import { setTimeout as wait } from "node:timers/promises";
import { StudioError, type Source } from "../../shared/src/index.js";
import { checks, extendedChecks, catalog } from "./checks.js";
import type { CheckoutFactory } from "./contract.js";
export { catalog };
export const externalCatalog = extendedChecks.map(
  ({ id, name, severity, expected, recommendation }) => ({
    id,
    name,
    severity,
    expected,
    recommendation,
  }),
);
export type Outcome = "PASS" | "FAIL" | "SKIP" | "ERROR" | "WARNING" | "UNSUPPORTED" | "NOT RUN";
export type TestResult = (typeof catalog)[number] & {
  status: Outcome;
  durationMs: number;
  observed: string;
  evidence: string[];
  source: Source | "SYNTHETIC";
  limitations: string[];
};
export interface Report {
  schemaVersion?: 1;
  provenance?: "FIXTURE" | "SYNTHETIC";
  application: string;
  version: string;
  network: "testnet";
  timestamp: string;
  durationMs: number;
  counts: Record<"PASS" | "FAIL" | "ERROR" | "SKIP", number> & Partial<Record<Outcome, number>>;
  source: "FIXTURE" | "SYNTHETIC";
  runId?: string;
  adapterVersion?: string;
  limitations: string[];
  results: TestResult[];
  cancelled: boolean;
}
export interface RunOptions {
  application: "secure" | "vulnerable" | "custom";
  ids?: string[];
  signal?: AbortSignal;
  progress?: (result: TestResult) => void;
  intervalMs?: number;
  external?: {
    name: string;
    version: string;
    runId: string;
    supported: boolean;
    cleanup: () => Promise<string[]>;
  };
}
export function selection(ids?: string[], external = false) {
  const pool = external ? extendedChecks : checks;
  const chosen = ids ? pool.filter((c) => ids.includes(c.id)) : pool;
  if (!chosen.length || (ids && ids.length !== chosen.length))
    throw new StudioError("TEST_SELECTION", "Choose unique IDs from the test catalog.");
  return chosen;
}
const elapsed = (start: number) => Math.round((performance.now() - start) * 100) / 100;
async function bounded<T>(task: Promise<T>) {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      task,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Timeout")), 5000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function runSuite(factory: CheckoutFactory, options: RunOptions): Promise<Report> {
  const start = performance.now(),
    timestamp = new Date().toISOString();
  const results: TestResult[] = [];
  const counts: Report["counts"] = { PASS: 0, FAIL: 0, SKIP: 0, ERROR: 0 };
  const limitations = [
    "Synthetic Testnet invoices and deterministic wallet fixtures. No on-chain payment was verified.",
    "Only controlled logs and application responses are inspected. Marker checks have limited encoding coverage.",
  ];
  const ext = options.external;
  if (ext)
    limitations.push(
      "REST 1.0 · scoped invoice state, replies and controlled records only. Raw values are withheld. Other logs and downstream systems remain unobserved.",
    );
  for (const { run, ...meta } of selection(options.ids, !!ext)) {
    if (options.intervalMs && !options.signal?.aborted)
      await wait(options.intervalMs, undefined, { signal: options.signal }).catch(() => undefined);
    const then = performance.now();
    let item: TestResult = {
      ...meta,
      status: ext ? "NOT RUN" : "SKIP",
      durationMs: 0,
      observed: "Cancelled before execution.",
      evidence: [],
      source: "UNAVAILABLE",
      limitations,
    };
    if (ext && !ext.supported) {
      item.status = "UNSUPPORTED";
      item.observed = "This integration does not support isolated privacy checks.";
    } else if (!options.signal?.aborted) {
      let accepting = true;
      const scopedFactory: CheckoutFactory = (controls) => {
        if (!accepting || options.signal?.aborted) throw Error("Check is closed");
        return factory(controls);
      };
      try {
        const { pass, observed, evidence, warning } = await bounded(run(scopedFactory));
        if (!evidence.length) throw new Error("Missing evidence");
        item = {
          ...item,
          status: !pass ? "FAIL" : warning ? "WARNING" : "PASS",
          source: ext ? "SYNTHETIC" : "FIXTURE",
          observed,
          evidence,
        };
      } catch (error) {
        item.status = "ERROR";
        item.observed =
          error instanceof StudioError
            ? error.message
            : "Invoice, decisions, marker confirmation or correlated captures unavailable, invalid or timed out.";
      } finally {
        accepting = false;
        if (ext)
          try {
            item.evidence.push(...(await ext.cleanup()));
          } catch {
            item.status = "ERROR";
            item.observed = "Run cleanup could not be confirmed. Inspect the test store.";
          }
      }
    }
    item.durationMs = elapsed(then);
    counts[item.status] = (counts[item.status] ?? 0) + 1;
    results.push(item);
    options.progress?.(item);
  }
  const application =
    options.application === "secure"
      ? "Secure demo"
      : options.application === "vulnerable"
        ? "Vulnerable demo"
        : "Custom checkout";
  return {
    schemaVersion: 1,
    provenance: ext ? "SYNTHETIC" : "FIXTURE",
    application: ext?.name ?? application,
    ...(ext ? { runId: ext.runId, adapterVersion: ext.version } : {}),
    version: "1.0.0",
    network: "testnet",
    timestamp,
    durationMs: elapsed(start),
    source: ext ? "SYNTHETIC" : "FIXTURE",
    counts,
    limitations,
    results,
    cancelled: !!options.signal?.aborted,
  };
}
