import { it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { analyzeLog, batchInput, csvRows, maxFile } from "../../apps/web/src/files.js";
import { parseReport, maxImport } from "../../apps/web/src/importReport.js";
import { testnetSamples, observedTxid } from "../../packages/shared/src/index.js";
const first = "a".repeat(64),
  second = "b".repeat(64);
const file = (name: string) => readFileSync(`docs/examples/${name}.json`, "utf8");
it("filters IDs, rejects bad rows and preserves duplicate positions in CSV and JSON", () => {
  const raw = `order,txid,note\r\n1,${first},"quoted, data"\r\n2,${first.toUpperCase()},more\r\n3,bad,none\n4,${second},ok`;
  const expected = { ids: [first, second], invalid: [3], duplicates: [2] };
  expect(batchInput(raw, "csv")).toEqual(expected);
  expect(batchInput(JSON.stringify([{ txid: first }, first, "bad", second]), "json")).toEqual(expected);
  expect(batchInput([first, first, "bad", second].join("\n"), "text")).toEqual(expected);
  expect(csvRows('title;txid\n"one\nline";test\n"two";other')[2]?.line).toBe(4);
  expect(() => batchInput("bad,header\n1,2", "csv")).toThrow(/txid/);
  expect(() => batchInput("a ".repeat(502), "text")).toThrow();
  expect(() => batchInput("x".repeat(maxFile + 4), "text")).toThrow();
});
it.each(["txt", "log", "json", "ndjson", "csv"])("only outputs masked findings from %s", (format) => {
  const data = {
    orderId: 4,
    memo: "PRIVATE_NOTE",
    api_key: "NEVER_PRINT",
    txid: observedTxid,
    address: testnetSamples.sapling,
  };
  const input =
    format === "csv"
      ? `${Object.keys(data).join(",")}\n${Object.values(data).join(",")}`
      : JSON.stringify(data);
  const findings = analyzeLog(input, format);
  expect(findings.count).toBe(5);
  expect(JSON.stringify(findings)).not.toMatch(/PRIVATE_NOTE|NEVER_PRINT|4470cfe5|ztestsapling/);
  expect(findings.matches.at(-1)?.kind).toContain("linked");
});
it("limits local findings and rejects malformed formats", () => {
  expect(analyzeLog("memo=secret\n".repeat(501), "txt").matches.length).toBe(500);
  expect(() => analyzeLog("ok", "ndjson")).toThrow(/Line 1/);
  expect(() => analyzeLog('a,b\nx,"y', "csv")).toThrow(/Unclosed/);
  expect(() => analyzeLog("a,b\nx", "csv")).toThrow(/Column/);
});
it("loads legacy CLI shapes with explicit local import attribution", async () => {
  expect(await parseReport(file("secure"))).toMatchObject({
    legacy: true,
    original: "FIXTURE",
    source: "IMPORTED",
    kind: "checks",
  });
  expect(await parseReport(file("rpc-outage"))).toMatchObject({
    legacy: true,
    original: "FIXTURE",
    kind: "fault",
  });
});
it("rejects wrong versions, excess bytes, opaque origins, mismatched evidence, and injected counts", async () => {
  const raw = file("rpc-outage");
  for (const change of [
    { schemaVersion: 2 },
    { provenance: "LIVE_MAINNET_READ_ONLY" },
    { reports: [] },
    { state: "RUNNING" },
    { schemaVersion: 1 },
    { unknown: true },
  ]) {
    await expect(parseReport(JSON.stringify({ ...JSON.parse(raw), ...change }))).rejects.toThrow();
  }
  const fake = JSON.parse(raw);
  fake.reports[0].hash = "0".repeat(64);
  await expect(parseReport(JSON.stringify(fake))).rejects.toThrow(/hash/);
  const altered = JSON.parse(file("secure"));
  altered.counts.PASS = 0;
  await expect(parseReport(JSON.stringify(altered))).rejects.toThrow();
  await expect(parseReport(" ".repeat(maxImport + 1))).rejects.toThrow(/8 MiB/);
});
