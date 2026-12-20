import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { observedTxid, testnetSamples } from "../../packages/shared/src/index.js";

test("browser worker scans a private log and exports masks without any upload", async ({ page }) => {
  const marker = "KEEP_LOCAL_93a0";
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET" || r.url().includes(marker) || r.postData()?.includes(marker))
      writes.push(r.method());
  });
  await page.goto("/tests");
  await page.getByRole("link", { name: "Analyze logs" }).click();
  const text = JSON.stringify({
    order_id: 1,
    txid: observedTxid,
    address: testnetSamples.sapling,
    secret: marker,
    memo: marker,
  });
  await page
    .getByLabel(/Log file/)
    .setInputFiles({ name: "private.ndjson", mimeType: "text/plain", buffer: Buffer.from(text) });
  await expect(page.getByRole("heading", { name: "Findings · 5" })).toBeVisible();
  await expect(page.getByRole("table")).toContainText("Order or user linked to payment");
  await expect(page.locator("body")).not.toContainText(marker);
  const ready = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export masked results" }).click();
  const report = await readFile(await (await ready).path(), "utf8");
  for (const value of [marker, testnetSamples.sapling, observedTxid])
    expect(report).not.toContain(value);
  expect(writes).toHaveLength(0);
  await page.screenshot({ path: "output/playwright/log-results.png" });
  await page.getByRole("button", { name: "Clear results" }).click();
  await expect(page.getByRole("table")).toHaveCount(0);
});

test("imports CLI results locally with original source and without replay", async ({ page }) => {
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET") writes.push(r.method());
  });
  await page.goto("/reports");
  await page.getByRole("button", { name: "Import CLI report" }).click();
  const field = page.getByLabel(/Report JSON/);
  await field.setInputFiles("docs/examples/rpc-outage.json");
  await expect(page.getByText("IMPORTED", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Evidence viewer" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Recovery timeline" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Replay run" })).toHaveCount(0);
  await field.setInputFiles("docs/examples/secure.json");
  await expect(page.locator(".findings summary")).toHaveCount(8);
  const malformed = JSON.parse(readFileSync("docs/examples/secure.json", "utf8"));
  malformed.schemaVersion = 8;
  await field.setInputFiles({
    name: "bad.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(malformed)),
  });
  await expect(page.getByRole("alert").first()).toContainText("Unsupported schemaVersion");
  expect(writes).toHaveLength(0);
});

test("batch sends only valid distinct IDs, limits concurrent reads, handles cancellation and provider limits", async ({
  page,
}) => {
  const ids = "abcde".split("").map((x) => x.repeat(64));
  const calls: string[] = [];
  let active = 0,
    peak = 0,
    throttle = false;
  await page.route("**/api/transactions/**", async (route) => {
    const url = route.request().url();
    calls.push(url);
    const id = url.split("/transactions/")[1]?.split("?")[0];
    active++;
    peak = Math.max(active, peak);
    await new Promise((resolve) => setTimeout(resolve, 160));
    active--;
    if (throttle) return route.fulfill({ status: 503, json: { error: { code: "RATE_LIMIT" } } });
    if (id === ids[1])
      return route.fulfill({ status: 404, json: { error: { code: "TX_UNAVAILABLE" } } });
    return route.fulfill({
      json: {
        source: "LIVE",
        network: "testnet",
        txid: id,
        classification: "Mixed",
        status: "CONFIRMED",
        confirmations: 10,
        height: 456,
        findings: [],
      },
    });
  });
  await page.goto("/inspect");
  await page.getByRole("link", { name: "Batch inspector" }).click();
  const field = page.getByLabel(/Import CSV or JSON/);
  await field.setInputFiles({
    name: "batch.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(`note,txid\n${[...ids, ids[0], "oops"].map((x) => `hidden,${x}`).join("\n")}`),
  });
  await expect(page.getByText("1 duplicates · 1 invalid")).toBeVisible();
  expect(calls).toHaveLength(0);
  const inspect = page.getByRole("button", { name: "Inspect Testnet" });
  await inspect.click();
  await expect(page.getByRole("status")).toHaveText("Complete · 5/5");
  expect(peak).toBe(2);
  expect(calls).toHaveLength(5);
  expect(calls.every((url) => url.endsWith("source=LIVE") && !url.includes("hidden"))).toBe(true);
  await expect(page.getByRole("table")).toContainText("UNAVAILABLE");
  const ready = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export batch JSON" }).click();
  const output = JSON.parse(await readFile(await (await ready).path(), "utf8"));
  expect(output.results).toHaveLength(5);
  await field.setInputFiles({
    name: "batch.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(ids)),
  });
  await inspect.click();
  await page.getByRole("button", { name: "Cancel batch" }).click();
  await expect(page.getByRole("status")).toContainText("Cancelled");
  throttle = true;
  await page.getByRole("button", { name: "Resume batch" }).click();
  await expect(page.getByRole("status")).toContainText("Rate limited");
  throttle = false;
  await page.getByRole("button", { name: "Resume batch" }).click();
  await expect(page.getByRole("status")).toHaveText("Complete · 5/5");
  await page.getByRole("table").getByRole("link").first().click();
  await expect(page.getByLabel("Transaction ID")).toHaveValue(ids[0] ?? "");
});

test("@live batch resolves a public TXID through the Testnet adapter", async ({ page }) => {
  test.setTimeout(160000);
  await page.goto("/inspect/batch");
  await page.getByLabel(/Paste TXIDs/).fill(`${observedTxid}\n${observedTxid}`);
  await page.getByRole("button", { name: "Validate list" }).click();
  await page.getByRole("button", { name: "Inspect Testnet" }).click();
  await expect(page.getByRole("status")).toContainText(/Complete|Rate limited/, { timeout: 35000 });
  if ((await page.getByRole("status").innerText()).includes("Rate limited")) {
    console.log("Provider rate limit. Retrying the remaining batch once.");
    await new Promise((resolve) => setTimeout(resolve, 61000));
    await page.getByRole("button", { name: "Resume batch" }).click();
  }
  await expect(page.getByRole("status")).toHaveText("Complete · 1/1", { timeout: 35000 });
  await expect(page.getByRole("table")).toContainText("LIVE_TESTNET");
  await expect(page.getByRole("table")).toContainText("CONFIRMED");
});
