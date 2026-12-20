import { spawnSync } from "node:child_process";
import { it, expect } from "vitest";
const cli = (...args: string[]) =>
  spawnSync(process.execPath, ["--import", "tsx", "packages/cli/src/index.ts", ...args], {
    encoding: "utf8",
  });
it("returns CI exit codes, parseable output and safe errors", () => {
  const good = cli("test", "--target", "secure", "--json");
  expect(good.status).toBe(0);
  expect(JSON.parse(good.stdout).counts.PASS).toBe(8);
  const bad = cli("test", "--target", "vulnerable", "--format", "junit");
  expect(bad.status).toBe(1);
  expect(bad.stdout).toContain('failures="8"');
  const invalid = cli("uri", "decode", "zcash:private-value", "--json");
  expect(invalid.status).toBe(2);
  expect(invalid.stderr).not.toContain("private-value");
}, 15000);
