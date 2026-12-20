import { afterEach, expect, it } from "vitest";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { buildApi } from "../../apps/api/src/app.js";
import { filename } from "../../apps/api/src/archive.js";
import { parseReport } from "../../apps/web/src/importReport.js";
const directory = () => mkdtempSync(join(tmpdir(), "zecfault-archive-"));
const temporary: string[] = [];
afterEach(() => {
  for (const path of temporary.splice(0)) rmSync(path, { recursive: true, force: true });
});
it("restores only final reports and keeps both export paths available after restart", async () => {
  const historyDirectory = directory();
  temporary.push(historyDirectory);
  const app = await buildApi({ historyDirectory, intervalMs: 0 });
  const post = async (url: string, payload: object) =>
    (await app.inject({ url, method: "POST", payload })).json().id;
  const fault = await post("/api/scenarios/run", {
    scenario: "duplicate-payment-race",
    target: "secure",
  });
  const suite = await post("/api/tests/run", { target: "secure" });
  for (let i = 0; i < 100; i++) {
    if (
      (await app.inject(`/api/runs/${fault}`)).json().state === "COMPLETE" &&
      (await app.inject(`/api/tests/runs/${suite}`)).json().state === "COMPLETE"
    )
      break;
    await wait(20);
  }
  await app.close();
  expect(readFileSync(join(historyDirectory, filename), "utf8")).not.toMatch(
    /SYNTHETIC_(KEY|MEMO|CREDENTIAL)_/,
  );
  const next = await buildApi({ historyDirectory });
  try {
    expect((await next.inject("/api/history/status")).json().storage).toBe("disk");
    expect((await next.inject("/api/runs")).json()[0].id).toBe(fault);
    expect((await next.inject("/api/reports")).json()[0].id).toBe(suite);
    for (const url of [`/api/runs/${fault}/report`, `/api/reports/${suite}/export`]) {
      const data = await parseReport((await next.inject(url)).body);
      expect(data).toMatchObject({ legacy: false, original: "FIXTURE" });
    }
  } finally {
    await next.close();
  }
});
it("preserves an invalid archive and warns the client", async () => {
  const root = directory();
  temporary.push(root);
  const file = join(root, filename);
  writeFileSync(file, "invalid");
  const app = await buildApi({ historyDirectory: root });
  try {
    expect((await app.inject("/api/history/status")).json().storage).toBe("error");
    expect(readFileSync(file, "utf8")).toBe("invalid");
  } finally {
    await app.close();
  }
});
it("imports current CLI fault and privacy JSON without registering a run", async () => {
  const root = directory();
  temporary.push(root);
  for (const args of [
    ["scenarios", "run", "depth-boundary", "--json"],
    ["test", "--target", "secure", "--json"],
  ]) {
    const result = spawnSync(
      process.execPath,
      [
        "--import",
        pathToFileURL(createRequire(import.meta.url).resolve("tsx")).href,
        join(process.cwd(), "packages/cli/src/index.ts"),
        ...args,
      ],
      { encoding: "utf8", cwd: root },
    );
    expect(result.status, result.stderr).toBe(0);
    expect(await parseReport(result.stdout)).toMatchObject({
      legacy: false,
      original: "FIXTURE",
      source: "IMPORTED",
    });
  }
}, 15000);
