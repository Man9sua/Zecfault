import { it, expect, afterAll, vi } from "vitest";
import { setTimeout as delay } from "node:timers/promises";
import { buildApi } from "../../apps/api/src/app.js";
import { adapter } from "../../packages/zcash-adapter/src/index.js";
import { testnetSamples } from "../../packages/shared/src/index.js";
import { demoIds } from "../../packages/transaction-inspector/src/index.js";
import { runSuite } from "../../packages/test-runner/src/index.js";
import { checkout } from "../../apps/demo-checkout/src/index.js";

const rpc = vi.fn().mockRejectedValue(new Error("sensitive data"));
const app = await buildApi({ node: adapter(rpc), intervalMs: 1 });
afterAll(() => app.close());
const post = (url: string, payload: object) => app.inject({ url, method: "POST", payload });
it("publishes OpenAPI and validates and limits local requests", async () => {
  const docs = await app.inject("/docs/json");
  expect(docs.json().paths["/api/tests/run"].post.requestBody).toBeTruthy();
  expect(
    docs.json().paths["/api/tests/run"].post.responses["202"].content["application/json"].schema
      .properties.id,
  ).toBeTruthy();
  const res = await post("/api/tests/run", { target: "http://example.org", command: "sensitive data" });
  expect(res.statusCode).toBe(400);
  expect(res.json().error.requestId).toBe(res.headers["x-request-id"]);
  expect(res.body).not.toContain("sensitive");
  expect(
    (await post("/api/tests/run", { target: "secure", url: "http://example.org" })).statusCode,
  ).toBe(400);
  expect(
    (await app.inject({ url: "/api/health", headers: { origin: "https://example.org" } })).statusCode,
  ).toBe(403);
  expect((await app.inject({ url: "/api/health", headers: { host: "example.org" } })).statusCode).toBe(
    403,
  );
  expect((await post("/api/payment-uri/validate", { uri: "a".repeat(132000) })).statusCode).toBe(413);
  const limited = await buildApi({ node: adapter(rpc), maxRequests: 1 });
  await limited.inject("/api/health");
  expect((await limited.inject("/api/health")).statusCode).toBe(429);
  await limited.close();
});
it("never silently falls back to fixture data", async () => {
  const path = `/api/transactions/${demoIds.shielded}`;
  expect((await app.inject(`${path}?source=FIXTURE`)).json().source).toBe("FIXTURE");
  expect((await app.inject("/api/transactions/invalid")).statusCode).toBe(400);
  const res = await app.inject(path);
  expect(res.json().source).toBe("UNAVAILABLE");
  expect(res.body).not.toContain("sensitive");
  expect(
    (
      await post("/api/transactions/compare", {
        source: "FIXTURE",
        first: demoIds.shielded,
        second: demoIds.transparent,
      })
    ).json().differences,
  ).toContain("classification");
});
it("round-trips a payment without echoing the memo on validation", async () => {
  const input = { payments: [{ address: testnetSamples.sapling, memo: "private sample", amount: "1" }] };
  const res = await post("/api/payment-uri/generate", input);
  const { uri } = res.json();
  expect(res.statusCode).toBe(200);
  expect((await post("/api/payment-uri/decode", { uri })).json().payments[0].memo).toBe(
    "private sample",
  );
  const validated = await post("/api/payment-uri/validate", { uri });
  expect(validated.json().valid).toBe(true);
  expect(validated.body).not.toContain("private sample");
  expect((await post("/api/payment-uri/validate", { uri: "zcash:invalid" })).statusCode).toBe(400);
});
it.each(["vulnerable", "secure"] as const)("runs and exports %s demo", async (target) => {
  const res = await post("/api/tests/run", { target });
  expect(res.statusCode).toBe(202);
  const { id } = res.json();
  await vi.waitFor(async () =>
    expect((await app.inject(`/api/tests/runs/${id}`)).json().state).toBe("COMPLETE"),
  );
  const expected = await runSuite(checkout(target), { application: target });
  expect((await app.inject(`/api/reports/${id}`)).json().counts).toEqual(expected.counts);
  for (const format of ["json", "markdown", "junit"]) {
    const file = await app.inject(`/api/reports/${id}/export?format=${format}`);
    expect(file.statusCode).toBe(200);
    expect(file.headers["content-disposition"]).toContain("attachment");
    expect(file.body).toContain("PRIV-002");
    expect(file.body).not.toContain("SYNTHETIC_");
  }
});
it("can cancel a suite and preserves skipped evidence", async () => {
  const { id } = (await post("/api/tests/run", { target: "secure" })).json();
  await post(`/api/tests/runs/${id}/cancel`, {});
  await delay(20);
  const result = await app.inject(`/api/reports/${id}`);
  expect(result.json().cancelled).toBe(true);
  expect(result.json().counts.SKIP).toBeGreaterThan(0);
});
