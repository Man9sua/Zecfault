import { test, expect, type Page } from "@playwright/test";

const viewports = [
  [1920, 1080],
  [1440, 900],
  [1366, 768],
  [1024, 768],
  [768, 1024],
] as const;

async function review(page: Page, name: string) {
  for (const [width, height] of viewports) {
    await page.setViewportSize({ width, height });
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    const sizes = await page.evaluate(() => {
      const fits = (element: Element) => {
        const rect = element.getBoundingClientRect();
        return rect.left >= -1 && rect.right <= innerWidth + 1;
      };
      return {
        width: document.documentElement.scrollWidth,
        clipped: [...document.querySelectorAll("nav a,form,section,h1,pre.punctuation,.dock")]
          .filter((el) => !el.closest(".scroll") && !fits(el))
          .map((el) => `${el.tagName}.${el.className}`),
      };
    });
    expect.soft(sizes.width, `${name} page width`).toBeLessThanOrEqual(width);
    expect.soft(sizes.clipped, `${name} at ${width}`).toEqual([]);
    if (process.env.ZECFAULT_SCREENSHOTS === "1") {
      await page.screenshot({
        path: `output/playwright/redesign/${width}-${name}.png`,
        animations: "disabled",
      });
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

test("desktop layouts, result panels and keyboard-accessible navigation", async ({ page }) => {
  test.setTimeout(130000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (line) => {
    if (line.type() === "error") errors.push(line.text());
  });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const go = async (name: string) => {
    const link = page
      .getByRole("navigation", { name: "Workspace" })
      .getByRole("link", { name, exact: true });
    await link.click();
    await expect(link).toHaveAttribute("aria-current", "page");
  };
  await page.goto("/");
  await expect(button("START")).toBeVisible();
  await review(page, "start");
  await button("START").hover();
  if (process.env.ZECFAULT_SCREENSHOTS === "1")
    await page.screenshot({ path: "output/playwright/redesign/1440-hover.png" });
  await button("START").click();
  await expect(page.getByText("ONLINE", { exact: true })).toBeVisible();
  await review(page, "overview");
  await go("Fault Lab");
  await expect(page.getByRole("combobox", { name: "Scenario", exact: true })).toHaveValue("rpc-outage");
  await review(page, "fault-lab");
  await button("Compare checkouts").click();
  await expect(button("Replay run")).toBeVisible();
  await expect(page.getByRole("table", { name: "secure evidence" })).toContainText("PASS");
  await review(page, "comparison-result");
  await button("Details").click();
  await expect(page.getByRole("dialog")).toContainText("Seed");
  await button("Close").click();
  await button("Failures only").click();
  await expect(page.getByRole("table", { name: "vulnerable timeline" })).toContainText("error");
  await button("All events").click();
  await expect(page.getByRole("table", { name: "secure timeline" })).toContainText("observation");
  await page.locator("#timeline").evaluate((el) => el.scrollIntoView());
  await review(page, "timeline");
  await button("Key events").click();
  await button("Edit scenario").click();
  await expect(page.getByRole("combobox", { name: "Scenario", exact: true })).toHaveValue("");
  await page.getByText("Scenario Builder", { exact: true }).click();
  await expect(page.getByLabel("Scenario ID")).toHaveValue("rpc-outage");
  await page.getByText(/Edit steps/).click();
  await review(page, "builder");
  await go("Privacy Tests");
  await expect(button("Run checks (8)")).toBeEnabled();
  await button("Run checks (8)").click();
  await expect(page.getByText("COMPLETE", { exact: true })).toBeVisible();
  await review(page, "checks");
  await page.getByRole("link", { name: /Open report/ }).click();
  await page.locator(".findings summary").first().click();
  await review(page, "report");
  await go("Reports");
  await expect(button("Refresh reports")).toBeEnabled();
  await review(page, "reports");
  await button("Fault runs").click();
  await expect(page.locator(".history-row").first()).toContainText("RPC outage");
  await button("Refresh fault runs").click();
  await button("Privacy tests").click();
  await button("Refresh reports").click();
  await go("Transaction Inspector");
  await page.getByLabel("Data source").selectOption("FIXTURE");
  await button("Inspect transaction").click();
  await expect(page.getByText("Shielded-only", { exact: true })).toBeVisible();
  await review(page, "inspector");
  await go("Comparison");
  await page.getByLabel("Data source").selectOption("FIXTURE");
  await button("Compare transactions").click();
  await expect(page.getByRole("switch")).toBeVisible();
  await review(page, "transactions");
  await go("Payment Lab");
  await button("Use example").click();
  await button("Generate URI").click();
  await expect(page.getByRole("img", { name: "Payment request QR code" })).toBeVisible();
  await review(page, "payment");
  await go("Documentation");
  await review(page, "guide");
  await go("Settings");
  await review(page, "settings");
  expect(errors).toEqual([]);
});
