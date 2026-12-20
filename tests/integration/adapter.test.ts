import { it, expect } from "vitest";
import { ticketAdapter } from "../../scripts/example-adapter.js";
import { executeScenario, parseScenario } from "../../packages/scenario-engine/src/index.js";

it("adapts the independent in-process ticket example and skips unsupported reorganization", async () => {
  for (const id of ["duplicate-payment-race", "rpc-outage"]) {
    const report = await executeScenario(parseScenario(id), ticketAdapter);
    expect(report).toMatchObject({
      target: "custom",
      status: "PASS",
      cleaned: true,
      final: { credits: 1, fulfillments: 1 },
    });
  }
  expect((await executeScenario(parseScenario("reorg-recovery"), ticketAdapter)).status).toBe("SKIP");
});

it("does not use an adapter label or a convincing final snapshot instead of a provider read", async () => {
  const adapter = ticketAdapter();
  adapter.deliverTestPaymentEvidence = async () => ({ accepted: true });
  const r = await executeScenario(parseScenario("duplicate-payment-race"), () => adapter);
  expect(r.status).toBe("ERROR");
  expect(r.cleaned).toBe(true);
});

it("does not expose arbitrary exceptions or pass a run with failed cleanup", async () => {
  const adapter = ticketAdapter();
  adapter.resetTestEnvironment = async () => {
    throw Error("untrusted secret");
  };
  const r = await executeScenario(parseScenario("duplicate-payment-race"), () => adapter);
  expect(r.status).toBe("ERROR");
  expect(r.cleaned).toBe(false);
  expect(JSON.stringify(r)).not.toContain("untrusted secret");
});

it("requires captured application replies even when a direct reply was available", async () => {
  const app = ticketAdapter();
  app.collectControlledLogs = () => ({ logs: ["event"], responses: [], injected: true });
  const report = await executeScenario(parseScenario("failure-leakage"), () => app);
  expect(report.status).toBe("ERROR");
  expect(report.cleaned).toBe(true);
});
