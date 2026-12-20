import { writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { archiveSchema, filename } from "../apps/api/src/archive.js";
import { ensureDirectory } from "../packages/cli/src/evidence.js";
const read = async (path: string) => {
  const result = await fetch(`http://127.0.0.1:3001/api/${path}`, {
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  });
  if (!result.ok) throw Error("Existing API unavailable.");
  return result.json();
};
const root = ".studio";
ensureDirectory(root);
const path = join(root, filename);
if (existsSync(path)) throw Error("History already exists.");
const listing = z.array(z.object({ id: z.uuid() }));
const faults = [],
  checks = [];
for (const { id } of listing
  .max(12)
  .parse(await read("runs"))
  .reverse())
  faults.push(await read(`runs/${id}`));
for (const { id } of listing
  .max(50)
  .parse(await read("reports"))
  .reverse())
  checks.push({ view: await read(`tests/runs/${id}`), report: await read(`reports/${id}`) });
const data = archiveSchema.parse({ version: 1, faults, checks });
writeFileSync(path, JSON.stringify(data), { mode: 0o600, flag: "wx" });
console.log(`Saved ${data.faults.length} fault runs and ${data.checks.length} privacy reports.`);
