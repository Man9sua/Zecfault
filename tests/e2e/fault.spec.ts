import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import type { Scenario } from "../../packages/scenario-engine/src/model.js";

async function download(page: Page, name: string) {
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const ready = page.waitForEvent("download");
  await page.getByRole("link", { name, exact: true }).click();
  return readFile(await (await ready).path(), "utf8");
}

test("compares RPC outage behavior, downloads evidence and replays the same configuration", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "START" }).click();
  await page.getByRole("link", { name: /Open Fault Lab/ }).click();
  await expect(page.getByRole("combobox", { name: "Scenario", exact: true })).toHaveValue("rpc-outage");
  await page.getByRole("button", { name: "Compare checkouts" }).click();
  await expect(page.getByRole("heading", { name: "Checkout comparison" })).toBeVisible();
  await expect(page.locator('a[href="#timeline"], a[href="#evidence"]')).toHaveCount(0);
  await expect(page.locator("#timeline, #evidence")).toHaveCount(2);
  await expect(page.getByRole("table", { name: "vulnerable evidence" })).toContainText("FAIL");
  await expect(page.getByRole("table", { name: "secure evidence" })).not.toContainText("FAIL");
  const timeline = page.getByRole("table", { name: "secure timeline" });
  for (const event of ["fault-on", "fault-off", "recovery", "FIXTURE"]) {
    await expect(timeline).toContainText(event);
  }
  const original = JSON.parse(await download(page, "Download timeline"));
  expect(original.targets).toEqual(["vulnerable", "secure"]);
  expect(original.scenario).toBe("rpc-outage");
  expect(original.timelines[1].length).toBeGreaterThan(0);
  const report = JSON.parse(await download(page, "Download JSON"));
  expect(report.reports.map((r: { status: string }) => r.status)).toEqual(["FAIL", "PASS"]);
  expect(report.reports[1].hash).toBe(original.hash);
  expect(await download(page, "Download Markdown")).toContain("Checkout comparison");
  expect(await download(page, "Download JUnit XML")).toContain('tests="2" failures="1"');
  await page.getByRole("button", { name: "Replay run" }).click();
  await expect(page).not.toHaveURL(new RegExp(original.id));
  await expect(page.getByRole("heading", { name: "Checkout comparison" })).toBeVisible();
  const replay = JSON.parse(await download(page, "Download timeline"));
  expect(replay.id).not.toBe(original.id);
  expect(replay.hash).toBe(original.hash);
  await page.getByRole("link", { name: "← Fault Lab" }).click();
  await page.locator(`a[href="/faults/${original.id}"]`).click();
  await expect(page.getByRole("heading", { name: "Evidence viewer" })).toBeVisible();
});

test("edits, validates, imports and runs a saved local scenario on a compact desktop", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto("/faults");
  const select = page.getByRole("combobox", { name: "Scenario", exact: true });
  await select.selectOption("duplicate-payment-race");
  await page.getByLabel("Event count").fill("3");
  await page.getByText("Scenario Builder", { exact: true }).click();
  await page.getByLabel("Scenario ID").fill("browser-race");
  await page.getByLabel("Seed").fill("73");
  await page.getByRole("button", { name: "Validate scenario" }).click();
  await expect(page.getByRole("status")).toContainText("Valid scenario");
  const ready = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export scenario" }).click();
  const path = await (await ready).path();
  const scenario: Scenario = JSON.parse(await readFile(path, "utf8"));
  expect(scenario.seed).toBe(73);
  expect(scenario.steps.find((s) => s.fault?.type === "concurrent")?.fault?.count).toBe(3);
  await select.selectOption("rpc-outage");
  const file = page.getByLabel("Import JSON");
  await file.setInputFiles({
    name: "unknown.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ ...scenario, steps: [{ action: "unknown" }] })),
  });
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(select).toHaveValue("rpc-outage");
  await file.setInputFiles(path);
  await expect(page.getByLabel("Scenario ID")).toHaveValue("browser-race");
  await page.getByRole("button", { name: "Save locally" }).click();
  await expect(page.getByRole("status")).toContainText("Saved locally");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1024);
  await page.reload();
  await select.selectOption({ label: "Saved · browser-race" });
  await expect(page.getByLabel("Event count")).toHaveValue("3");
  await page.getByLabel("Checkout").selectOption("vulnerable");
  await page.getByRole("button", { name: "Run scenario" }).click();
  await expect(page.getByRole("table", { name: "vulnerable evidence" })).toContainText("FAIL");
  await page.getByRole("button", { name: "Details", exact: true }).click();
  await expect(page.getByText(/browser-race v1 · Seed 73/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1024);
});

test("cancels an active fault and retrieves the final timeline", async ({ page }) => {
  await page.goto("/faults");
  await page.getByText("Scenario Builder", { exact: true }).click();
  await page.getByLabel("Timeout (ms)").fill("10000");
  await page.getByText(/Edit steps/).click();
  await page.getByRole("button", { name: "Insert before" }).nth(1).click();
  await page.getByLabel("Wait (ms)").first().fill("2000");
  await page.getByRole("button", { name: "Run scenario" }).click();
  await expect(page.getByRole("table", { name: "secure timeline" })).toContainText("fault-on");
  await page.getByRole("button", { name: "Cancel run" }).click();
  await expect(page.getByText("CANCELLED", { exact: true }).first()).toBeVisible();
  const timeline = JSON.parse(await download(page, "Download timeline"));
  expect(timeline.state).toBe("CANCELLED");
  expect(timeline.timelines[0]).toEqual(
    expect.arrayContaining([expect.objectContaining({ kind: "cleanup" })]),
  );
});
