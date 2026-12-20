import { test, expect, type Locator, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { testnetSamples, observedTxid } from "../../packages/shared/src/index.js";
test("overview, both invoice walkthroughs, developer docs and settings", async ({ page, request }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "START" }).click();
  await expect(page.getByLabel("Connection status").getByText("ONLINE", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Run walkthrough" }).click();
  await expect(page.locator("tbody tr").last()).toContainText("100000");
  await page.getByRole("combobox", { name: "Checkout", exact: true }).selectOption("vulnerable");
  await page.getByRole("button", { name: "Run walkthrough" }).click();
  await expect(page.locator("tbody tr").last()).toContainText("300000");
  await page.getByRole("link", { name: "Documentation", exact: true }).click();
  await expect(page.getByText("Open interactive API documentation", { exact: false })).toBeVisible();
  expect((await request.get("/docs/json")).ok()).toBe(true);
  const docsTab = page.context().waitForEvent("page");
  await page.getByRole("link", { name: /Open interactive API/ }).click();
  const docs = await docsTab;
  await expect(docs.getByText("/api/tests/run", { exact: true }).first()).toBeVisible();
  await docs.close();
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByRole("checkbox").check();
  await page.getByRole("link", { name: "Transaction Inspector" }).click();
  await expect(page.getByLabel("Data source")).toHaveValue("FIXTURE");
});
test("inspects and compares explicit demo transactions", async ({ page }) => {
  await page.goto("/inspect");
  await page.getByLabel("Data source").selectOption("FIXTURE");
  await page.getByRole("button", { name: "Inspect transaction" }).click();
  await expect(page.getByRole("heading", { name: "Shielded-only" })).toBeVisible();
  await page.getByText("Shielded bundles visible").click();
  await expect(page.getByText(/Never count actions/)).toBeVisible();
  await page.getByRole("link", { name: "Comparison" }).click();
  await expect(page.getByRole("heading", { name: "Transaction comparison" })).toBeVisible();
  await page.getByLabel("Data source").selectOption("FIXTURE");
  await page.getByRole("button", { name: "Compare transactions" }).click();
  await expect(page.getByRole("heading", { name: "Transparent-only" })).toBeVisible();
  await expect(page.getByText(/classification,/)).toBeVisible();
  await page.getByRole("switch", { name: "Differences only" }).check();
  await expect(page.locator(".differences tr[data-changed=false]")).toHaveCount(0);
  await expect(page.locator(".differences tr[data-changed=true]").first()).toBeVisible();
});
test("creates, copies, downloads and validates a multi-payment ZIP-321 URI", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/lab");
  await page.getByRole("button", { name: "Use example" }).click();
  await expect(page.getByLabel("Recipient address")).toHaveValue(testnetSamples.sapling);
  await page.getByLabel("Amount (ZEC)").fill("0.00000001");
  await page.getByLabel("Memo", { exact: true }).fill("demo 🔒");
  await page.getByRole("button", { name: "+ Add payment" }).click();
  await page.getByLabel("Recipient address").last().fill(testnetSamples.transparent);
  await page.getByRole("button", { name: "Generate URI" }).click();
  await expect(page.getByAltText("Payment request QR code")).toBeVisible();
  await page.getByRole("button", { name: "Copy URI" }).click();
  const uri = await page.evaluate(() => navigator.clipboard.readText());
  expect(uri).toContain("address.1=");
  const download = page.waitForEvent("download");
  await page.getByText("Export JSON").click();
  expect(JSON.parse(await readFile(await (await download).path(), "utf8")).uri).toBe(uri);
  await page.getByLabel("Validate and decode").check();
  await page.getByLabel("Payment URI").fill("zcash:invalid");
  await page.getByRole("button", { name: "Validate URI" }).click();
  await expect(page.getByRole("alert")).toContainText("Invalid");
  await page.getByLabel("Payment URI").fill(uri);
  await page.getByRole("button", { name: "Validate URI" }).click();
  await expect(page.getByText("Valid Testnet request")).toBeVisible();
  await expect(page.getByText(/Memo · demo/)).toBeVisible();
});
for (const target of ["secure", "vulnerable"] as const) {
  test(`runs ${target} suite and exports reports`, async ({ page }) => {
    await page.goto("/tests");
    await page.getByRole("combobox", { name: "Checkout", exact: true }).selectOption(target);
    await page.getByRole("button", { name: "Run checks (8)" }).click();
    await expect(page.getByText("COMPLETE", { exact: true })).toBeVisible();
    await expect(
      page.locator("summary").filter({ hasText: target === "secure" ? "PASS" : "FAIL" }),
    ).toHaveCount(8);
    await page.getByRole("link", { name: /Open report/ }).click();
    for (const name of ["JSON", "Markdown", "JUnit XML"]) {
      await page.getByRole("button", { name: "Export", exact: true }).click();
      const d = page.waitForEvent("download");
      await page.getByText(`Download ${name}`).click();
      const contents = await readFile(await (await d).path(), "utf8");
      expect(contents).toContain("FIXTURE");
      expect(contents).not.toContain("SYNTHETIC_");
      if (name === "JSON")
        expect(JSON.parse(contents).counts[target === "secure" ? "PASS" : "FAIL"]).toBe(8);
    }
    await page.getByText("← All reports").click();
    await expect(
      page.getByRole("link", { name: new RegExp(`${target} demo`, "i") }).first(),
    ).toBeVisible();
  });
}
test("cancels an active suite and runs a single check", async ({ page }) => {
  await page.goto("/tests");
  await page.getByRole("button", { name: "Run checks (8)" }).click();
  await page.getByRole("button", { name: "Cancel run" }).click();
  await expect(page.getByText("CANCELLED", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Clear selection" }).click();
  await page.getByLabel(/PAY-002/).check();
  await page.getByRole("button", { name: "Run checks (1)" }).click();
  await expect(page.getByText("COMPLETE", { exact: true })).toBeVisible();
  await expect(page.locator("summary")).toHaveCount(1);
});
async function liveLookup(page: Page, name: string) {
  test.setTimeout(160000);
  const request = async () => {
    const response = page.waitForResponse((r) => r.url().includes("/api/transactions/"), {
      timeout: 35000,
    });
    await page.getByRole("button", { name, exact: true }).click();
    return (await response).json();
  };
  const initial = await request();
  if (initial.error?.code === "RATE_LIMIT") {
    await expect(page.getByRole("alert").first()).toContainText("Node rate limit reached");
    await new Promise((resolve) => setTimeout(resolve, 61000));
    console.log("Provider rate limit. Retrying the same Testnet lookup once.");
    expect((await request()).error).toBeUndefined();
  } else expect(initial.error).toBeUndefined();
}
test("@live retrieves public Testnet transaction with raw bytes", async ({ page }) => {
  await page.goto("/inspect");
  await page.getByLabel("Transaction ID").fill(process.env.ZCASH_TEST_TXID ?? observedTxid);
  await liveLookup(page, "Inspect transaction");
  await expect(page.getByText("Raw transaction")).toBeVisible({ timeout: 33000 });
  await expect(page.getByText("CONFIRMED", { exact: true })).toBeVisible();
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByText("Raw transaction").click();
  await page.getByRole("button", { name: "Copy hex" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^[a-f0-9]{100,}$/i);
});
test("@live compares two public Testnet transfers", async ({ page }) => {
  await page.goto("/compare");
  await page.getByRole("button", { name: "Load two public TXIDs" }).click();
  await liveLookup(page, "Compare transactions");
  await expect(page.getByText("Raw transaction")).toHaveCount(2, { timeout: 33000 });
  await expect(page.getByText(/version,.*orchard.*ironwood/)).toBeVisible();
});

async function checkHeight(page: Page, trigger: Locator) {
  async function read() {
    const pending = page.waitForResponse((r) => r.url().endsWith("/api/network/status"), {
      timeout: 35000,
    });
    await trigger.click();
    return (await pending).json();
  }
  let result = await read();
  if (result.error?.code === "RATE_LIMIT") {
    await expect(page.getByRole("alert").first()).toContainText("Node rate limit reached");
    await new Promise((resolve) => setTimeout(resolve, 60000));
    result = await read();
  }
  expect(result).toMatchObject({ source: "LIVE", network: "testnet", height: expect.any(Number) });
}

test("@live checks Testnet from Settings and refreshes the shared network indicator", async ({
  page,
}) => {
  test.setTimeout(270000);
  await page.goto("/settings");
  await checkHeight(page, page.getByRole("button", { name: "Check connection" }));
  await expect(page.getByText("LIVE_TESTNET", { exact: true })).toBeVisible({ timeout: 33000 });
  await page.getByRole("button", { name: /Testnet at block/ }).click();
  const network = page.getByRole("navigation", { name: "Workspace" });
  await checkHeight(page, network.getByRole("button", { name: "Refresh height" }));
  await expect(network.getByText("LIVE_TESTNET")).toBeVisible({ timeout: 33000 });
  await page.keyboard.press("Escape");
  await expect(network.getByRole("button", { name: /Testnet at block/ })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
});
