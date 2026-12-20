import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
for (const [profile, name, credits] of [
  ["store-a", "Example Store A", 1],
  ["store-b", "Example Store B", 5],
] as const) {
  test(`connect, verify, exercise and export from ${profile}`, async ({ page }) => {
    const action = (name: string) => page.getByRole("button", { name, exact: true });
    await page.goto("/integrations");
    await action("Add Application").click();
    await page.getByLabel("Server profile").selectOption(profile);
    await action("Connect application").click();
    const details = page.getByRole("region", { name: "Connection details" });
    await expect(details.getByText("Connected", { exact: true })).toBeVisible();
    await action("Test Connection").click();
    await expect(details).toContainText("Health responded");
    await action("Check Compatibility").click();
    await expect(details).toContainText("13 presets");
    await expect(details.getByText("Compatible", { exact: true })).toBeVisible();
    await expect(details.getByText("UNSUPPORTED", { exact: true })).toBeVisible();
    await page.screenshot({ path: `output/playwright/connection-${profile}.png`, fullPage: true });
    for (const width of [1150, 768, 1350]) {
      await page.setViewportSize({ width, height: 850 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
    await page.getByRole("link", { name: "Fault Lab", exact: true }).click();
    await page.getByLabel("Checkout").selectOption(`app:${profile}`);
    const scenario = page.getByRole("combobox", { name: "Scenario", exact: true });
    await expect(scenario.locator('option[value="checkout-restart"]')).toBeDisabled();
    await scenario.selectOption("duplicate-payment-race");
    await action("Run scenario").click();
    await expect(page.getByRole("heading", { name: "Evidence viewer" })).toBeVisible();
    const evidence = page.getByRole("table", { name: `app:${profile} evidence` });
    await expect(evidence).toContainText(`${credits} credits, ${credits} deliveries`);
    if (credits === 1) await expect(evidence).not.toContainText("FAIL");
    else await expect(evidence).toContainText("FAIL");
    await page.getByText("Redacted exchanges and controlled records").click();
    await expect(page.locator("#evidence")).toContainText("POST /zecfault/payment");
    await action("Export").click();
    const file = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download JSON" }).click();
    const json = await readFile(await (await file).path(), "utf8");
    expect(json).not.toMatch(/SYNTHETIC_(KEY|MEMO|CREDENTIAL)_/);
    expect(JSON.parse(json).reports[0]).toMatchObject({
      application: name,
      status: credits === 1 ? "PASS" : "FAIL",
      cleaned: true,
      final: { credits },
    });
    await action("Replay run").click();
    await expect(page).not.toHaveURL(new RegExp(JSON.parse(json).id));
    await expect(page.getByRole("heading", { name: "Evidence viewer" })).toBeVisible();
    await page.getByRole("link", { name: "Privacy Tests", exact: true }).click();
    await page.getByLabel("Checkout").selectOption(`app:${profile}`);
    await action("Run checks (9)").click();
    await page.getByRole("link", { name: /Open report/ }).click();
    await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
    await expect(page.locator(".findings summary")).toHaveCount(9);
    await expect(
      page.locator(".findings summary").filter({ hasText: credits === 1 ? "PASS" : "FAIL" }),
    ).toHaveCount(9);
    await page.getByRole("link", { name: "Integrations", exact: true }).click();
    await page.getByRole("button", { name: new RegExp(name) }).click();
    await action("Disconnect").click();
    await expect(details).toContainText("Disconnected");
    await action("Delete Connection").click();
    await action("Confirm deletion").click();
    await expect(details).toHaveCount(0);
  });
}
