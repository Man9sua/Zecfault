import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, expect, it, vi } from "vitest";
import { buildApi } from "../../apps/api/src/app.js";
import { configHash, parseScenario } from "../../packages/scenario-engine/src/index.js";
import type { FaultRun, Scenario } from "../../packages/scenario-engine/src/model.js";
import { demoIds } from "../../packages/transaction-inspector/src/index.js";
import { adapter } from "../../packages/zcash-adapter/src/index.js";

const rpc = vi.fn().mockRejectedValue(new Error("No live RPC during fixture tests"));
const app = await buildApi({ node: adapter(rpc) });
const race = parseScenario("duplicate-payment-race");
const post = (url: string, payload: object) => app.inject({ url, method: "POST", payload });
afterAll(async () => {
  await app.close();
  expect(rpc).not.toHaveBeenCalled();
});

it("publishes scenario schemas and validates the exported configuration without starting a job", async () => {
  const { paths } = (await app.inject("/docs/json")).json();
  expect(paths["/api/scenarios/run"].post.responses["202"]).toBeDefined();
  expect((await app.inject("/api/faults/catalog")).json()).toContain("outage");
  const list = (await app.inject("/api/scenarios")).json<Scenario[]>();
  expect(list).toContainEqual(race);
  const prior = (await app.inject("/api/runs")).json();
  const validated = await post("/api/scenarios/validate", { ...race, seed: 37 });
  expect(validated.json()).toEqual({
    scenario: { ...race, seed: 37 },
    hash: configHash({ ...race, seed: 37 }),
  });
  expect((await app.inject("/api/runs")).json()).toEqual(prior);
});

it("restricts scenarios to local callers, declared targets and validated steps", async () => {
  const url = "/api/scenarios/run";
  const payload = { target: "secure", scenario: race.id };
  for (const headers of [{ origin: "https://example.org" }, { host: "example.org" }]) {
    expect((await app.inject({ url, method: "POST", payload, headers })).statusCode).toBe(403);
  }
  const remote = await app.inject({
    url,
    method: "POST",
    payload,
    remoteAddress: "192.0.2.1",
    headers: { host: "localhost", "x-forwarded-for": "127.0.0.1" },
  });
  expect(remote.statusCode).toBe(403);
  const invalid = [
    { scenario: race.id },
    { ...payload, target: "https://example.org" },
    { ...payload, command: "sensitive" },
    { ...payload, scenario: { ...race, steps: [{ action: "exec", command: "sensitive" }] } },
    { ...payload, scenario: { ...race, timeoutMs: 1e9 } },
  ];
  for (const body of invalid) {
    const res = await post(url, body);
    expect(res.statusCode).toBe(400);
    expect(res.body).not.toContain("sensitive");
    expect(res.json().source).toBe("UNAVAILABLE");
  }
  expect((await post("/api/scenarios/compare", payload)).statusCode).toBe(400);
  expect((await app.inject("/api/runs/invalid")).statusCode).toBe(400);
  expect((await app.inject("/api/runs/edf82634-7a07-4de7-8a45-0675cedee58f")).statusCode).toBe(404);
});

it("compares isolated checkouts and exports the observed evidence in all formats", async () => {
  const accepted = await post("/api/scenarios/compare", { scenario: race.id });
  expect(accepted.statusCode).toBe(202);
  const { id } = accepted.json<FaultRun>();
  const path = `/api/runs/${id}`;
  const completed = await vi.waitFor(
    async () => {
      const run = (await app.inject(path)).json<FaultRun>();
      expect(run.state).toBe("COMPLETE");
      return run;
    },
    { timeout: 5000 },
  );
  expect(completed.reports.map((report) => [report.target, report.status, report.cleaned])).toEqual([
    ["vulnerable", "FAIL", true],
    ["secure", "PASS", true],
  ]);
  expect((await app.inject("/api/runs")).json()[0]).toEqual({
    id,
    title: race.title,
    targets: ["vulnerable", "secure"],
    state: "COMPLETE",
  });
  const timeline = await app.inject(`${path}/timeline`);
  expect(timeline.headers["content-disposition"]).toContain("attachment");
  expect(timeline.json().timelines).toEqual(completed.reports.map((r) => r.timeline));
  for (const [format, mime] of [
    ["json", "application/json"],
    ["markdown", "text/markdown"],
    ["junit", "application/xml"],
  ] as const) {
    const result = await app.inject(`${path}/report?format=${format}`);
    expect(result.statusCode).toBe(200);
    expect(result.headers["content-disposition"]).toContain("attachment");
    expect(result.headers["content-type"]).toContain(mime);
    expect(result.body).not.toContain("SYNTHETIC_");
    if (format === "json") expect(result.json().id).toBe(id);
    else expect(result.body).toContain("secure");
  }
  expect((await app.inject(`${path}/report?format=html`)).statusCode).toBe(400);
  expect((await post(`${path}/cancel`, {})).json().state).toBe("COMPLETE");
}, 10000);

it("limits active jobs and waits for cancellation before returning evidence", async () => {
  const scenario = structuredClone(race);
  scenario.steps.splice(2, 0, { action: "wait", ms: 500 });
  const start = () => post("/api/scenarios/run", { target: "secure", scenario });
  const runs = [(await start()).json<FaultRun>(), (await start()).json<FaultRun>()];
  expect(runs.map((run) => run.state)).toEqual(["RUNNING", "RUNNING"]);
  expect((await start()).statusCode).toBe(429);
  for (const { id } of runs) {
    const path = `/api/runs/${id}`;
    expect((await app.inject(`${path}/report`)).statusCode).toBe(409);
    const cancelled = (await post(`${path}/cancel`, {})).json<FaultRun>();
    expect(cancelled.state).toBe("CANCELLED");
    expect(cancelled.reports[0]?.cleaned).toBe(true);
    expect((await app.inject(`${path}/report`)).json().state).toBe("CANCELLED");
  }
});

it("preserves contradictory network labels and tip heights on the wire", async () => {
  const started = await post("/api/scenarios/run", { scenario: "wrong-network", target: "secure" });
  expect(started.statusCode).toBe(202);
  const { id } = started.json<FaultRun>();
  const complete = await vi.waitFor(async () => {
    const response = await app.inject(`/api/runs/${id}`);
    expect(response.statusCode).toBe(200);
    const run = response.json<FaultRun>();
    expect(run.state).toBe("COMPLETE");
    return run;
  });
  const timeline = complete.reports[0]?.timeline;
  expect(timeline?.find((e) => e.observation?.layer === "inclusion")?.observation).toMatchObject({
    network: "testnet",
    tipHeight: 102,
  });
  expect(timeline?.find((e) => e.observation?.layer === "wallet")?.observation).toMatchObject({
    network: "mainnet",
    scanHeight: 102,
  });
  expect(complete.reports[0]?.status).toBe("PASS");
});

it("exports saved CLI evidence by UUID, respects exit codes and preserves TXID comparison", () => {
  const base = resolve(tmpdir());
  const cwd = mkdtempSync(join(base, "zecfault-cli-"));
  const loader = pathToFileURL(createRequire(import.meta.url).resolve("tsx")).href;
  const cli = (...args: string[]) =>
    spawnSync(
      process.execPath,
      ["--import", loader, resolve("packages/cli/src/index.ts"), ...args, "--json"],
      { encoding: "utf8", cwd, timeout: 10000 },
    );
  try {
    writeFileSync(join(cwd, "scenario.json"), JSON.stringify(race));
    expect(JSON.parse(cli("doctor").stdout)).toMatchObject({ ok: true, testnet: "NOT_CHECKED" });
    const validation = cli("scenarios", "validate", "scenario.json");
    expect(JSON.parse(validation.stdout).hash).toBe(configHash(race));
    const secure = cli("scenarios", "run", "scenario.json", "--seed", "37");
    expect(secure.status).toBe(0);
    expect(JSON.parse(secure.stdout).scenario.seed).toBe(37);
    const comparison = cli("compare", "--scenario", race.id);
    expect(comparison.status).toBe(1);
    const run = JSON.parse(comparison.stdout) as FaultRun;
    const file = statSync(join(cwd, ".studio", "runs", `${run.id}.json`));
    if (process.platform !== "win32") expect(file.mode & 0o077).toBe(0);
    const exported = cli("report", "--run-id", run.id, "--format", "json");
    expect(exported.status).toBe(0);
    expect(JSON.parse(exported.stdout)).toEqual(run);
    const invalid = cli("report", "--run-id", "../sensitive");
    expect(invalid.status).toBe(2);
    expect(invalid.stderr).not.toContain("sensitive");
    const tx = cli("compare", demoIds.shielded, demoIds.transparent, "--fixture");
    expect(JSON.parse(tx.stdout).differences).toContain("classification");
  } finally {
    if (dirname(cwd) === base) rmSync(cwd, { recursive: true, force: true });
  }
}, 30000);
