import { expect, it, vi, afterEach } from "vitest";
import { randomUUID } from "node:crypto";
import { Transport, capabilities } from "../../packages/payment-adapters/src/http.js";
import { Session, paymentBody } from "../../packages/payment-adapters/src/rest.js";
import {
  profileSchema,
  methods,
  creationSchema,
  deliverySchema,
  inspectionSchema,
  zat,
  zatSchema,
} from "../../packages/payment-adapters/src/protocol.js";
import { payment, invoice } from "../../packages/test-runner/src/scenarios.js";
import { requiredCapabilities } from "../../packages/payment-adapters/src/index.js";
import { parseScenario } from "../../packages/scenario-engine/src/index.js";
import { MAX_ZAT } from "../../packages/shared/src/index.js";

const profile = profileSchema.parse({ id: "unit", name: "Unit", port: 4101, timeoutMs: 80 });
const health = {
  application: "Shop",
  status: "ready",
  environment: "test",
  protocolVersion: "1.0",
  syntheticOnly: true,
  fulfillment: "stub",
};
const flags = Object.fromEntries(methods.map((k) => [k, true]));
const features = { protocolVersion: "1.0", capabilities: flags };
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
it("accepts only canonical bounded zatoshi strings", () => {
  for (const n of [0, 99999, 100000, MAX_ZAT]) expect(zat(n)).toBe(String(n));
  for (const n of [MAX_ZAT + 1, -1, 3.2, Infinity]) expect(() => zat(n)).toThrow();
  for (const n of ["1.0", "3e2", "02", "-1", " 3000", "9999999999999999"])
    expect(zatSchema.safeParse(n).success).toBe(false);
});
it("limits connection profiles to a server-side loopback port", () => {
  for (const port of ["http://127.0.0.1:4101", 0, 80, 65536, 5.1])
    expect(profileSchema.safeParse({ ...profile, port }).success).toBe(false);
  for (const other of [{ url: "https://example.org" }, { token: "raw" }, { tokenEnv: "ZCASH_RPC_KEY" }])
    expect(profileSchema.safeParse({ ...profile, ...other }).success).toBe(false);
});
it("validates provenance, identity and amounts on requests and snapshots", () => {
  const scope = { runId: randomUUID(), provenance: "SYNTHETIC" };
  const valid = {
    ...scope,
    orderId: randomUUID(),
    network: "testnet",
    address: invoice.address,
    expectedAmountZat: "100000",
    minConfirmations: 3,
  };
  expect(creationSchema.parse(valid)).toEqual(valid);
  for (const invalid of [
    { ...valid, provenance: "LIVE_TESTNET" },
    { ...valid, expectedAmountZat: 100000 },
    { ...valid, runId: "all" },
    { ...valid, secret: "raw" },
  ])
    expect(creationSchema.safeParse(invalid).success).toBe(false);
  const body = deliverySchema.parse({
    ...scope,
    invoiceId: randomUUID(),
    eventId: randomUUID(),
    result: paymentBody(payment(), 1),
  });
  expect(body.result).toMatchObject({ receipt: { amountZat: "100000" } });
  expect(() =>
    paymentBody({ ...payment(), transaction: { ...payment().transaction, source: "LIVE" } }, 2),
  ).toThrow();
  expect(inspectionSchema.safeParse({ credits: -1, invoice: "DONE" }).success).toBe(false);
});
it("matches optional capabilities and rejects missing mandatory methods", () => {
  expect(capabilities(features)).toEqual({ available: ["receipt", "capture"], privacy: false });
  expect(
    capabilities({ ...features, capabilities: { ...flags, concurrentEvents: true } }).available,
  ).toContain("parallel");
  expect(requiredCapabilities(parseScenario("duplicate-payment-race").steps)).toContain("parallel");
  expect(() =>
    capabilities({ ...features, capabilities: { ...flags, resetTestEnvironment: false } }),
  ).toThrow(/resetTestEnvironment/);
});
it("does not follow redirects, accept malformed bodies or reflect server diagnostics", async () => {
  for (const [status, payload] of [
    [302, "redirect"],
    [200, "x".repeat(131073)],
    [200, "broken"],
    [403, "secret-value"],
    [200, JSON.stringify({ ...health, environment: "production" })],
  ] as const) {
    const request = vi.fn(
      async () => new Response(payload, { status, headers: { "content-type": "application/json" } }),
    );
    vi.stubGlobal("fetch", request);
    const events: string[] = [];
    await expect(new Transport(profile, (_, d) => events.push(d)).health()).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(
      "http://127.0.0.1:4101/zecfault/health",
      expect.objectContaining({ redirect: "manual" }),
    );
    expect(JSON.stringify(events)).not.toContain("secret-value");
  }
});
it("applies timeout and caller cancellation without exposing credentials", async () => {
  vi.stubGlobal(
    "fetch",
    (_: string, init: RequestInit) =>
      new Promise((_resolve, reject) =>
        init.signal?.addEventListener("abort", () => reject(Error("token"))),
      ),
  );
  const http = new Transport(profile);
  await expect(http.health()).rejects.toThrow(/timed out/);
  const ac = new AbortController();
  const work = http.health(ac.signal);
  ac.abort();
  await expect(work).rejects.toThrow(/cancelled/);
});
it("binds replies to unique run IDs and records only safe fields", async () => {
  const events: string[] = [];
  const create = () =>
    new Session({ profile, available: ["receipt", "capture"], privacy: false }, undefined, (_, d) =>
      events.push(d),
    );
  const a = create(),
    b = create();
  expect(a.scope.runId).not.toBe(b.scope.runId);
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json(health))
    .mockResolvedValueOnce(Response.json(features))
    .mockResolvedValueOnce(
      Response.json({
        runId: b.scope.runId,
        invoiceId: randomUUID(),
        accepted: true,
        injected: [],
        diagnostic: "secret-value",
      }),
    );
  vi.stubGlobal("fetch", request);
  await expect(a.create(invoice, { minConfirmations: 3 })).rejects.toThrow(/different run/);
  expect(JSON.stringify(events)).not.toContain("secret-value");
});
it("does not reset an app which switches to production after the initial health check", async () => {
  const a = new Session({ profile, available: ["receipt", "capture"], privacy: false });
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json(health))
    .mockResolvedValueOnce(Response.json(features))
    .mockResolvedValueOnce(
      Response.json({ runId: a.scope.runId, invoiceId: randomUUID(), accepted: true, injected: [] }),
    )
    .mockResolvedValueOnce(Response.json({ ...health, environment: "production" }));
  vi.stubGlobal("fetch", request);
  await a.create(invoice, { minConfirmations: 3 });
  await expect(a.reset()).rejects.toThrow();
  expect(request.mock.calls.some((v) => v[0].endsWith("/reset"))).toBe(false);
});
