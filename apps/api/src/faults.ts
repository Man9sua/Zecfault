import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { faultTypes } from "../../../packages/fault-engine/src/index.js";
import {
  catalog,
  configHash,
  formatRun,
  parseScenario,
  scenarioSchema,
} from "../../../packages/scenario-engine/src/index.js";
import { faultJobs } from "./jobs.js";
import { StudioError, formatSchema, runTargetSchema } from "../../../packages/shared/src/index.js";
import { formats } from "../../../packages/test-runner/src/reports.js";

const params = z.strictObject({ id: z.uuid() });
const scenario = z.union([z.string().min(1).max(80), scenarioSchema]);

import type { Integrations } from "./integrations.js";
import type { Archive } from "./archive.js";
export const faultRoutes: FastifyPluginAsyncZod<{
  connections: Integrations;
  archive: Archive;
}> = async (app, { connections, archive }) => {
  const { get, start, list, cancel, close } = faultJobs(connections, archive);
  app.addHook("onRequest", async (req) => {
    if (
      process.env.STUDIO_CONTAINER !== "1" &&
      !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.ip)
    )
      throw new StudioError("LOCAL_ONLY", "Local access only.", 403);
  });
  app.addHook("onClose", close);

  app.get(
    "/api/faults/catalog",
    { schema: { summary: "Available local fault types" } },
    async () => faultTypes,
  );
  app.get("/api/scenarios", { schema: { summary: "Built-in payment scenarios" } }, async () => catalog);
  app.post(
    "/api/scenarios/validate",
    { schema: { summary: "Validate and hash a scenario without running it", body: scenarioSchema } },
    async (req) => {
      const scenario = parseScenario(req.body);
      return { scenario, hash: configHash(scenario) };
    },
  );
  app.post(
    "/api/scenarios/run",
    {
      schema: {
        summary: "Start a scenario against one local checkout",
        body: z.strictObject({ scenario, target: runTargetSchema }),
      },
    },
    async (req, res) => res.code(202).send(start(req.body.scenario, [req.body.target])),
  );
  app.post(
    "/api/scenarios/compare",
    {
      schema: {
        summary: "Run the same scenario against both local checkouts",
        body: z.strictObject({ scenario }),
      },
    },
    async (req, res) => res.code(202).send(start(req.body.scenario, ["vulnerable", "secure"])),
  );
  app.get("/api/runs", { schema: { summary: "Recent scenario runs, newest first" } }, async () =>
    list(),
  );
  app.get(
    "/api/runs/:id",
    { schema: { summary: "Poll scenario progress and evidence", params } },
    async (req) => get(req.params.id).view,
  );
  app.post(
    "/api/runs/:id/cancel",
    {
      schema: {
        summary: "Abort a scenario and wait for fault cleanup",
        params,
        body: z.strictObject({}),
      },
    },
    async (req) => cancel(req.params.id),
  );
  app.get(
    "/api/runs/:id/timeline",
    { schema: { summary: "Download per-target event timelines as JSON", params } },
    async (req, res) => {
      const { id, scenario, state, targets, timelines } = get(req.params.id).view;
      return res
        .type("application/json; charset=utf-8")
        .header("Content-Disposition", `attachment; filename="zecfault-${id}-timeline.json"`)
        .send({ id, scenario: scenario.id, hash: configHash(scenario), state, targets, timelines });
    },
  );
  app.get(
    "/api/runs/:id/report",
    {
      schema: {
        summary: "Download final evidence as JSON, Markdown or JUnit XML",
        params,
        querystring: z.strictObject({ format: formatSchema.optional() }),
      },
    },
    async (req, res) => {
      const { view } = get(req.params.id);
      if (view.state === "RUNNING") throw new StudioError("NOT_READY", "Scenario still running.", 409);
      const format = req.query.format ?? "json";
      const file = formats[format];
      return res
        .type(`${file.mime}; charset=utf-8`)
        .header("Content-Disposition", `attachment; filename="zecfault-${view.id}.${file.extension}"`)
        .send(formatRun(view, format));
    },
  );
};
