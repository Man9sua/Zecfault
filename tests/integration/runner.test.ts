import { it, expect } from "vitest";
import { checkout } from "../../apps/demo-checkout/src/index.js";
import { runSuite } from "../../packages/test-runner/src/index.js";

it("requires evidence of injection for both leak checks", async () => {
  const r = await runSuite(({ minConfirmations }) => checkout("secure")({ minConfirmations }), {
    ids: ["PRIV-002", "PRIV-005"],
    application: "custom",
  });
  expect(r.counts.ERROR).toBe(2);
});
it("checks raw adapter replies even when the capture omits a leaking field", async () => {
  const report = await runSuite(
    (controls) => {
      const app = checkout("secure")(controls);
      return {
        ...app,
        create: async (input) => ({
          ...(await app.create(input)),
          extra: controls.syntheticSecret ?? input.memo,
        }),
      };
    },
    { application: "custom", ids: ["PRIV-002", "PRIV-005"] },
  );
  expect(report.counts.FAIL).toBe(2);
  expect(JSON.stringify(report)).not.toContain("SYNTHETIC_");
});
it("bases results on observations regardless of the application name", async () => {
  const insecure = await runSuite(checkout("vulnerable"), { application: "secure" });
  const fixed = await runSuite(checkout("secure"), { application: "vulnerable" });
  expect(insecure.counts).toEqual({ PASS: 0, FAIL: 8, SKIP: 0, ERROR: 0 });
  expect(fixed.counts).toEqual({ PASS: 8, FAIL: 0, SKIP: 0, ERROR: 0 });
  for (const r of [...fixed.results, ...insecure.results]) {
    expect(r.evidence.length).toBeGreaterThan(0);
    expect(r.source).toBe("FIXTURE");
  }
});
it("flags missing capture and hides arbitrary adapter errors", async () => {
  const r = await runSuite(
    (c) => ({ ...checkout("secure")(c), capture: () => ({ logs: [], responses: [] }) }),
    { ids: ["PRIV-002"], application: "custom" },
  );
  expect(r.counts.ERROR).toBe(1);
  const failed = await runSuite(
    () => {
      throw Error("PRIVATE_DATA");
    },
    { ids: ["PAY-001"], application: "custom" },
  );
  expect(JSON.stringify(failed)).not.toContain("PRIVATE_DATA");
  expect(failed.results[0]?.source).toBe("UNAVAILABLE");
});
it("supports individual selection, progress and cancellation", async () => {
  const controller = new AbortController();
  const r = await runSuite(checkout("secure"), {
    application: "secure",
    ids: ["PAY-001", "PAY-002"],
    signal: controller.signal,
    progress: () => controller.abort(),
  });
  expect(r.counts.PASS).toBe(1);
  expect(r.counts.SKIP).toBe(1);
  expect(r.cancelled).toBe(true);
  await expect(
    runSuite(checkout("secure"), { application: "secure", ids: ["not-a-test"] }),
  ).rejects.toThrow();
});
