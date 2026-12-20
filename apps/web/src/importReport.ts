import { faultRun, report } from "../../api/src/responses.js";
import type { FaultRun } from "../../../packages/scenario-engine/src/model.js";
import type { Report } from "../../../packages/test-runner/src/index.js";

export const maxImport = 8 * 1024 * 1024;
export type Imported = { source: "IMPORTED"; original: "FIXTURE" | "SYNTHETIC"; legacy: boolean } & (
  | { kind: "fault"; value: FaultRun }
  | { kind: "checks"; value: Report }
);
function requireField(ok: unknown, message = "Inconsistent or unsupported report."): asserts ok {
  if (!ok) throw Error(message);
}
const date = (s: string) => Number.isFinite(Date.parse(s));
const normalized = (value: unknown) => JSON.stringify(value);
async function configHash(value: unknown) {
  const bytes = new TextEncoder().encode(normalized(value));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
export async function parseReport(raw: string): Promise<Imported> {
  requireField(new TextEncoder().encode(raw).length <= maxImport, "Use a JSON report up to 8 MiB.");
  let value: Record<string, unknown>;
  try {
    value = JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch {
    throw Error("Invalid JSON report.");
  }
  requireField(value && typeof value === "object" && !Array.isArray(value));
  const legacy = value.schemaVersion === undefined;
  requireField(legacy || value.schemaVersion === 1, "Unsupported schemaVersion. Choose version 1.");
  requireField(
    !/SYNTHETIC_(MEMO|KEY|CREDENTIAL|USER)_/i.test(normalized(value)),
    "Raw test markers are not accepted.",
  );
  if (value.scenario) {
    const parsed = faultRun.strict().safeParse(value);
    requireField(parsed.success, "Invalid run, scenario, timeline or provenance.");
    const run = parsed.data;
    const origin = run.targets[0]?.startsWith("app:") ? "SYNTHETIC" : "FIXTURE";
    requireField(
      run.provenance === origin || (legacy && run.provenance === undefined && origin === "FIXTURE"),
      "Unsupported report provenance.",
    );
    requireField(
      run.state !== "RUNNING" &&
        run.targets.length >= 1 &&
        run.targets.length <= 2 &&
        new Set(run.targets).size === run.targets.length,
    );
    requireField(
      run.targets.length === run.timelines.length && run.targets.length === run.reports.length,
    );
    requireField(
      run.total === run.scenario.steps.length * run.targets.length &&
        run.completed >= 0 &&
        run.completed <= run.total,
    );
    const hash = await configHash(run.scenario);
    for (const [i, item] of run.reports.entries()) {
      requireField(
        item.target === run.targets[i] && item.target.startsWith("app:") === (origin === "SYNTHETIC"),
      );
      requireField(
        ((legacy && !item.provenance) || item.provenance === origin) &&
          item.level === "FIXTURE_SIMULATION" &&
          date(item.started) &&
          date(item.ended),
      );
      requireField(
        item.hash === hash && normalized(run.scenario) === normalized(item.scenario),
        "Configuration hash mismatch.",
      );
      requireField(
        item.timeline.length <= 6000 &&
          item.assertions.length <= 3000 &&
          normalized(item.timeline) === normalized(run.timelines[i]),
      );
      const sources =
        origin === "FIXTURE"
          ? ["MOCK", "FIXTURE", "UNAVAILABLE"]
          : ["MOCK", "FIXTURE", "SYNTHETIC", "UNAVAILABLE"];
      requireField(
        item.timeline.every(
          (e, index) =>
            e.seq === index + 1 &&
            e.step >= 0 &&
            e.step <= run.scenario.steps.length &&
            date(e.at) &&
            e.elapsedMs >= 0 &&
            sources.includes(e.source) &&
            (!e.observation || sources.includes(e.observation.source)),
        ),
      );
      requireField(
        item.assertions.every(
          (a) =>
            item.timeline[a.eventSeq - 1]?.kind === "assert" &&
            a.step === item.timeline[a.eventSeq - 1]?.step,
        ),
      );
      if (item.status === "PASS")
        requireField(
          item.cleaned && item.final && item.assertions.length && item.assertions.every((a) => a.pass),
        );
      if (item.status === "FAIL") requireField(item.assertions.some((a) => !a.pass));
    }
    return { kind: "fault", value: run as FaultRun, source: "IMPORTED", original: origin, legacy };
  }
  const parsed = report.strict().safeParse(value);
  requireField(parsed.success, "Invalid test results or provenance.");
  const suite = parsed.data;
  requireField(suite.version === "1.0.0" && suite.network === "testnet" && date(suite.timestamp));
  requireField(suite.source === "FIXTURE" || suite.source === "SYNTHETIC");
  requireField(
    suite.source === suite.provenance ||
      (legacy && suite.provenance === undefined && suite.source === "FIXTURE"),
  );
  requireField(
    suite.results.length >= 1 &&
      suite.results.length <= 9 &&
      new Set(suite.results.map((r) => r.id)).size === suite.results.length,
  );
  requireField(
    suite.results.every(
      (r) =>
        /^(PRIV-00[1-6]|PAY-00[1-3])$/.test(r.id) &&
        (r.source === suite.source ||
          (r.source === "UNAVAILABLE" && !["FAIL", "PASS"].includes(r.status))) &&
        r.durationMs >= 0 &&
        r.evidence.length <= 256 &&
        suite.counts[r.status] !== undefined,
    ),
  );
  for (const [key, total] of Object.entries(suite.counts))
    requireField(total === suite.results.filter((r) => r.status === key).length);
  return { kind: "checks", value: suite as Report, source: "IMPORTED", original: suite.source, legacy };
}
