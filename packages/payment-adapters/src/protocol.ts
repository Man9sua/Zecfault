import { z } from "zod";
import { MAX_ZAT, txidSchema, networkSchema } from "../../shared/src/index.js";
import { snapshotSchema } from "./index.js";

export const version = "1.0";
export const code = z.string().regex(/^[a-z][a-z0-9-]{1,35}$/);
export const displayName = z
  .string()
  .trim()
  .min(1)
  .max(54)
  .regex(/^[\p{L}\p{N} ._()-]+$/u);
export const profileSchema = z.strictObject({
  id: code,
  name: displayName,
  port: z.int().min(1024).max(65535),
  tokenEnv: z
    .string()
    .regex(/^ZECFAULT_TOKEN_[A-Z0-9_]+$/)
    .optional(),
  timeoutMs: z.int().min(50).max(5000).default(1600),
});
export type Profile = z.infer<typeof profileSchema>;
export const healthSchema = z.strictObject({
  status: z.literal("ready"),
  application: displayName,
  protocolVersion: z.literal(version),
  environment: z.literal("test"),
  syntheticOnly: z.literal(true),
  fulfillment: z.literal("stub"),
});
export const methods = [
  "createInvoice",
  "deliverTestPaymentEvidence",
  "getInvoice",
  "collectControlledLogs",
  "resetTestEnvironment",
  "isolatedRuns",
  "confirmationUpdates",
] as const;
export const optionalMethods = {
  concurrentEvents: "parallel",
  confirmationRegression: "revalidation",
  expiration: "expiry",
  restart: "restart",
  partialPayments: "partial",
} as const;
export const capabilitiesSchema = z.strictObject({
  protocolVersion: z.literal(version),
  capabilities: z.partialRecord(
    z.enum([...methods, ...Object.keys(optionalMethods), "privacyTests"]),
    z.boolean(),
  ),
});
export const zatSchema = z
  .string()
  .regex(/^(0|[1-9][0-9]{0,15})$/)
  .refine((x) => Number(x) <= MAX_ZAT);
export const zat = (n: number) => zatSchema.parse(String(z.int().nonnegative().parse(n)));
const integer = z.int().min(0).max(2147483647);
const scope = { runId: z.uuid(), provenance: z.literal("SYNTHETIC") };
export const scopeSchema = z.strictObject(scope);
const marker = z.string().regex(/^SYNTHETIC_(MEMO|KEY|CREDENTIAL|USER)_[0-9a-f-]{36}$/);
const address = z.string().min(1).max(512);
export const creationSchema = z.strictObject({
  ...scope,
  orderId: z.uuid(),
  expectedAmountZat: zatSchema,
  address,
  network: networkSchema,
  minConfirmations: integer,
  memo: marker.optional(),
  secret: marker.optional(),
  credential: marker.optional(),
  customer: marker.optional(),
});
export const decisionSchema = z
  .strictObject({
    runId: z.uuid(),
    accepted: z.boolean(),
    invoiceId: z.uuid().optional(),
    injected: z.array(z.enum(["memo", "secret", "credential", "customer"])).max(4),
    diagnostic: z.string().max(512).optional(),
  })
  .refine((v) => v.accepted === !!v.invoiceId);
export const deliverySchema = z.strictObject({
  ...scope,
  invoiceId: z.uuid(),
  eventId: z.uuid(),
  result: z.discriminatedUnion("ok", [
    z.strictObject({
      ok: z.literal(false),
      cause: z.enum(["HTTP_503", "TIMEOUT", "MALFORMED", "DISCONNECTED", "UNAVAILABLE"]),
    }),
    z.strictObject({
      ok: z.literal(true),
      network: networkSchema,
      txNetwork: networkSchema,
      txid: txidSchema,
      confirmations: integer,
      height: integer.nullable(),
      transparent: z.boolean(),
      outputCount: integer,
      receipt: z
        .strictObject({
          txid: txidSchema,
          pool: z.literal("sapling"),
          index: integer,
          address,
          amountZat: zatSchema,
        })
        .optional(),
      reference: z.enum(["invoice-1", "invoice-2"]),
      memo: z.union([marker, z.literal("other")]).optional(),
      tip: integer,
      scan: integer,
      indexed: z.boolean(),
      canonical: z.boolean(),
      sequence: integer,
      installment: z.boolean(),
    }),
  ]),
});
export const acceptedSchema = z.strictObject({
  runId: z.uuid(),
  invoiceId: z.uuid(),
  eventId: z.uuid(),
  accepted: z.boolean(),
  diagnostic: z.string().max(512).optional(),
});
export const inspectionSchema = snapshotSchema
  .omit({ creditedZat: true })
  .extend({
    invoiceId: z.uuid(),
    runId: z.uuid(),
    expectedAmountZat: zatSchema,
    creditedAmountZat: zatSchema,
    diagnostic: z.string().max(512).optional(),
  })
  .strict();
export const recordSchema = z.strictObject({
  invoiceId: z.uuid(),
  event: z.enum(["created", "payment", "expired", "restart", "error"]),
  diagnostic: z.string().max(1024).optional(),
  address: address.optional(),
  customer: marker.optional(),
  memo: marker.optional(),
  accepted: z.boolean().optional(),
});
export const captureSchema = z.strictObject({
  runId: z.uuid(),
  logs: z.array(recordSchema).max(256),
  responses: z.array(recordSchema).max(256),
});
export const resetSchema = z.strictObject({ runId: z.uuid(), reset: z.literal(true) });
export const actionSchema = scopeSchema.extend({ invoiceId: z.uuid() });
export const actionReply = z.strictObject({
  runId: z.uuid(),
  invoiceId: z.uuid(),
  done: z.literal(true),
});
export const missingSchema = z.strictObject({ error: z.literal("INVOICE_UNKNOWN") });
export type Creation = z.infer<typeof creationSchema>;
export type Delivery = z.infer<typeof deliverySchema>;
export type Entry = z.infer<typeof recordSchema>;
export type Inspection = z.infer<typeof inspectionSchema>;
