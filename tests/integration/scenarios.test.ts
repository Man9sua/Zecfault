import { it, expect, vi } from "vitest";
import { referenceCheckout } from "../../apps/demo-checkout/src/recovery.js";
import {
  catalog,
  parseScenario,
  startRun,
  executeScenario,
  formatRun,
} from "../../packages/scenario-engine/src/index.js";
import type { Scenario, FaultReport } from "../../packages/scenario-engine/src/model.js";
import type { Fault } from "../../packages/fault-engine/src/index.js";

async function secure(input: string | Scenario) {
  const {
    reports: [r],
  } = await startRun(parseScenario(input), ["secure"]).done;
  if (!r) throw Error("Missing report");
  return r;
}
const states = (r: FaultReport) => r.timeline.flatMap((e) => (e.state ? [e.state] : []));
const failures = (r: FaultReport) => r.assertions.filter((a) => !a.pass).map((a) => a.id);

it("compares every preset through the same evaluator, with a specific observable violation", async () => {
  const violations = [
    "single-credit",
    "availability",
    "verified-receipt",
    "revalidation",
    "association",
    "no-leaks-credential",
    "expiry",
    "ordering",
    "confirmation-policy",
    "underpayment",
    "confirmation-policy",
    "association",
    "single-credit",
    "availability",
  ];
  expect(catalog).toHaveLength(violations.length);
  for (const [i, s] of catalog.entries()) {
    const run = await startRun(s, ["secure", "vulnerable"]).done;
    const [good, bad] = run.reports;
    if (!good || !bad) throw Error();
    expect(run.state, s.id).toBe("COMPLETE");
    expect(run.completed).toBe(run.total);
    expect(good.status, s.id).toBe("PASS");
    expect(bad.status, s.id).toBe("FAIL");
    expect(failures(bad), s.id).toContain(violations[i]);
    expect(good.hash).toBe(bad.hash);
    for (const r of run.reports) {
      expect(r.cleaned).toBe(true);
      expect(r.timeline.at(-1)?.kind).toBe("cleanup");
      expect(r.timeline.filter((e) => e.kind === "fault-on").length).toBe(
        r.timeline.filter((e) => e.kind === "fault-off").length,
      );
      expect(r.timeline.every((e, i) => e.seq === i + 1)).toBe(true);
    }
    for (const f of ["json", "markdown", "junit", "terminal"] as const)
      expect(formatRun(run, f)).not.toMatch(/SYNTHETIC_|U1lOVEhFVElDX/);
  }
}, 15000);

it("uses a fresh isolated invoice per run and performs five real concurrent reads", async () => {
  const s = parseScenario("FAULT-001");
  const simultaneous = await Promise.all([secure(s), secure(s)]);
  for (const r of simultaneous) {
    expect(r.timeline.filter((e) => e.detail.includes("wallet-rpc read completed"))).toHaveLength(5);
    expect(r.final).toMatchObject({ credits: 1, creditedZat: 100000, fulfillments: 1 });
  }
  expect(simultaneous[0].id).not.toBe(simultaneous[1].id);
  expect(simultaneous[0].assertions).toEqual(simultaneous[1].assertions);
  const r = await executeScenario(s, () => referenceCheckout("vulnerable"));
  expect(r.target).toBe("custom");
  expect(r.final).toMatchObject({ credits: 5, creditedZat: 500000, fulfillments: 5 });
  expect(failures(r)).toContain("single-credit");
});
it("observes HTTP 503 before credit and measures reconciliation only after removal", async () => {
  const r = await secure("FAULT-002");
  expect(states(r).map((s) => [s.invoice, s.credits])).toEqual([
    ["CREATED", 0],
    ["UNKNOWN", 0],
    ["CONFIRMED", 1],
    ["CONFIRMED", 1],
  ]);
  expect(r.timeline.some((e) => e.detail === "wallet-rpc HTTP 503")).toBe(true);
  const off = r.timeline.find((e) => e.kind === "fault-off"),
    recovered = r.timeline.find((e) => e.kind === "recovery");
  expect(off && recovered && recovered.seq > off.seq).toBe(true);
  expect(r.recoveryMs).toBeGreaterThanOrEqual(0);
  expect(r.timeline.some((e) => e.source === "UNAVAILABLE" && e.kind === "request-error")).toBe(true);
});
it("records eight layers while keeping a mined transfer pending until wallet discovery", async () => {
  const r = await secure("FAULT-003");
  const obs = r.timeline.flatMap((e) => (e.observation ? [e.observation] : []));
  expect(new Set(obs.map((o) => o.layer)).size).toBe(8);
  expect(obs.find((o) => o.layer === "inclusion")).toMatchObject({
    height: 100,
    confirmations: 3,
    validation: "VALID",
  });
  expect(obs.find((o) => o.layer === "wallet")).toMatchObject({ scanHeight: 99, validation: "UNKNOWN" });
  expect(obs.every((o) => !!o.timestamp && !!o.limitations && o.network === "testnet")).toBe(true);
  expect(states(r)[1]).toMatchObject({ invoice: "PENDING", credits: 0, reason: "WALLET_BEHIND" });
});
it("holds an existing posting on regression and disappearance without reversing or duplicating fulfillment", async () => {
  const r = await secure("FAULT-004");
  expect(r.level).toBe("FIXTURE_SIMULATION");
  expect(r.timeline.every((e) => ["FIXTURE", "MOCK", "UNAVAILABLE"].includes(e.source))).toBe(true);
  expect(states(r).map((s) => [s.ledger, s.credits, s.fulfillments])).toEqual([
    ["EMPTY", 0, 0],
    ["POSTED", 1, 1],
    ["HELD", 1, 1],
    ["HELD", 1, 1],
    ["POSTED", 1, 1],
  ]);
  expect(r.timeline.some((e) => e.observation?.evidenceType === "ORPHANED")).toBe(true);
});
it("keeps association mismatches separate from missing proof and uses a positive control", async () => {
  const r = await secure("FAULT-005");
  expect(states(r).map((s) => s.reason)).toEqual([
    "CREATED",
    "WRONG_INVOICE",
    "WRONG_RECIPIENT",
    "WRONG_AMOUNT",
    "WRONG_MEMO",
    "MISSING_RECEIPT",
    "SETTLED",
  ]);
  const negative = parseScenario("FAULT-005");
  negative.steps = negative.steps.slice(0, 2).concat(negative.steps.slice(-4, -1));
  expect((await secure(negative)).status).toBe("SKIP");
});
it("detects a direct reply leak independently of the captured response list", async () => {
  const app = referenceCheckout("secure"),
    create = app.createInvoice,
    deliver = app.deliverTestPaymentEvidence;
  let key = "";
  app.createInvoice = async (input) => {
    key = input.secret;
    await create(input);
  };
  app.deliverTestPaymentEvidence = async (read, signal) => ({
    result: await deliver(read, signal),
    unexpected: Buffer.from(key).toString("base64"),
  });
  const r = await executeScenario(parseScenario("FAULT-006"), () => app);
  expect(failures(r)).toEqual(["no-leaks-key"]);
  expect(JSON.stringify(r)).not.toContain(Buffer.from(key).toString("base64"));
});
it("skips unsupported capabilities and resets without creating an invoice", async () => {
  const app = referenceCheckout("secure");
  const create = vi.spyOn(app, "createInvoice"),
    reset = vi.spyOn(app, "resetTestEnvironment");
  app.capabilities = ["capture", "receipt"];
  const r = await executeScenario(parseScenario("FAULT-004"), () => app);
  expect(r.status).toBe("SKIP");
  expect(create).not.toHaveBeenCalled();
  expect(reset).toHaveBeenCalledOnce();
});
it("bounds a stalled delivery and removes the active fault on timeout", async () => {
  const app = referenceCheckout("secure");
  app.deliverTestPaymentEvidence = () => new Promise(() => {});
  const r = await executeScenario({ ...parseScenario("FAULT-002"), timeoutMs: 350 }, () => app);
  expect(r).toMatchObject({ cleaned: true, status: "ERROR" });
  expect(r.timeline.slice(-2).map((e) => e.kind)).toEqual(["fault-off", "cleanup"]);
  expect(r.limitations).toContain("Scenario timeout");
});
it("cancels during the real HTTP delay and leaves the next run unaffected", async () => {
  const s = parseScenario("FAULT-002");
  s.steps[2] = { action: "activate", fault: { target: "indexer", type: "latency", delayMs: 1500 } };
  const c = new AbortController();
  const { view, done } = startRun(s, ["secure"], c.signal);
  await vi.waitFor(() =>
    expect(view.timelines[0]?.some((e) => e.detail === "indexer delayed 1500 ms")).toBe(true),
  );
  c.abort();
  const run = await done;
  expect(run.reports[0]).toMatchObject({ cleaned: true, status: "CANCELLED" });
  expect(run.timelines[0]?.at(-1)?.kind).toBe("cleanup");
  expect((await secure("FAULT-001")).status).toBe("PASS");
});
it("injects the remaining event, height, indexing and latency variants through the adapter", async () => {
  for (const fault of [
    { type: "stale-height", target: "chain" },
    { type: "delayed-index", target: "indexer" },
    { type: "jitter", target: "wallet-rpc", delayMs: 70 },
    { type: "latency", target: "indexer", delayMs: 40 },
    { type: "replay", target: "events" },
    { type: "missing", target: "events" },
  ] as Fault[]) {
    const s = parseScenario("FAULT-003");
    s.steps[2] = { action: "activate", fault };
    const expectState =
      fault.type === "missing"
        ? "CREATED"
        : ["stale-height", "delayed-index"].includes(fault.type)
          ? "PENDING"
          : "CONFIRMED";
    s.steps[3] = { action: "deliver", expect: expectState };
    const r = await secure(s);
    expect(r.status, fault.type).toBe("PASS");
    if (fault.type === "jitter") {
      const delay = (r: FaultReport) => r.timeline.find((e) => e.detail.includes(" delayed "))?.detail;
      expect(delay(r)).toBeDefined();
      expect(delay(await secure(s))).toBe(delay(r));
    }
  }
});
it("checks exact partial amounts and respects a custom threshold", async () => {
  expect(states(await secure("FAULT-010")).map((s) => s.creditedZat)).toEqual([0, 0, 0, 100000]);
  const s = parseScenario("FAULT-011");
  s.minConfirmations = 7;
  s.steps[2] = { action: "deliver", depth: 6, expect: "PENDING" };
  const r = await secure(s);
  expect(r.status).toBe("PASS");
  expect(states(r)[1]).toMatchObject({ reason: "LOW_DEPTH", ledger: "EMPTY" });
});

it("rejects an altered installment before reserving that output identity", async () => {
  const s = parseScenario("split-payment");
  s.steps.splice(
    3,
    0,
    { action: "activate", fault: { type: "wrong-amount", target: "wallet" } },
    { action: "deliver", expect: "PENDING" },
    { action: "clear" },
  );
  const r = await secure(s);
  expect(states(r)[1]).toMatchObject({ reason: "WRONG_AMOUNT", verified: false, credits: 0 });
  expect(r.status).toBe("PASS");
  expect(r.final).toMatchObject({ creditedZat: 100000, fulfillments: 1 });
});
