import { randomUUID } from "node:crypto";
import Fastify, { LogController } from "fastify";
import cors from "@fastify/cors";
import limit from "@fastify/rate-limit";
import swagger from "@fastify/swagger";
import ui from "@fastify/swagger-ui";
import {
  validatorCompiler,
  serializerCompiler,
  jsonSchemaTransform,
  type ZodTypeProvider,
} from "fastify-type-provider-zod";
import { z } from "zod";
import {
  publicError,
  StudioError,
  txidSchema,
  targetSchema,
  runTargetSchema,
  formatSchema,
} from "../../../packages/shared/src/index.js";
import {
  decodeUri,
  generateUri,
  decodeSchema,
  generateSchema,
} from "../../../packages/payment-uri/src/index.js";
import { inspector, demoIds } from "../../../packages/transaction-inspector/src/index.js";
import { liveAdapter, type ZcashAdapter } from "../../../packages/zcash-adapter/src/index.js";
import { catalog, externalCatalog } from "../../../packages/test-runner/src/index.js";
import { exportReport, formats } from "../../../packages/test-runner/src/reports.js";
import { walkthrough } from "../../../packages/test-runner/src/scenarios.js";
import { checkout } from "../../demo-checkout/src/index.js";
import { Integrations, command } from "./integrations.js";
import { Runs } from "./runs.js";
import { responseSchema } from "./responses.js";
import { Archive } from "./archive.js";
import { faultRoutes } from "./faults.js";

const runId = z.object({ id: z.uuid() });
const source = z.enum(["FIXTURE", "LIVE"]).optional();
const target = z.strictObject({ target: targetSchema });
export async function buildApi(
  options: {
    historyDirectory?: string;
    node?: ZcashAdapter;
    logging?: boolean;
    intervalMs?: number;
    maxRequests?: number;
  } = {},
) {
  const node = options.node ?? liveAdapter();
  const transactions = inspector(node),
    connections = new Integrations(),
    archive = new Archive(options.historyDirectory),
    runs = new Runs(options.intervalMs, connections, archive);
  const app = Fastify({
    bodyLimit: 131072,
    requestTimeout: 20000,
    connectionTimeout: 35000,
    logController: new LogController({ disableRequestLogging: true }),
    genReqId: () => randomUUID(),
    requestIdHeader: false,
    logger: options.logging ? { level: "info", base: undefined } : false,
  }).withTypeProvider<ZodTypeProvider>();
  const origins = [
    "http://127.0.0.1:5173",
    "http://localhost:5173",
    "http://localhost:3001",
    "http://127.0.0.1:3001",
  ];
  if (process.env.STUDIO_ORIGIN) origins.push(z.url().parse(process.env.STUDIO_ORIGIN));
  app.addHook("onRequest", async (req, res) => {
    res
      .header("x-request-id", req.id)
      .header("cache-control", "no-store")
      .header("x-content-type-options", "nosniff");
    if (
      (req.url.startsWith("/api/integrations") || req.url.startsWith("/api/tests/run")) &&
      process.env.STUDIO_CONTAINER !== "1" &&
      !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.ip)
    )
      throw new StudioError("LOCAL_ONLY", "Local access only.", 403);
    if (
      !["localhost", "127.0.0.1", "[::1]", "api"].includes(req.hostname) ||
      (req.headers.origin && !origins.includes(req.headers.origin))
    )
      throw new StudioError("ORIGIN", "Local access only.", 403);
  });
  app.addHook("onResponse", async (req, res) => {
    req.log.info(
      { route: req.routeOptions.url ?? "unknown", method: req.method, status: res.statusCode },
      "request completed",
    );
  });
  app.addHook("onClose", async () => runs.close());
  app.setNotFoundHandler(() => {
    throw new StudioError("NOT_FOUND", "Unknown endpoint.", 404);
  });
  app.setErrorHandler((err, req, res) => {
    let safe = publicError(err);
    if (!(err instanceof StudioError) && err && typeof err === "object" && "statusCode" in err) {
      const status = Number(err.statusCode);
      if (status >= 400 && status < 500)
        safe = new StudioError(
          "REQUEST",
          status === 429
            ? "Request rate exceeded."
            : status === 413
              ? "Request too large."
              : "Check request fields and format.",
          status,
        );
    }
    res.code(safe.status).send({
      error: { code: safe.code, message: safe.message, requestId: req.id },
      source: "UNAVAILABLE",
    });
  });
  await app.register(cors, { origin: origins, methods: ["GET", "POST", "OPTIONS"], credentials: false });
  await app.register(limit, { max: options.maxRequests ?? 120, timeWindow: "1 minute" });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.addHook("onRoute", (route) => {
    const response = responseSchema(route.url);
    if (response && route.method !== "OPTIONS") route.schema = { ...route.schema, response };
  });
  await app.register(swagger, {
    openapi: {
      openapi: "3.1.0",
      info: {
        title: "ZecFault",
        version: "1.0.0",
        description:
          "Isolated REST test applications, local checkout fixtures and read-only Testnet inspection. Errors return source UNAVAILABLE and error { code, message, requestId }.",
      },
    },
    transform: jsonSchemaTransform,
  });
  await app.register(ui, { routePrefix: "/docs", staticCSP: true, uiConfig: { validatorUrl: null } });
  await app.register(faultRoutes, { connections, archive });
  app.get("/api/history/status", async () => ({ storage: archive.status }));
  app.get(
    "/api/integrations",
    { schema: { summary: "Configured test profiles and compatibility results" } },
    async () => connections.list(),
  );
  app.post(
    "/api/integrations",
    { schema: { body: command, summary: "Manage trusted local connections" } },
    async (req) => connections.change(req.body),
  );
  app.get(
    "/api/health",
    { schema: { summary: "Check the API process independently of the chain" } },
    async () => ({ ok: true, network: "testnet" }),
  );
  app.get(
    "/api/network/status",
    { schema: { summary: "Read and verify Testnet chain and tip" } },
    async () => node.getNetworkStatus(),
  );
  app.get(
    "/api/fixtures",
    { schema: { summary: "List synthetic Testnet inspector TXIDs" } },
    async () => ({ source: "FIXTURE", ids: demoIds }),
  );
  app.get(
    "/api/transactions/:txid",
    {
      schema: {
        summary:
          "Inspect decoded fields, raw bytes if available and privacy findings. Defaults to LIVE.",
        params: z.object({ txid: txidSchema }),
        querystring: z.strictObject({ source }),
      },
    },
    async (req) => transactions.inspect(req.params.txid, req.query.source),
  );
  app.post(
    "/api/transactions/compare",
    {
      schema: {
        summary: "Compare public structures on one data source",
        body: z.strictObject({ first: txidSchema, second: txidSchema, source }),
      },
    },
    async (req) => transactions.compare(req.body.first, req.body.second, req.body.source),
  );
  app.post(
    "/api/payment-uri/generate",
    {
      schema: {
        summary: "Build ZIP-321 from decimal ZEC strings and optional text or base64url memo",
        body: generateSchema,
      },
    },
    async (req) => generateUri(req.body.payments, req.body.network),
  );
  app.post(
    "/api/payment-uri/decode",
    {
      schema: {
        summary: "Validate and return payment details including decoded memo fields",
        body: decodeSchema,
      },
    },
    async (req) => decodeUri(req.body.uri, req.body.network),
  );
  app.post(
    "/api/payment-uri/validate",
    {
      schema: {
        summary: "Validate without echoing input. Invalid requests return 400.",
        body: decodeSchema,
      },
    },
    async (req) => {
      const data = decodeUri(req.body.uri, req.body.network);
      return {
        valid: true,
        network: data.network,
        count: data.payments.length,
        warnings: data.warnings,
      };
    },
  );
  app.post(
    "/api/demo/preview",
    { schema: { summary: "Exercise the local synthetic invoice lifecycle", body: target } },
    async (req) => ({ source: "FIXTURE", steps: await walkthrough(checkout(req.body.target)) }),
  );
  app.get("/api/integrations/checks", async () => externalCatalog);
  app.get(
    "/api/tests/catalog",
    { schema: { summary: "List supported checks, expectations and remedies" } },
    async () => catalog,
  );
  app.post(
    "/api/tests/run",
    {
      schema: {
        summary: "Start all checks or a selection against a local checkout. Returns a run ID.",
        body: z.strictObject({
          target: runTargetSchema,
          ids: z.array(z.string().max(12)).min(1).max(9).optional(),
        }),
      },
    },
    async (req, res) => res.code(202).send(runs.start(req.body.target, req.body.ids)),
  );
  app.get(
    "/api/tests/runs/:id",
    { schema: { summary: "Poll progress and observed results", params: runId } },
    async (req) => runs.get(req.params.id).view,
  );
  app.post(
    "/api/tests/runs/:id/cancel",
    { schema: { summary: "Skip remaining checks", params: runId } },
    async (req) => runs.cancel(req.params.id),
  );
  app.get("/api/reports", { schema: { summary: "Latest in-memory reports, newest first" } }, async () =>
    runs.list(),
  );
  app.get(
    "/api/reports/:id",
    { schema: { summary: "Retrieve a sanitized report", params: runId } },
    async (req) => runs.report(req.params.id),
  );
  app.get(
    "/api/reports/:id/export",
    {
      schema: {
        summary: "Download JSON, Markdown or JUnit XML",
        params: runId,
        querystring: z.strictObject({ format: formatSchema.optional() }),
      },
    },
    async (req, res) => {
      const format = req.query.format ?? "json",
        file = formats[format],
        report = runs.report(req.params.id);
      return res
        .type(`${file.mime}; charset=utf-8`)
        .header(
          "Content-Disposition",
          `attachment; filename="zcash-studio-${req.params.id}.${file.extension}"`,
        )
        .send(exportReport(report, format));
    },
  );
  return app;
}
