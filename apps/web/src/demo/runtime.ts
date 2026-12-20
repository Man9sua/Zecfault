import { z } from "zod";
import { faultJobs } from "../../../api/src/jobs.js";
import { Runs } from "../../../api/src/runs.js";
import { checkout } from "../../../demo-checkout/src/index.js";
import { faultTypes } from "../../../../packages/fault-engine/src/index.js";
import {
  decodeSchema,
  decodeUri,
  generateSchema,
  generateUri,
} from "../../../../packages/payment-uri/src/index.js";
import {
  catalog,
  configHash,
  formatRun,
  parseScenario,
} from "../../../../packages/scenario-engine/src/index.js";
import { formatSchema, publicError, targetSchema } from "../../../../packages/shared/src/index.js";
import { catalog as checks } from "../../../../packages/test-runner/src/index.js";
import { walkthrough } from "../../../../packages/test-runner/src/scenarios.js";
import { exportReport, formats } from "../../../../packages/test-runner/src/reports.js";
import { demoIds } from "../../../../packages/transaction-inspector/src/index.js";

const faults = faultJobs();
const suites = new Runs();
const selection = z.object({ target: targetSchema, ids: z.array(z.string()).optional() });
const scenarioRequest = z.object({ scenario: z.unknown(), target: targetSchema.optional() });

export async function request(path: string, input: unknown) {
  try {
    switch (path) {
      case "health":
        return { ok: true };
      case "history/status":
        return { storage: "memory" };
      case "integrations":
        return { items: [], profiles: [] };
      case "faults/catalog":
        return faultTypes;
      case "fixtures":
        return { source: "FIXTURE", ids: demoIds };
      case "scenarios":
        return catalog;
      case "tests/catalog":
        return checks;
      case "runs":
        return faults.list();
      case "reports":
        return suites.list();
      case "demo/preview":
        return { source: "FIXTURE", steps: await walkthrough(checkout(selection.parse(input).target)) };
      case "scenarios/validate": {
        const scenario = parseScenario(input);
        return { scenario, hash: configHash(scenario) };
      }
      case "scenarios/run":
      case "scenarios/compare": {
        const { scenario, target } = scenarioRequest.parse(input);
        return faults.start(
          scenario,
          path.endsWith("/run") ? [targetSchema.parse(target)] : ["vulnerable", "secure"],
        );
      }
      case "tests/run": {
        const { target, ids } = selection.parse(input);
        return suites.start(target, ids);
      }
      case "payment-uri/generate":
        return generateUri(generateSchema.parse(input).payments, "testnet");
      case "payment-uri/validate":
      case "payment-uri/decode":
        return decodeUri(decodeSchema.parse(input).uri, "testnet");
    }
    const match = /^(runs|tests\/runs|reports)\/([0-9a-f-]{36})(\/cancel)?$/.exec(path);
    if (match?.[2]) {
      const [, kind, id, cancel] = match;
      if (kind === "runs") return cancel ? await faults.cancel(id) : faults.get(id).view;
      if (kind === "tests/runs") return cancel ? suites.cancel(id) : suites.get(id).view;
      return suites.report(id);
    }
  } catch (error) {
    const detail = publicError(error);
    if (detail.code === "RUN_UNKNOWN")
      throw Error("Report unavailable in this tab. Open an exported JSON or run the test again.");
    throw Error(detail.message);
  }
  throw Error("This feature requires the local workspace.");
}

export function save(kind: "runs" | "reports", id: string, type: string) {
  const format = formatSchema.parse(type === "timeline" ? "json" : type);
  const run = kind === "runs" ? faults.get(id).view : undefined;
  const data = run
    ? type === "timeline"
      ? JSON.stringify({
          id,
          scenario: run.scenario.id,
          hash: configHash(run.scenario),
          state: run.state,
          targets: run.targets,
          timelines: run.timelines,
        })
      : formatRun(run, format)
    : exportReport(suites.report(id), format);
  const file = formats[format];
  const url = URL.createObjectURL(new Blob([data], { type: file.mime }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `zecfault-${id}${type === "timeline" ? "-timeline" : ""}.${file.extension}`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
