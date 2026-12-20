import { expect, test, type Page } from "@playwright/test";
import { observedOrchard, observedTxid, testnetSamples } from "../../packages/shared/src/index.js";

async function copy(page: Page, label: string) {
  await page.getByRole("button", { name: label, exact: true }).first().click();
  await expect(page.getByRole("status").first()).toHaveText("Copied");
  return page.evaluate(() => navigator.clipboard.readText());
}

test("source controls, input validation, TXID copying and details", async ({ context, page }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/inspect");
  const field = page.getByLabel("Transaction ID");
  await page.getByRole("button", { name: "Load public TXID" }).click();
  await expect(field).toHaveValue(observedOrchard);
  await page.getByRole("button", { name: "Load coinbase TXID" }).click();
  await expect(field).toHaveValue(observedTxid);
  await field.fill("123");
  await page.getByRole("button", { name: "Inspect transaction" }).click();
  await expect(field).not.toHaveJSProperty("validationMessage", "");
  expect(await field.evaluate((el) => el.matches(":invalid"))).toBe(true);
  await page.getByLabel("Data source").selectOption("FIXTURE");
  await page.getByLabel("Transaction ID").selectOption("b".repeat(64));
  await page.getByRole("button", { name: "Inspect transaction" }).click();
  expect(await copy(page, "Copy TXID")).toBe("b".repeat(64));
  await page.getByText("Technical details").click();
  await expect(page.getByText(/JoinSplits/)).toBeVisible();
  await page.getByText(/Transparent inputs/).click();
  expect(await copy(page, "Copy input TXID")).toMatch(/^[a-f0-9]{64}$/i);
  await page.getByLabel("Data source").selectOption("LIVE");
  await expect(page.getByText("Technical details")).toHaveCount(0);
});

test("advanced payment fields, example, remove, clear and invalid input", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/lab");
  expect(await copy(page, "Copy example")).toBe(testnetSamples.sapling);
  await page.getByRole("button", { name: "Use example" }).click();
  await page.getByText("Label, message, binary memo and asset").click();
  await page.getByLabel("Label", { exact: true }).fill("demo invoice");
  await page.getByLabel("Message", { exact: true }).fill("test only");
  await page.getByRole("button", { name: "+ Add payment" }).click();
  await page.getByRole("button", { name: "Remove payment 2" }).click();
  await expect(page.getByLabel("Recipient address")).toHaveCount(1);
  await page.getByRole("button", { name: "Generate URI" }).click();
  await expect(page.getByText("Message · test only")).toBeVisible();
  expect(await copy(page, "Copy address")).toBe(testnetSamples.sapling);
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(page.getByLabel("Recipient address")).toHaveValue("");
  await expect(page.getByText("Valid Testnet request")).toHaveCount(0);
  await page.getByLabel("Recipient address").fill("invalid-address");
  await page.getByRole("button", { name: "Generate URI" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await page.getByLabel("Validate and decode").check();
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(page.getByLabel("Generate", { exact: true })).toBeChecked();
  await expect(page.getByLabel("Recipient address")).toHaveValue("");
});

test("scenario field and step controls, JSON copying and local replacement", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/faults");
  await page.getByLabel("Fault at step 3").selectOption("latency");
  await page.getByLabel("Delay (ms)").fill("125");
  await page.getByRole("combobox", { name: "Service", exact: true }).selectOption("indexer");
  await expect(page.locator(".plan")).toContainText("latency / indexer");
  await page.getByText("Scenario Builder", { exact: true }).click();
  await page.getByLabel("Scenario ID").fill("test-controls");
  await page.getByLabel("Title", { exact: true }).fill("Local test");
  await page.getByLabel("Description").fill("Check delay settings.");
  await page.getByLabel("Minimum confirmations").fill("4");
  await page.getByText(/Edit steps/).click();
  await page.getByRole("button", { name: "Add step" }).click();
  await page.getByRole("combobox", { name: "Step 9", exact: true }).selectOption("restart");
  await page.getByRole("button", { name: "Remove step 9" }).click();
  await page.getByText("Scenario JSON").click();
  const draft = JSON.parse(await copy(page, "Copy scenario"));
  expect(draft.steps).toHaveLength(8);
  expect(draft.steps[2].fault).toEqual({ type: "latency", target: "indexer", delayMs: 125 });
  await page.getByRole("button", { name: "Save locally" }).click();
  await page.getByLabel("Seed").fill("11");
  await page.getByRole("button", { name: "Replace local copy" }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () => JSON.parse(localStorage.getItem("zecfault:scenario:test-controls") ?? "{}").seed,
      ),
    )
    .toBe(11);
});

test("suite selection, evidence, history retention and documentation", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/tests");
  await page.getByRole("button", { name: "Clear selection" }).click();
  await expect(page.getByRole("button", { name: "Run checks (0)" })).toBeDisabled();
  await page.getByRole("button", { name: "Select all" }).click();
  await page.getByRole("button", { name: "Run checks (8)" }).click();
  await page.getByRole("link", { name: /Open report/ }).click();
  await page.locator(".findings summary").first().click();
  expect(await copy(page, "Copy evidence")).toContain("true");
  await page.getByRole("link", { name: "← All reports" }).click();
  await page.getByRole("button", { name: "History retention" }).focus();
  await expect(page.locator(".tip .tooltip")).toBeVisible();
  await page.getByRole("link", { name: "Documentation", exact: true }).click();
  await page.getByRole("link", { name: "Data sources" }).click();
  await expect(page).toHaveURL(/#sources$/);
  expect(await copy(page, "Copy")).toContain("npm run cli -- doctor");
});

test("missing and malformed run IDs can be retried or exited", async ({ page }) => {
  await page.goto("/faults/invalid");
  await expect(page.getByRole("alert")).toContainText("Invalid run ID");
  await page.goto("/faults/00000000-0000-4000-8000-000000000000");
  await expect(page.getByRole("alert")).toBeVisible();
  const response = page.waitForResponse((r) => r.url().includes("/api/runs/"));
  await page.getByRole("button", { name: "Retry status" }).click();
  expect((await response).status()).toBe(404);
  await page.getByRole("link", { name: "← Fault Lab" }).click();
  await expect(page.getByRole("button", { name: "Compare checkouts" })).toBeEnabled();
});
