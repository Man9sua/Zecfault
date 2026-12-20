import { parseScenario, startRun } from "../../../packages/scenario-engine/src/index.js";
import type { FaultRun } from "../../../packages/scenario-engine/src/model.js";
import { StudioError, type RunTarget } from "../../../packages/shared/src/index.js";
import type { Integrations } from "./integrations.js";
import type { Archive } from "./archive.js";

type Job = { controller: AbortController; view: FaultRun; done: Promise<FaultRun> };
const maxActive = 2;
const maxRetained = 12;

export function faultJobs(connections?: Integrations, archive?: Archive) {
  const jobs = new Map<string, Job>();
  for (const view of archive?.data.faults ?? [])
    jobs.set(view.id, { controller: new AbortController(), view, done: Promise.resolve(view) });
  function get(id: string) {
    const job = jobs.get(id);
    if (!job) throw new StudioError("RUN_UNKNOWN", "Run missing or evicted from memory.", 404);
    return job;
  }
  function start(input: unknown, targets: RunTarget[]) {
    const config = parseScenario(input);
    const entries = [...jobs.values()];
    if (entries.filter(({ view }) => view.state === "RUNNING").length >= maxActive)
      throw new StudioError("BUSY", "Two scenarios are already running.", 429);
    if (jobs.size >= maxRetained) {
      const oldest = entries.find(({ view }) => view.state !== "RUNNING");
      if (oldest) jobs.delete(oldest.view.id);
    }
    if (!connections && targets.some((target) => target.startsWith("app:")))
      throw new StudioError("LOCAL_ONLY", "Application profiles require the local workspace.");
    const controller = new AbortController();
    const { view, done } = startRun(
      config,
      targets,
      controller.signal,
      targets[0]?.startsWith("app:") ? connections?.resolve(targets[0]).integration : undefined,
    );
    const finished = done.catch(() => {
      view.state = "ERROR";
      return view;
    });
    jobs.set(view.id, { controller, view, done: finished });
    if (archive) void finished.then((value) => archive.save(value));
    return view;
  }

  const list = () =>
    [...jobs.values()].reverse().map(({ view: { id, scenario, targets, state } }) => ({
      id,
      title: scenario.title,
      targets,
      state,
    }));
  async function cancel(id: string) {
    const job = get(id);
    if (job.view.state === "RUNNING") job.controller.abort();
    return job.done;
  }
  async function close() {
    for (const job of jobs.values()) job.controller.abort();
    await Promise.all([...jobs.values()].map((job) => job.done));
  }
  return { get, start, list, cancel, close };
}
