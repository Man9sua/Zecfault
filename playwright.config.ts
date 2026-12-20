import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";
const chrome = existsSync("C:/Program Files/Google/Chrome/Application/chrome.exe");
export default defineConfig({
  testDir: "tests/e2e",
  workers: 1,
  timeout: 45000,
  expect: { timeout: 10000 },
  use: {
    baseURL: "http://127.0.0.1:5174",
    channel: chrome ? "chrome" : undefined,
    viewport: { width: 1350, height: 850 },
  },
  reporter: "list",
  outputDir: "output/playwright/results",
});
