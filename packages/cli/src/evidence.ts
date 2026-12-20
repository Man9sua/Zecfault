import { accessSync, constants, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { configHash, parseScenario } from "../../scenario-engine/src/index.js";
import type { FaultRun } from "../../scenario-engine/src/model.js";
import { StudioError } from "../../shared/src/index.js";

const directory = join(".studio", "runs");
export function ensureDirectory(path: string) {
  try {
    mkdirSync(path, { mode: 0o700 });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
  }
  const info = lstatSync(path);
  if (!info.isDirectory() || (process.platform !== "win32" && (info.mode & 0o022) !== 0))
    throw new Error();
}
export function checkStorage() {
  try {
    ensureDirectory(".studio");
    ensureDirectory(directory);
    accessSync(directory, constants.W_OK | constants.R_OK);
  } catch {
    throw new StudioError("STORAGE", "Use a private, writable .studio/runs directory.");
  }
}
function runPath(id: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id))
    throw new StudioError("RUN_ID", "Supply a CLI run UUID.");
  checkStorage();
  return join(directory, `${id}.json`);
}
export function saveRun(run: FaultRun) {
  const path = runPath(run.id);
  try {
    writeFileSync(path, JSON.stringify(run), { flag: "wx", mode: 0o600 });
  } catch {
    throw new StudioError("OUTPUT", "Could not save the scenario report. Existing files are protected.");
  }
}
export function loadRun(id: string): FaultRun {
  const path = runPath(id);
  try {
    const info = lstatSync(path);
    if (!info.isFile() || info.size > 16 * 1024 * 1024) throw new Error();
    const run = JSON.parse(readFileSync(path, "utf8")) as FaultRun;
    const hash = configHash(parseScenario(run.scenario));
    if (run.id !== id || !run.reports.every((report) => report.hash === hash)) throw new Error();
    return run;
  } catch {
    throw new StudioError("RUN_UNKNOWN", "Missing or invalid CLI run in .studio/runs.");
  }
}
