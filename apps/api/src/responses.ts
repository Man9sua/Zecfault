import { z } from "zod";
import { snapshotSchema } from "../../../packages/payment-adapters/src/index.js";
import { faultTypes } from "../../../packages/fault-engine/src/index.js";
import { scenarioSchema } from "../../../packages/scenario-engine/src/schema.js";
import {
  networkSchema,
  runTargetSchema,
  provenanceSchema,
  txidSchema,
} from "../../../packages/shared/src/index.js";

const text = z.string(),
  number = z.int(),
  flag = z.boolean(),
  strings = z.array(text);
const source = z.enum(["LIVE", "FIXTURE", "UNAVAILABLE", "SYNTHETIC"]);
const check = z.object({ id: text, name: text, severity: text, expected: text, recommendation: text });
const result = check.extend({
  status: z.enum(["PASS", "FAIL", "SKIP", "ERROR", "UNSUPPORTED", "WARNING", "NOT RUN"]),
  durationMs: z.number(),
  observed: text,
  evidence: strings,
  source,
  limitations: strings,
});
const counts = z.object({
  PASS: number,
  FAIL: number,
  SKIP: number,
  ERROR: number,
  UNSUPPORTED: number.optional(),
  WARNING: number.optional(),
  "NOT RUN": number.optional(),
});
export const run = z.object({
  id: z.uuid(),
  target: runTargetSchema,
  total: number,
  results: z.array(result),
  state: z.enum(["RUNNING", "COMPLETE", "CANCELLED", "ERROR"]),
});
const overview = z.object({ application: text, timestamp: text, counts, source, cancelled: flag });
export const report = overview.extend({
  schemaVersion: z.literal(1).optional(),
  provenance: provenanceSchema.optional(),
  runId: z.uuid().optional(),
  adapterVersion: text.optional(),
  version: text,
  network: networkSchema,
  durationMs: z.number(),
  limitations: strings,
  results: z.array(result),
});
const pool = z.object({ actions: number, balanceZat: number });
const inspection = z.object({
  txid: txidSchema,
  network: networkSchema,
  source,
  version: number,
  size: number.nullable(),
  height: number.nullable(),
  confirmations: number.nullable(),
  status: text,
  coinbase: flag,
  unsupported: flag,
  rawHex: text.optional(),
  inputs: z.array(z.object({ txid: txidSchema, vout: number })),
  outputs: z.array(z.object({ index: number, valueZat: number, script: text, addresses: strings })),
  sapling: z.object({ spends: number, outputs: number, balanceZat: number }),
  orchard: pool,
  ironwood: pool,
  joinsplits: number,
  classification: text,
  findings: z.array(
    z.object({
      id: text,
      severity: text,
      title: text,
      explanation: text,
      evidence: text,
      recommendation: text,
      confidence: text,
    }),
  ),
  limitations: strings,
});
const optional = text.optional();
const payment = z.object({
  network: networkSchema,
  uri: text,
  warnings: strings,
  payments: z.array(
    z.object({
      index: number,
      address: text,
      kind: text,
      amount: optional,
      zatoshis: optional,
      label: optional,
      message: optional,
      memoBase64: optional,
      memo: optional,
      asset: optional,
      assetUnits: optional,
    }),
  ),
});
const failure = z.object({
  source: z.literal("UNAVAILABLE"),
  error: z.object({ code: text, message: text, requestId: text }),
});
const evidenceSource = z.enum([
  ...provenanceSchema.options,
  "REAL_REGTEST",
  "DARKSIDE_SIMULATION",
  "MOCK",
  "UNAVAILABLE",
]);
const snapshot = snapshotSchema;
const timeline = z.array(
  z.object({
    seq: number,
    at: text,
    elapsedMs: z.number(),
    step: number,
    kind: text,
    detail: text,
    source: evidenceSource,
    state: snapshot.optional(),
    observation: z
      .object({
        layer: text,
        source: evidenceSource,
        network: networkSchema,
        timestamp: text,
        height: number.nullable(),
        tipHeight: number.nullable().optional(),
        confirmations: number.nullable(),
        scanHeight: number.nullable(),
        evidenceType: text,
        validation: text,
        limitations: text,
      })
      .optional(),
  }),
);
const scenarioConfig = z.object({ scenario: scenarioSchema, hash: z.string().length(64) });
const faultSummary = z.object({
  id: z.uuid(),
  targets: z.array(runTargetSchema),
  state: z.enum(["RUNNING", "COMPLETE", "ERROR", "CANCELLED"]),
});
export const faultRun = faultSummary.extend({
  schemaVersion: z.literal(1).optional(),
  provenance: provenanceSchema.optional(),
  scenario: scenarioSchema,
  reports: z.array(
    scenarioConfig.extend({
      id: z.uuid(),
      target: runTargetSchema,
      environment: text,
      adapterVersion: optional,
      application: optional,
      provenance: provenanceSchema.optional(),
      level: text,
      status: z.enum(["PASS", "FAIL", "SKIP", "ERROR", "CANCELLED"]),
      started: text,
      ended: text,
      durationMs: z.number(),
      recoveryMs: z.number().nullable(),
      timeline,
      assertions: z.array(
        z.object({
          eventSeq: number,
          step: number,
          id: text,
          expected: text,
          observed: text,
          pass: flag,
        }),
      ),
      limitations: strings,
      final: snapshot.nullable(),
      cleaned: flag,
    }),
  ),
  timelines: z.array(timeline),
  completed: number,
  total: number,
});
const responses: Record<string, z.ZodType> = {
  "/api/health": z.object({ ok: flag, network: networkSchema }),
  "/api/network/status": z.object({ height: number, network: networkSchema, source }),
  "/api/fixtures": z.object({ source, ids: z.record(text, txidSchema) }),
  "/api/transactions/:txid": inspection,
  "/api/transactions/compare": z.object({ left: inspection, right: inspection, differences: strings }),
  "/api/payment-uri/generate": payment,
  "/api/payment-uri/decode": payment,
  "/api/payment-uri/validate": z.object({
    valid: flag,
    count: number,
    network: networkSchema,
    warnings: strings,
  }),
  "/api/demo/preview": z.object({
    source,
    steps: z.array(z.object({ state: text, action: text, credits: number, creditedZat: number })),
  }),
  "/api/integrations/checks": z.array(check),
  "/api/tests/catalog": z.array(check),
  "/api/tests/run": run,
  "/api/tests/runs/:id": run,
  "/api/tests/runs/:id/cancel": run,
  "/api/reports": z.array(overview.extend({ id: z.uuid() })),
  "/api/reports/:id": report,
  "/api/faults/catalog": z.array(z.enum(faultTypes)),
  "/api/scenarios": z.array(scenarioSchema),
  "/api/scenarios/validate": scenarioConfig,
  "/api/scenarios/run": faultRun,
  "/api/scenarios/compare": faultRun,
  "/api/runs": z.array(faultSummary.extend({ title: text })),
  "/api/runs/:id": faultRun,
  "/api/runs/:id/cancel": faultRun,
  "/api/runs/:id/timeline": faultSummary.extend({
    scenario: text,
    hash: text,
    timelines: z.array(timeline),
  }),
};
export function responseSchema(url: string) {
  const schema = responses[url];
  const accepted = ["/api/tests/run", "/api/scenarios/run", "/api/scenarios/compare"].includes(url);
  return schema ? { [accepted ? 202 : 200]: schema, default: failure } : undefined;
}
