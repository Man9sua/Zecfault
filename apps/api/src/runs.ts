import type { Archive } from "./archive.js";
import type { Integrations } from "./integrations.js";
import { StudioError, type RunTarget, targetSchema } from "../../../packages/shared/src/index.js";
import {
  selection,
  runSuite,
  type Report,
  type TestResult,
} from "../../../packages/test-runner/src/index.js";
import { checkout } from "../../demo-checkout/src/index.js";

export interface RunView {
  id: string;
  target: RunTarget;
  total: number;
  results: TestResult[];
  state: "RUNNING" | "COMPLETE" | "CANCELLED" | "ERROR";
}
type Run = { view: RunView; controller: AbortController; report?: Report; done?: Promise<void> };
export class Runs {
  private items = new Map<string, Run>();
  constructor(
    private intervalMs = 120,
    private connections?: Integrations,
    private archive?: Archive,
  ) {
    for (const entry of archive?.data.checks ?? [])
      this.items.set(entry.view.id, { ...entry, controller: new AbortController() });
  }
  get(id: string) {
    const run = this.items.get(id);
    if (!run) throw new StudioError("RUN_UNKNOWN", "Run missing or evicted from memory.", 404);
    return run;
  }
  report(id: string) {
    const { report } = this.get(id);
    if (!report) throw new StudioError("NOT_READY", "Report is not available.", 409);
    return report;
  }
  list() {
    return Array.from(this.items.entries())
      .flatMap(([id, { report }]) =>
        report
          ? [
              {
                id,
                application: report.application,
                timestamp: report.timestamp,
                counts: report.counts,
                source: report.source,
                cancelled: report.cancelled,
              },
            ]
          : [],
      )
      .reverse();
  }
  start(target: RunTarget, ids?: string[]) {
    const id = crypto.randomUUID(),
      controller = new AbortController();
    const external = target.startsWith("app:")
      ? this.connections?.privacySuite(target, id, controller.signal)
      : undefined;
    if (!external) targetSchema.parse(target);
    const total = selection(ids, !!external).length;
    if ([...this.items.values()].filter((r) => r.view.state === "RUNNING").length >= 4)
      throw new StudioError("BUSY", "Four suites are already running.", 429);
    if (this.items.size >= 50) {
      const first = [...this.items].find(([, r]) => r.view.state !== "RUNNING");
      if (first) this.items.delete(first[0]);
    }
    const view: RunView = { id, target, total, results: [], state: "RUNNING" };
    const run: Run = { view, controller };
    this.items.set(id, run);
    run.done = runSuite(external?.factory ?? checkout(targetSchema.parse(target)), {
      external: external?.options,
      ids,
      application: external ? "custom" : targetSchema.parse(target),
      intervalMs: this.intervalMs,
      signal: controller.signal,
      progress: (item) => {
        view.results.push(item);
      },
    })
      .then((report) => {
        run.report = report;
        view.state = report.cancelled ? "CANCELLED" : "COMPLETE";
        this.archive?.save({ view, report });
      })
      .catch(() => {
        view.state = "ERROR";
      });
    return view;
  }
  cancel(id: string) {
    const run = this.get(id);
    if (run.view.state === "RUNNING") run.controller.abort();
    return run.view;
  }
  async close() {
    for (const run of this.items.values()) run.controller.abort();
    await Promise.allSettled([...this.items.values()].map((run) => run.done));
  }
}
