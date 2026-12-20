import Fastify from "fastify";
import { z } from "zod";
import { TestStore } from "./store.js";
import {
  actionSchema,
  creationSchema,
  deliverySchema,
  scopeSchema,
  methods,
  version,
} from "../../../packages/payment-adapters/src/protocol.js";

const mode = z.enum(["secure", "vulnerable"]).parse(process.argv[2]);
const port = z.coerce
  .number()
  .int()
  .min(0)
  .max(65535)
  .parse(process.argv[3] ?? (mode === "secure" ? 4101 : 4102));
const token = process.env.ZECFAULT_STORE_TOKEN;
const app = Fastify({ logger: false, bodyLimit: 32768, requestTimeout: 5000 });
const stores = new Map<string, TestStore>();
const closed = new Map<string, number>();
const query = z.strictObject({ runId: z.uuid() });
const missing = { error: "INVOICE_UNKNOWN" };
app.addHook("onRequest", async (req, res) => {
  res.header("cache-control", "no-store");
  if (
    req.hostname !== "127.0.0.1" ||
    req.headers.origin ||
    req.headers["x-zecfault-environment"] !== "test" ||
    (token && req.headers.authorization !== `Bearer ${token}`)
  )
    return res.code(403).send({ error: "TEST_ONLY" });
});
app.setErrorHandler((_err, _req, res) => res.code(400).send({ error: "INVALID_REQUEST" }));
app.get("/zecfault/health", async () => ({
  status: "ready",
  application: "Example Zcash Store",
  protocolVersion: version,
  environment: "test",
  syntheticOnly: true,
  fulfillment: "stub",
}));
app.get("/zecfault/capabilities", async () => ({
  protocolVersion: version,
  capabilities: {
    ...Object.fromEntries(methods.map((key) => [key, true])),
    privacyTests: true,
    concurrentEvents: true,
    confirmationRegression: true,
    expiration: true,
    partialPayments: true,
    restart: false,
  },
}));
app.post("/zecfault/invoice", async (req, res) => {
  const data = creationSchema.parse(req.body);
  if (closed.has(data.runId)) return res.code(409).send({ error: "CLOSED" });
  let store = stores.get(data.runId);
  if (!store) {
    if (stores.size >= 128) return res.code(429).send({ error: "BUSY" });
    store = new TestStore(mode === "vulnerable");
    stores.set(data.runId, store);
    setTimeout(() => stores.delete(data.runId), 120000).unref();
  }
  if (store.orders.size >= 32) return res.code(429).send({ error: "BUSY" });
  const invoiceId = store.create(data);
  const saved = invoiceId ? store.orders.get(invoiceId)?.input : undefined;
  return {
    runId: data.runId,
    accepted: !!invoiceId,
    invoiceId,
    injected: (["memo", "secret", "credential", "customer"] as const).filter((key) => !!saved?.[key]),
  };
});
app.get("/zecfault/invoice/:id", async (req, res) => {
  const id = z.strictObject({ id: z.uuid() }).parse(req.params).id;
  const order = stores.get(query.parse(req.query).runId)?.orders.get(id);
  return order?.view() ?? res.code(404).send(missing);
});
app.post("/zecfault/payment", async (req, res) => {
  const data = deliverySchema.parse(req.body);
  return stores.get(data.runId)?.deliver(data) ?? res.code(404).send(missing);
});
app.post("/zecfault/expire", async (req, res) => {
  const { runId, invoiceId } = actionSchema.parse(req.body);
  if (!stores.get(runId)?.expire(invoiceId)) return res.code(404).send(missing);
  return { runId, invoiceId, done: true };
});
app.get("/zecfault/logs", async (req) => {
  const { runId } = query.parse(req.query),
    store = stores.get(runId);
  return { runId, logs: store?.logs ?? [], responses: store?.responses ?? [] };
});
app.post("/zecfault/reset", async (req) => {
  const { runId } = scopeSchema.parse(req.body);
  stores.delete(runId);
  const now = Date.now();
  for (const [id, until] of closed) if (until < now) closed.delete(id);
  closed.set(runId, now + 120000);
  return { runId, reset: true };
});
const address = await app.listen({ host: "127.0.0.1", port });
console.log(`Example Zcash Store · ${mode} · ${address}`);
