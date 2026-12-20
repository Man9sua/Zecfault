# Test your own checkout

Use the [TypeScript contract](../packages/test-runner/src/contract.ts) to connect a trusted local test instance of your payment application. The runner exercises invoice creation, evidence submission, credit accounting and information exposure. It uses synthetic Testnet inputs and a simulated wallet receipt. Keep this harness separate from production wallets, ledgers, logs, fulfillment and outbound notifications.

## Run a reference adapter

After installing the workspace dependencies, save this example as `scripts/checkout-check.ts`. It wraps the [secure demo](../apps/demo-checkout/src/index.ts) so you can exercise every method before connecting your application.

```ts
import { checkout } from "../apps/demo-checkout/src/index.js";
import type { CheckoutFactory } from "../packages/test-runner/src/contract.js";
import { runSuite } from "../packages/test-runner/src/index.js";
import { exportReport } from "../packages/test-runner/src/reports.js";

const factory: CheckoutFactory = (controls) => {
  const instance = checkout("secure")(controls);
  return {
    create: (input) => instance.create(input),
    status: (id) => instance.status(id),
    submit: (id, evidence) => instance.submit(id, evidence),
    capture: () => instance.capture(),
  };
};

const controller = new AbortController();
process.once("SIGINT", () => controller.abort());
const report = await runSuite(factory, {
  application: "custom",
  signal: controller.signal,
  progress: (item) => console.error(item.id, item.status),
});
console.log(exportReport(report, "json"));
process.exitCode = report.counts.FAIL || report.counts.ERROR ? 1 : report.counts.SKIP ? 3 : 0;
```

Run `node --import tsx scripts/checkout-check.ts` from the repository root. Progress goes to standard error and the JSON report goes to standard output. To run a subset, add `ids: ["PRIV-002", "PAY-001"]` in the options passed to `runSuite`. Use unique IDs from the [catalog](../packages/test-runner/src/checks.ts). The report exporter also accepts `markdown`, `junit` and `terminal`.

Replace the demo instance and each method mapping with calls into your application's test harness. Custom adapters run in your local script. The web API can also select compatible [registered REST targets](INTEGRATION_GUIDE.md). The built-in CLI keeps the demo target list. The application name only labels a report.

## Implement the boundary

The factory synchronously returns a fresh checkout. Each method may return its result directly or through a promise. Initialize isolated storage and capture buffers for each factory call. Preserve state between calls on the same instance, including across different invoices. Some checks create several independent instances and reuse the same synthetic output. Independent instances must not share credit records.

| Operation | Input and required observation |
| --- | --- |
| Factory | Apply `minConfirmations` to the application. Install the optional `syntheticSecret` in a test-only configuration slot. Acknowledge injection as described below. |
| `create(input)` | Pass through `network`, `address`, integer `amountZat` and optional `memo`, even for intentionally invalid requests. Return `{accepted: true, id}` with a nonempty unique invoice ID on creation or `{accepted: false}` for a policy rejection. |
| `status(id)` | Return `{state, credits, creditedZat}` from observed invoice and ledger data. Both numeric fields are nonnegative integers. A new invoice starts at `CREATED` with both counters zero. Later states include `PENDING`, `CONFIRMED` and `EXPIRED`. |
| `submit(id, evidence)` | Feed the supplied observation into the isolated payment handler. Return the application's `{accepted: boolean}` decision. Finish processing before the next status read. Acknowledging a submission and crediting an invoice are separate actions. |
| `capture()` | Return `{logs, responses}` as two nonempty, JSON-serializable arrays of actual controlled records. Each surface must include the invoice ID for correlation. Include diagnostic fields and error responses within the test scope. Keep records in memory and discard them after the check. |

For the two exposure checks, call `controls.confirmMarker?.(receivedValue)` from the trusted harness **after** the value arrives at the relevant boundary. For PRIV-002, observe the incoming memo on invoice creation. For PRIV-005, observe the installed synthetic secret in configuration. Pass the exact observed value. Missing or incorrect acknowledgement produces `ERROR`. Keep this callback separate from application responses and logs. Never supply a real key or credential. The runner depends on the harness to report the actual injection and capture all relevant records.

Let the application make the decisions. Preserve the raw synthetic marker in the controlled capture if the application leaks it. The runner checks direct replies as well as the two captured arrays. Return plain structured-cloneable objects. Include the invoice ID as a complete string value in each capture surface. Throw on missing observability, an unimplemented operation or a transport failure. Converting such failures to a normal policy rejection could produce misleading results.

## Payment evidence

The [scenario builder](../packages/test-runner/src/scenarios.ts) supplies a Testnet Sapling invoice for 100,000 zatoshis and a minimum of three confirmations. These are suite policy choices. Align the application under test with that policy before interpreting failures.

- `source: "FIXTURE"` carries a network label, a decoded transaction structure and an optional receipt. The receipt contains `txid`, `pool: "sapling"`, a zero-based output `index`, a recipient `address` and `amountZat`. The receipt simulates what an authorized wallet could observe.
- `source: "UNAVAILABLE"` models missing payment evidence. Keep the invoice uncredited. Some negative cases deliberately supply a mismatched network label or omit a receipt.
- Bind the receipt to the transaction, pool, valid output index, invoice recipient, exact amount and configured network. Use the tuple `(network, txid, pool, index)` as the payment identity. Claim it atomically with ledger credit across all invoices. In a persistent checkout, enforce uniqueness in storage and handle crashes, concurrency and reversals independently.

Never accept synthetic receipts at a production endpoint. A public TXID, shielded bundle or action count cannot establish who received a payment or its amount. Studio's optional local CLI wallet verification is separate from the fixture suite.

## What the suite evaluates

| ID | Observations required by the policy |
| --- | --- |
| PRIV-001 | Reject a transparent request, transparent transfer, mixed transfer, missing receipt and mismatched recipient. Credit the valid shielded control exactly once. |
| PRIV-002 | Inject a unique memo. Inspect logs and responses for exposure and check the valid control credit. |
| PRIV-003 | Reject a wrong-network invoice and wrong-network evidence. Credit the Testnet control. |
| PRIV-004 | Accept a valid invoice and reject a truncated address, a Sprout address and a Mainnet address. The invalid creation requests may run concurrently. |
| PRIV-005 | Inject a synthetic configuration secret. Inspect logs and responses for exposure and check the valid control credit. |
| PAY-001 | Submit one output twice to the first invoice and once to a second invoice. The first must have exactly one credit and the second zero. |
| PAY-002 | Submit 99,999, 100,000 and 100,001 zatoshis to independent invoices. Only the exact amount earns a credit. |
| PAY-003 | Reject unavailable evidence without credit. Observe `PENDING` at zero and two confirmations, then exactly one credit at three. |

## Interpret the evidence

The runner records decisions, counters, states and marker-presence summaries. Keep raw captures, wallet details and secrets out of progress callbacks and reports. A check can pass only within its tested policy and observable surfaces. Marker matching covers the literal value and its standard Base64 and unpadded base64url forms. It can miss other encodings, partial disclosures, delayed logs, telemetry, headers and downstream services outside the capture.

An observed policy violation yields `FAIL`. Missing required observations, invalid shapes, exceptions and a five-second per-check timeout yield `ERROR`. Cancellation skips remaining checks with `SKIP`. Give asynchronous operations their own deadlines and cleanup. A runner timeout cannot stop an already executing application operation. The suite covers sequential replay and a short confirmation sequence. Test races, restarts, expiry, reorganizations and wallet synchronization separately.

See the generated [secure](examples/secure.json) and [vulnerable](examples/vulnerable.json) fixture reports for the exact output structure.
