import { it, expect } from "vitest";
import { faultSchema, jitter } from "../../packages/fault-engine/src/index.js";
import { catalog, parseScenario, configHash } from "../../packages/scenario-engine/src/catalog.js";
import { snapshotSchema } from "../../packages/payment-adapters/src/index.js";
import { initial } from "../../packages/recovery-engine/src/index.js";

it("rejects invalid targets, arbitrary command fields and ambiguous settings", () => {
  for (const fault of [
    { type: "jitter", target: "indexer" },
    { type: "latency", target: "wallet-rpc", delayMs: 2001 },
    { type: "outage", target: "wallet" },
    { type: "outage", target: "indexer", url: "https://example.invalid" },
    { type: "missing", target: "events", count: 3 },
    { type: "concurrent", target: "events", count: 11 },
    { type: "duplicate", target: "events", count: 2.5 },
    { type: "stale-scan", target: "chain" },
  ])
    expect(faultSchema.safeParse(fault).success).toBe(false);
});
it("locks the isolation and cleanup policy and requires a bounded fault lifetime", () => {
  const s = parseScenario("FAULT-001");
  const [create, prepare, on, send, off] = s.steps;
  for (const patch of [
    { invariants: [] },
    { preconditions: [] },
    { seed: -1 },
    { id: "../file" },
    { title: "Bearer token" },
    { minConfirmations: 0 },
    { timeoutMs: 15001 },
    { steps: [create, prepare, { action: "exec" }] },
    { steps: [create, prepare, send, on, off] },
    { steps: [create, prepare, on, on, send, off] },
    { steps: [prepare, create, send] },
    { steps: [create, prepare, on, send] },
    { cleanup: "none" },
    { steps: [create, prepare, send, { action: "wait", ms: 2001 }] },
  ])
    expect(() => parseScenario({ ...s, ...patch })).toThrow();
});
it("hashes canonical, validated JSON and preserves replay configuration", () => {
  for (const s of catalog) {
    const copy = Object.fromEntries(Object.entries(s).reverse());
    expect(parseScenario(JSON.parse(JSON.stringify(copy)))).toEqual(s);
    expect(configHash(s)).toEqual(configHash(parseScenario(copy)));
    expect(configHash(s)).not.toEqual(configHash({ ...s, seed: 43 }));
  }
});
it("produces a bounded repeatable sequence of delays", () => {
  const series = (seed: number) => Array.from({ length: 25 }, (_, i) => jitter(seed, i, 100));
  expect(series(12)).toEqual(series(12));
  expect(series(12)).not.toEqual(series(13));
  expect(series(12).every((n) => n > 0 && n <= 100)).toBe(true);
});
it("strips unrecognized checkout fields and rejects unbounded counts and free form reasons", () => {
  const base = initial();
  expect(snapshotSchema.parse({ ...base, private: "hidden" })).toEqual(base);
  expect(snapshotSchema.safeParse({ ...base, reason: "some credential" }).success).toBe(false);
  for (const creditedZat of [-1, 0.1, Number.MAX_SAFE_INTEGER + 1])
    expect(snapshotSchema.safeParse({ ...base, creditedZat }).success).toBe(false);
});
