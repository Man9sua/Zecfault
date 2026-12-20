import { afterAll, beforeAll, expect, it } from "vitest";
import { setTimeout as delay } from "node:timers/promises";
import { buildApi } from "../../apps/api/src/app.js";
import { storeProcess } from "../store-process.js";
import { catalog } from "../../packages/scenario-engine/src/index.js";
import { invoice, payment } from "../../packages/test-runner/src/scenarios.js";
import { Session } from "../../packages/payment-adapters/src/rest.js";
import type { Profile } from "../../packages/payment-adapters/src/protocol.js";

const stores: Awaited<ReturnType<typeof storeProcess>>[] = [];
const profiles: Profile[] = [];
let api: Awaited<ReturnType<typeof buildApi>>;
const post = async (url: string, payload: object) =>
  api.inject({ url: `/api/${url}`, method: "POST", payload });
const get = async (path: string) => (await api.inject(`/api/${path}`)).json();
async function complete(path: string) {
  for (let n = 0; n < 400; n++) {
    const view = await get(path);
    if (view.state !== "RUNNING") return view;
    await delay(25);
  }
  throw Error("Job timeout");
}
beforeAll(async () => {
  for (const mode of ["secure", "vulnerable"] as const) {
    const store = await storeProcess(mode);
    stores.push(store);
    profiles.push({
      id: `shop-${stores.length}`,
      name: `Store ${stores.length}`,
      port: store.port,
      timeoutMs: 1800,
    });
  }
  process.env.ZECFAULT_PROFILES = JSON.stringify(profiles);
  api = await buildApi({ intervalMs: 0, maxRequests: 1800 });
}, 20000);
afterAll(async () => {
  await api?.close();
  await Promise.all(stores.map((s) => s.close()));
  delete process.env.ZECFAULT_PROFILES;
});
it("gates unregistered profiles, external URLs and compatibility before execution", async () => {
  for (const payload of [
    { action: "add", name: "fake", profile: "unknown" },
    { action: "add", name: "fake", profile: "shop-1", url: "http://example.org" },
  ])
    expect((await post("integrations", payload)).statusCode).toBe(400);
  expect(
    (await post("scenarios/run", { target: "app:shop-1", scenario: "rpc-outage" })).statusCode,
  ).toBe(409);
  expect(
    (
      await api.inject({
        method: "POST",
        url: "/api/integrations",
        remoteAddress: "192.0.2.1",
        payload: { action: "test", profile: "shop-1" },
      })
    ).statusCode,
  ).toBe(403);
});
it("adds independent processes, probes isolation, verifies reset, rejects unsupported restart", async () => {
  for (const p of profiles) {
    const response = await post("integrations", { action: "add", name: p.name, profile: p.id });
    const info = response.json().items.at(-1);
    expect(info, JSON.stringify(info)).toMatchObject({
      status: "Connected",
      compatible: true,
      privacy: true,
    });
    expect(info.scenarios).toHaveLength(catalog.length - 1);
    expect(response.body).not.toContain(String(p.port));
    expect(
      (await post("scenarios/run", { target: info.id, scenario: "checkout-restart" })).statusCode,
    ).toBe(409);
  }
});
it("applies identical concurrent events to both stores and exports measured evidence", async () => {
  const jobs = await Promise.all(
    profiles.map((p) =>
      post("scenarios/run", { target: `app:${p.id}`, scenario: "duplicate-payment-race" }),
    ),
  );
  const results = await Promise.all(jobs.map((r) => complete(`runs/${r.json().id}`)));
  for (const [i, job] of results.entries()) {
    const report = job.reports[0];
    expect(report).toMatchObject({
      status: i ? "FAIL" : "PASS",
      cleaned: true,
      provenance: "SYNTHETIC",
      final: { credits: i ? 5 : 1, fulfillments: i ? 5 : 1, creditedZat: i ? 500000 : 100000 },
    });
    for (const kind of ["http-start", "http-end", "state", "assert", "capture", "cleanup"])
      expect(report.timeline).toContainEqual(expect.objectContaining({ kind }));
    expect(
      report.timeline.filter(
        (e: { detail: string; kind: string }) =>
          e.kind === "http-start" && e.detail.includes("/payment"),
      ),
    ).toHaveLength(5);
    expect(
      report.assertions.some((a: { id: string; pass: boolean }) => a.id === "single-credit" && !a.pass),
    ).toBe(!!i);
    for (const format of ["json", "junit", "markdown"]) {
      const exportFile = await api.inject(`/api/runs/${job.id}/report?format=${format}`);
      expect(exportFile.statusCode).toBe(200);
      expect(exportFile.body).not.toMatch(/SYNTHETIC_(KEY|MEMO|USER|CREDENTIAL)_/);
    }
  }
});
it("executes every supported preset against the independent secure store", async () => {
  for (const s of catalog.filter((s) => s.id !== "checkout-restart")) {
    const job = await post("scenarios/run", { target: "app:shop-1", scenario: s.id });
    const report = (await complete(`runs/${job.json().id}`)).reports[0];
    expect(
      report.status,
      s.id +
        JSON.stringify(report.assertions.filter((a: { pass: boolean }) => !a.pass)) +
        JSON.stringify(report.limitations),
    ).toBe("PASS");
    if (s.id === "rpc-outage")
      expect(report.timeline).toContainEqual(
        expect.objectContaining({
          kind: "state",
          state: expect.objectContaining({ invoice: "UNKNOWN", credits: 0 }),
        }),
      );
  }
}, 25000);
it("runs privacy checks on both apps, detects actual leaks and exports only safe observations", async () => {
  for (const [i, p] of profiles.entries()) {
    const job = await post("tests/run", { target: `app:${p.id}` });
    const id = job.json().id;
    await complete(`tests/runs/${id}`);
    const report = await get(`reports/${id}`);
    expect(
      report.counts,
      JSON.stringify(report.results?.map((r: { id: string; observed: string }) => [r.id, r.observed])),
    ).toMatchObject({ PASS: i ? 0 : 9, FAIL: i ? 9 : 0, ERROR: 0 });
    expect(report.source).toBe("SYNTHETIC");
    for (const format of ["json", "markdown", "junit"]) {
      const out = await api.inject(`/api/reports/${id}/export?format=${format}`);
      expect(out.statusCode).toBe(200);
      expect(out.body).not.toMatch(/SYNTHETIC_(KEY|MEMO|CREDENTIAL|USER)_/);
    }
  }
}, 20000);
it("isolates simultaneous test stores, cleanup leaves the other bill untouched", async () => {
  const profile = profiles[0];
  if (!profile) throw Error("profile missing");
  const create = () => new Session({ profile, available: ["receipt", "capture"], privacy: true });
  const a = create(),
    b = create();
  try {
    const [first, second] = await Promise.all(
      [a, b].map((s) => s.create(invoice, { minConfirmations: 3 })),
    );
    if (!first?.id || !second?.id) throw Error("Invoice unavailable");
    expect(a.scope.runId).not.toBe(b.scope.runId);
    await a.expectMissing(second.id);
    await a.submit(first.id, payment());
    await a.reset();
    expect((await b.status(second.id)).credits).toBe(0);
    expect((await b.capture()).logs).toHaveLength(1);
  } finally {
    await Promise.all([a.reset(), b.reset()]);
  }
});
it("cancels an active external run and verifies scoped cleanup", async () => {
  const job = await post("scenarios/run", { target: "app:shop-1", scenario: "rpc-outage" });
  const { id } = job.json();
  for (let n = 0; n < 45; n++) {
    const run = await get(`runs/${id}`);
    if (run.timelines[0].some((event: { kind: string }) => event.kind === "request-error")) break;
    await delay(10);
  }
  const response = await post(`runs/${id}/cancel`, {});
  expect(response.json().reports[0]).toMatchObject({ status: "CANCELLED", cleaned: true });
  const logs = await fetch(`http://127.0.0.1:${profiles[0]?.port}/zecfault/logs?runId=${id}`, {
    headers: { "X-ZecFault-Environment": "test" },
  });
  expect(await logs.json()).toMatchObject({ runId: id, logs: [], responses: [] });
});
it("supports local TicketShop and lifecycle management", async () => {
  const app = { name: "My Tickets", profile: "ticketshop" };
  const info = (await post("integrations", { ...app, action: "add" })).json().items.at(-1);
  expect(info).toMatchObject({ type: "Local", compatible: true, privacy: false });
  const job = await post("scenarios/run", { target: info.id, scenario: "rpc-outage" });
  expect((await complete(`runs/${job.json().id}`)).reports[0].status).toBe("PASS");
  const suite = await post("tests/run", { target: info.id, ids: ["PAY-001"] });
  expect((await complete(`tests/runs/${suite.json().id}`)).results[0].status).toBe("UNSUPPORTED");
  for (const action of ["test", "edit", "disconnect", "delete"]) {
    const response = await post("integrations", {
      action,
      profile: app.profile,
      ...(action === "edit" ? { name: "Renamed" } : {}),
    });
    expect(response.statusCode).toBe(200);
    if (action === "disconnect")
      expect((await post("scenarios/run", { target: info.id, scenario: "rpc-outage" })).statusCode).toBe(
        409,
      );
  }
  expect((await get("integrations")).items).toHaveLength(2);
});
