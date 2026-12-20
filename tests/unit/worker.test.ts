import { expect, it, vi } from "vitest";
import worker from "../../apps/worker/src/index.js";
import { demoIds } from "../../packages/transaction-inspector/src/index.js";

const origin = "https://demo.example";
const limit = vi.fn(async () => ({ success: false }));
const send = (path: string, init?: RequestInit) =>
  worker.fetch(new Request(`${origin}/api/${path}`, init), { PUBLIC_READS: { limit } });
const post = (data: unknown) => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(data),
});

it("the public demo exposes no store, report, wallet or scenario execution API", async () => {
  for (const path of [
    "integrations",
    "runs",
    "reports",
    "wallet",
    "tests/run",
    "scenarios/run",
    "transactions/compare?url=other",
  ]) {
    expect((await send(path)).status).toBe(404);
    expect((await send(path, post({}))).status).toBe(404);
  }
  expect(
    (await send("network/status", { headers: { origin: "https://unrelated.example" } })).status,
  ).toBe(403);
});

it("reads only fixture transactions when live quota is exhausted", async () => {
  const path = `transactions/${demoIds.mixed}`;
  const pair = { first: demoIds.mixed, second: demoIds.shielded, source: "FIXTURE" };
  const read = await send(`${path}?source=FIXTURE`);
  expect(read.status).toBe(200);
  expect(read.headers.get("cache-control")).toBe("no-store");
  expect(await read.json()).toMatchObject({ txid: demoIds.mixed, source: "FIXTURE" });
  expect((await send("transactions/compare", post(pair))).status).toBe(200);
  expect((await send("transactions/compare", post({ ...pair, url: "x" }))).status).toBe(400);
  expect((await send("transactions/compare", post("x".repeat(513)))).status).toBe(413);
  expect((await send(`${path}?source=LIVE`)).status).toBe(429);
  expect((await send("network/status")).status).toBe(429);
  expect((await send("transactions/compare", post({ ...pair, source: "LIVE" }))).status).toBe(429);
});
