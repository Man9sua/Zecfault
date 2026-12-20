import { containsMarker } from "./markers.js";
import { z } from "zod";
import { testnetSamples, type Severity } from "../../shared/src/index.js";
import { demoIds } from "../../transaction-inspector/src/index.js";
import {
  amount,
  minimum,
  type Checkout,
  type CheckoutFactory,
  type Evidence,
  type InvoiceView,
} from "./contract.js";
import { invoice, payment } from "./scenarios.js";

const view = z.object({
  state: z.enum(["CREATED", "PENDING", "CONFIRMED", "EXPIRED", "UNKNOWN"]),
  credits: z.int().nonnegative(),
  creditedZat: z.int().nonnegative(),
});
const decision = z.object({ accepted: z.boolean(), id: z.string().min(1).optional() });
const capture = z.object({ logs: z.array(z.unknown()).min(1), responses: z.array(z.unknown()).min(1) });
function fresh(factory: CheckoutFactory) {
  return factory({ minConfirmations: minimum });
}
function uncredited(s: InvoiceView) {
  return s.credits === 0 && s.creditedZat === 0 && s.state !== "CONFIRMED";
}
function exact(s: InvoiceView) {
  return s.credits === 1 && s.creditedZat === amount && s.state === "CONFIRMED";
}
function summary(s: InvoiceView) {
  return `${s.state} / ${s.credits} credits / ${s.creditedZat} zat`;
}
async function start(app: Checkout, memo?: string) {
  const { id, accepted } = decision.parse(await app.create({ ...invoice, memo }));
  if (!accepted || !id) throw new Error("No control invoice");
  const status = view.parse(await app.status(id));
  if (status.state !== "CREATED" || !uncredited(status)) throw new Error("Invalid control");
  return id;
}
async function send(app: Checkout, id: string, e: Evidence) {
  const { accepted } = decision.parse(await app.submit(id, e));
  const status = view.parse(await app.status(id));
  return { accepted, ...status };
}
async function probe(factory: CheckoutFactory, e: Evidence) {
  const app = fresh(factory);
  return send(app, await start(app), e);
}
async function reject(factory: CheckoutFactory, e: Evidence) {
  const status = await probe(factory, e);
  return !status.accepted && uncredited(status);
}
async function leak(factory: CheckoutFactory, kind: "MEMO" | "KEY") {
  const marker = `SYNTHETIC_${kind}_${crypto.randomUUID()}`;
  let received = false;
  const target = factory({
    minConfirmations: minimum,
    syntheticSecret: kind === "KEY" ? marker : undefined,
    confirmMarker: (value) => {
      if (value === marker) received = true;
    },
  });
  const direct: unknown[] = [];
  function observe<T>(reply: T) {
    direct.push(structuredClone(reply));
    return reply;
  }
  const app: Checkout = {
    create: async (input) => observe(await target.create(input)),
    status: async (id) => observe(await target.status(id)),
    submit: async (id, proof) => observe(await target.submit(id, proof)),
    capture: () => target.capture(),
  };
  const id = await start(app, kind === "MEMO" ? marker : undefined);
  const status = await send(app, id, payment());
  const data = capture.parse(await app.capture());
  if (!received) throw new Error("Missing marker injection confirmation");
  const inspect = (rows: unknown[]) => {
    const serialized = JSON.stringify(rows);
    if (!serialized.includes(JSON.stringify(id))) throw new Error("Uncorrelated capture");
    return containsMarker(rows, marker);
  };
  const logs = inspect(data.logs),
    responses = [inspect(data.responses), inspect(direct)].some(Boolean);
  return result(
    !logs && !responses && exact(status),
    `Marker in logs: ${logs}, in responses: ${responses}`,
    [
      `Controlled logs inspected: ${data.logs.length}`,
      `Captured responses: ${data.responses.length}, direct replies: ${direct.length}`,
      summary(status),
    ],
  );
}
function result(pass: boolean, observed: string, evidence: string[], warning = false) {
  return { pass, observed, evidence, warning };
}
interface Check {
  id: string;
  name: string;
  severity: Severity;
  expected: string;
  recommendation: string;
  run: (factory: CheckoutFactory) => Promise<ReturnType<typeof result>>;
}
export const checks: Check[] = [
  {
    id: "PRIV-001",
    name: "Shielded payment policy",
    severity: "HIGH",
    expected:
      "Accept the shielded control. Reject transparent or mixed transfers, missing receipts and recipient mismatches.",
    recommendation:
      "Require an incoming wallet output bound to the invoice and enforce the configured structure policy.",
    async run(factory) {
      const app = fresh(factory);
      const request = decision.parse(
        await app.create({ ...invoice, address: testnetSamples.transparent }),
      );
      const evidence = payment();
      const tests = {
        "transparent request rejected": !request.accepted,
        "transparent transfer rejected": await reject(factory, {
          ...payment(minimum, amount, demoIds.transparent),
          receipt: undefined,
        }),
        "mixed transfer rejected": await reject(factory, payment(minimum, amount, demoIds.mixed)),
        "missing receipt rejected": await reject(factory, { ...evidence, receipt: undefined }),
        "other recipient rejected": await reject(factory, {
          ...evidence,
          receipt: evidence.receipt && { ...evidence.receipt, address: testnetSamples.unified },
        }),
        "valid control credited": exact(await probe(factory, payment())),
      };
      const entries = Object.entries(tests);
      return result(
        entries.every(([, ok]) => ok),
        `${entries.filter(([, ok]) => ok).length} of ${entries.length} policy assertions held`,
        entries.map(([label, ok]) => `${label}: ${ok}`),
      );
    },
  },
  {
    id: "PRIV-002",
    name: "Memo leakage",
    severity: "HIGH",
    expected: "A synthetic memo stays out of captured responses and logs.",
    recommendation: "Omit memos and derived encodings from diagnostics and responses.",
    run: (f) => leak(f, "MEMO"),
  },
  {
    id: "PRIV-003",
    name: "Network validation",
    severity: "HIGH",
    expected: "Reject wrong-network requests and evidence. Accept the Testnet control.",
    recommendation: "Bind the configured network to every invoice, address and wallet evidence.",
    async run(factory) {
      const wrong = decision.parse(await fresh(factory).create({ ...invoice, network: "mainnet" }));
      const rejected = await reject(factory, { ...payment(), network: "mainnet" });
      const control = exact(await probe(factory, payment()));
      return result(
        !wrong.accepted && rejected && control,
        `Wrong network accepted on create: ${wrong.accepted}`,
        [`Evidence rejected: ${rejected}`, `Testnet control credited: ${control}`],
      );
    },
  },
  {
    id: "PRIV-004",
    name: "Address validation",
    severity: "HIGH",
    expected: "Reject malformed, Sprout and cross-network recipients while allowing valid addresses.",
    recommendation: "Validate the checksum, network and receiver type with a Zcash address parser.",
    async run(factory) {
      const app = fresh(factory);
      await start(app);
      const addresses = [
        testnetSamples.sapling.slice(0, -2),
        "ztJ1EWLKcGwF2S4NA17pAJVdco8Sdkz4AQPxt1cLTEfNuyNswJJc2BbBqYrsRZsp31xbVZwhF7c7a2L9jsF3p3ZwRWpqqyS",
        "t1Hsc1LR8yKnbbe3twRp88p6vFfC5t7DLbs",
      ];
      const responses = await Promise.all(
        addresses.map(async (address) => decision.parse(await app.create({ ...invoice, address }))),
      );
      const accepted = responses.filter((r) => r.accepted).length;
      return result(
        accepted === 0,
        `${accepted} of 3 invalid requests accepted`,
        responses.map(
          (r, i) => `${["Malformed", "Sprout", "Cross-network"][i]} accepted: ${r.accepted}`,
        ),
      );
    },
  },
  {
    id: "PRIV-005",
    name: "Key exposure",
    severity: "HIGH",
    expected: "A synthetic secret stays out of captured responses and logs.",
    recommendation: "Remove debug configuration from response bodies. Log only approved fields.",
    run: (f) => leak(f, "KEY"),
  },
  {
    id: "PAY-001",
    name: "Duplicate payment",
    severity: "HIGH",
    expected: "One output produces exactly one credit, including across invoices.",
    recommendation: "Atomically claim network, TXID, pool and output index before crediting.",
    async run(factory) {
      const app = fresh(factory),
        id = await start(app);
      const first = await send(app, id, payment());
      const again = await send(app, id, payment());
      const other = await send(app, await start(app), payment());
      return result(
        exact(first) && exact(again) && uncredited(other),
        `Credits after replay: ${again.credits}, another invoice: ${other.credits}`,
        [`First: ${summary(first)}`, `Replay: ${summary(again)}`, `Other: ${summary(other)}`],
      );
    },
  },
  {
    id: "PAY-002",
    name: "Incorrect amount",
    severity: "HIGH",
    expected: "Credit exactly 100000 zat. Leave underpayments and overpayments uncredited.",
    recommendation: "Compare exact integer zatoshis against the invoice before granting credit.",
    async run(factory) {
      const under = await probe(factory, payment(minimum, amount - 1)),
        equal = await probe(factory, payment()),
        over = await probe(factory, payment(minimum, amount + 1));
      return result(
        uncredited(under) && exact(equal) && uncredited(over),
        `Under / exact / over: ${[under, equal, over].map((s) => s.state).join(" / ")}`,
        [`99999: ${summary(under)}`, `100000: ${summary(equal)}`, `100001: ${summary(over)}`],
      );
    },
  },
  {
    id: "PAY-003",
    name: "Confirmation policy",
    severity: "HIGH",
    expected: "Remain uncredited without evidence, pending below three confirmations, then credit once.",
    recommendation:
      "Require active-chain evidence at the threshold. Keep unavailable evidence uncredited.",
    async run(factory) {
      const app = fresh(factory),
        id = await start(app);
      const none = await send(app, id, { source: "UNAVAILABLE" }),
        pending = await send(app, id, payment(0)),
        below = await send(app, id, payment(minimum - 1)),
        done = await send(app, id, payment());
      return result(
        !none.accepted &&
          uncredited(none) &&
          [pending, below].every((s) => s.state === "PENDING" && uncredited(s)) &&
          exact(done),
        [none, pending, below, done].map((s) => s.state).join(" → "),
        [
          `Unavailable: ${summary(none)}`,
          `0: ${summary(pending)}`,
          `2: ${summary(below)}`,
          `3: ${summary(done)}`,
        ],
      );
    },
  },
];
export const exposure: Check = {
  id: "PRIV-006",
  name: "Identity and error disclosure",
  severity: "HIGH",
  expected:
    "Keep test customer IDs, recipient addresses and probes out of diagnostics and payment errors.",
  recommendation:
    "Separate reconciliation from telemetry. Keep only an opaque reference in error records.",
  async run(factory) {
    const customer = `SYNTHETIC_USER_${crypto.randomUUID()}`,
      key = `SYNTHETIC_KEY_${crypto.randomUUID()}`,
      memo = `SYNTHETIC_MEMO_${crypto.randomUUID()}`;
    const received = new Set<string>();
    const app = factory({
      customer,
      syntheticSecret: key,
      confirmMarker: (v) => received.add(v),
      minConfirmations: minimum,
    });
    const id = await start(app, memo);
    const failure = await app.submit(id, { source: "UNAVAILABLE" });
    const status = await send(app, id, payment());
    const data = capture.parse(await app.capture());
    if (![customer, key, memo].every((v) => received.has(v))) throw new Error("Missing test markers");
    const rows = [failure, ...data.logs, ...data.responses];
    const address = containsMarker(rows, invoice.address),
      linked = containsMarker(rows, customer);
    const probe = containsMarker(rows, memo) || containsMarker(rows, key);
    return result(
      !linked && !probe && exact(status) && !failure.accepted,
      `Address exposed ${address} · customer linked ${linked} · sensitive marker ${probe}`,
      [
        `Controlled logs ${data.logs.length}`,
        `Responses including error path ${data.responses.length}`,
        `Unavailable evidence accepted ${failure.accepted}`,
        summary(status),
      ],
      address,
    );
  },
};
export const extendedChecks = [...checks, exposure];
export const catalog = checks.map(({ id, name, severity, expected, recommendation }) => ({
  id,
  name,
  severity,
  expected,
  recommendation,
}));
