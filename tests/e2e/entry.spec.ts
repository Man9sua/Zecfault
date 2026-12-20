import { expect, test } from "@playwright/test";

test("entry draws the title and ASCII before START, then moves a single bar into place", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.goto("/");
  const start = page.getByRole("button", { name: "START" });
  const github = page.getByRole("link", { name: "ZecFault on GitHub" });
  const shell = page.locator(".shell");
  const art = page.locator(".punctuation");
  const bar = page.locator(".dock");
  await expect(shell).toHaveAttribute("data-phase", "typing");
  await expect(start).toHaveCount(0);
  await expect(github).toHaveCount(0);
  await expect(page.locator("nav")).toHaveCount(0);
  await expect(art).toHaveAttribute("aria-hidden", "true");
  await expect(page.locator("h1")).toHaveText("ZecFault");
  await expect(art).toContainText(/[@#]/);
  await expect(shell).toHaveAttribute("data-phase", "ready");
  await expect(github).toHaveAttribute("href", "https://github.com/Man9sua/Zecfault");
  await expect(github).toHaveAttribute("target", "_blank");
  await expect(github).toHaveText("");
  await expect(github.locator("img")).toHaveJSProperty("naturalWidth", 24);
  await expect(github).toHaveCSS("animation-name", "start-up");
  await expect(bar).toHaveCSS("animation-name", "start-up");
  const corner = await github.boundingBox();
  expect(corner?.x).toBeLessThan(40);
  expect(corner?.y).toBeLessThan(55);
  await expect(start.locator("svg")).toHaveCount(0);
  expect(await page.locator("h1").evaluate((el) => getComputedStyle(el, "::after").animationName)).toBe(
    "caret",
  );
  const text = await art.textContent();
  expect(text?.split("\n").length).toBeGreaterThan(24);
  await start.hover();
  const overlay = () => start.locator("span").evaluate((el) => getComputedStyle(el, "::after").content);
  await expect.poll(overlay).toMatch(/^".+"$/);
  await expect(start).toHaveCSS("color", "rgb(255, 48, 48)");
  await expect.poll(overlay).toBe('""');
  await expect(start).toHaveAccessibleName("START");
  expect(await art.textContent()).toBe(text);
  const first = await bar.boundingBox();
  const node = await bar.elementHandle();
  await start.click();
  await expect(start).toBeDisabled();
  await expect(shell).toHaveAttribute("data-phase", "moving");
  await expect(page.locator(".repository")).toHaveCount(0);
  await expect(page.locator("nav")).toHaveCount(0);
  const [rising, atTop, widening] = await bar.evaluate((el) => {
    const motion = el.getAnimations()[0];
    if (!motion) throw new Error("Missing button transition");
    const duration = Number(motion.effect?.getTiming().duration);
    const sample = (fraction: number) => {
      motion.currentTime = duration * fraction;
      const { x, y, width, height } = el.getBoundingClientRect();
      return { x, y, width, height };
    };
    return [sample(0.32), sample(0.54), sample(0.75)] as const;
  });
  if (!first) throw new Error("Missing initial button");
  expect(rising.y).toBeGreaterThan(0);
  expect(rising.y).toBeLessThan(first.y);
  for (const rect of [rising, atTop]) {
    expect(rect.width).toBeCloseTo(first.width, 1);
    expect(rect.height).toBeCloseTo(first.height, 1);
    expect(rect.x).toBeCloseTo(first.x, 1);
  }
  expect(atTop.y).toBeCloseTo(0, 1);
  expect(widening.y).toBeCloseTo(0, 1);
  expect(widening.width).toBeGreaterThan(first.width);
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  expect(await node?.evaluate((el) => el === document.querySelector(".dock"))).toBe(true);
  await expect(page.getByRole("navigation")).toHaveCount(1);
  expect((await bar.boundingBox())?.y).toBe(0);
  expect((await bar.boundingBox())?.width).toBe(page.viewportSize()?.width);
  await page.getByRole("link", { name: "Fault Lab", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Fault Lab" })).toBeVisible();
  expect(await node?.evaluate((el) => el.isConnected)).toBe(true);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Fault Lab" })).toBeVisible();
  await page.goto("/");
  await expect(page.locator(".splash")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("reduced motion, keyboard entry, accessible menu and direct links", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto("/");
  await expect(page.locator(".shell")).toHaveAttribute("data-phase", "ready");
  await expect(page.locator(".punctuation")).toContainText(/[@#]/);
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "START" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "ZecFault on GitHub" })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  expect(await page.locator("h1").evaluate((el) => getComputedStyle(el, "::after").animationName)).toBe(
    "none",
  );
  expect(
    await page.locator(".start span").evaluate((el) => getComputedStyle(el, "::after").animationName),
  ).toBe("none");
  await page.keyboard.press("Enter");
  await expect(page.locator(".shell")).toHaveAttribute("data-phase", "inside");
  await expect(page.getByRole("main")).toBeFocused();
  const menu = page.getByRole("button", { name: "Workspace sections" });
  await menu.click();
  await expect(page.getByRole("link", { name: "Comparison" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();
  await menu.click();
  await page.getByRole("link", { name: "Comparison" }).click();
  await expect(page.getByLabel("Data source")).toBeVisible();
  await page.evaluate(() => sessionStorage.clear());
  await page.goto("/lab");
  await expect(page.getByLabel("Recipient address")).toBeVisible();
  await expect(page.locator(".splash")).toHaveCount(0);
});

for (const [width, height] of [
  [390, 844],
  [360, 800],
] as const) {
  test(`only the desktop notice appears at ${width}×${height}, including direct links`, async ({
    page,
  }) => {
    const requests: string[] = [];
    page.on("request", (r) => {
      if (new URL(r.url()).pathname.startsWith("/api/")) requests.push(r.url());
    });
    await page.setViewportSize({ width, height });
    for (const path of [
      "/",
      "/faults",
      "/lab",
      "/tests",
      "/compare",
      "/inspect",
      "/reports",
      "/settings",
      "/guide",
    ]) {
      await page.goto(path);
      await expect(page.locator("body")).toHaveText(
        "Sorry, this application currently only for dekstop",
      );
      if (path === "/" && process.env.ZECFAULT_SCREENSHOTS === "1")
        await page.screenshot({ path: `output/playwright/redesign/${width}-phone.png` });
      await expect(page.locator("nav, button, input, a, pre, form")).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
    expect(requests).toEqual([]);
  });
}

test("rotating a phone keeps the desktop notice visible", async ({ browser, baseURL }) => {
  const page = await browser.newPage({
    baseURL,
    hasTouch: true,
    isMobile: true,
    viewport: { width: 844, height: 390 },
  });
  await page.goto("/faults");
  await expect(page.locator("body")).toHaveText("Sorry, this application currently only for dekstop");
  await page.close();
});
