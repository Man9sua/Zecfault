import { existsSync, lstatSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { ensureDirectory } from "../../../packages/cli/src/evidence.js";
import { faultRun, run, report } from "./responses.js";
import type { FaultRun } from "../../../packages/scenario-engine/src/model.js";
import type { Report } from "../../../packages/test-runner/src/index.js";
import type { RunView } from "./runs.js";

type Suite = { view: RunView; report: Report };
export const archiveSchema = z
  .strictObject({
    version: z.literal(1),
    faults: z.array(faultRun).max(12),
    checks: z.array(z.object({ view: run, report })).max(50),
  })
  .refine(
    (s) =>
      s.faults.every((v) => v.state !== "RUNNING") && s.checks.every((v) => v.view.state !== "RUNNING"),
  );
const maxSize = 64 * 1024 * 1024;
export const filename = "web-history-v1.json";
export class Archive {
  readonly data: { version: 1; faults: FaultRun[]; checks: Suite[] } = {
    version: 1,
    faults: [],
    checks: [],
  };
  private readonly path: string;
  status: "disk" | "memory" | "error" = "disk";
  constructor(private root?: string) {
    this.path = join(root ?? ".studio", filename);
    if (!root) {
      this.status = "memory";
      return;
    }
    try {
      ensureDirectory(root);
      if (!existsSync(this.path)) return;
      const info = lstatSync(this.path);
      if (!info.isFile() || info.size > maxSize) throw Error();
      this.data = archiveSchema.parse(JSON.parse(readFileSync(this.path, "utf8"))) as typeof this.data;
    } catch {
      this.status = "error";
    }
  }
  save(value: FaultRun | Suite) {
    if (this.status !== "disk" || !this.root) return;
    try {
      ensureDirectory(this.root);
      if ("view" in value) {
        this.data.checks.push(value);
        this.data.checks = this.data.checks.slice(-50);
      } else {
        this.data.faults.push(value);
        this.data.faults = this.data.faults.slice(-12);
      }
      const json = JSON.stringify(this.data);
      if (Buffer.byteLength(json) > maxSize) throw Error();
      const temp = join(this.root, `${randomUUID()}.tmp`);
      writeFileSync(temp, json, { mode: 0o600, flag: "wx" });
      renameSync(temp, this.path);
    } catch {
      this.status = "error";
    }
  }
}
