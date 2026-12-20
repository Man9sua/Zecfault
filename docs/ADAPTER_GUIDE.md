# Integrate a local payment application

The [PaymentAppAdapter](../packages/payment-adapters/src/index.ts) contract connects a trusted local application to the fault runner. For the original eight privacy checks, see the separate [CheckoutFactory guide](INTEGRATION.md).

## Run the ticket shop example

~~~sh
npm run --silent example:adapter
~~~

[TicketShop](../scripts/example-adapter.ts) keeps one issued ticket per network, TXID, pool and output index. It receives synthetic evidence through the same local HTTP boundary as the checkout. It has a separate implementation, runs in memory and uses no external services. The [example entry point](../scripts/example-run.ts) runs the outage scenario. The [integration test](../tests/integration/adapter.test.ts) also checks concurrent deliveries and the unsupported reorganization result.

To run a different preset from trusted TypeScript, use the same pattern in a module under `scripts`.

~~~ts
import { executeScenario, parseScenario } from "../packages/scenario-engine/src/index.js";
import { ticketAdapter } from "./example-adapter.js";

const report = await executeScenario(parseScenario("duplicate-payment-race"), ticketAdapter);
console.log(report.status, report.final?.credits, report.cleaned);
~~~

## Connect a test instance

1. Provide a factory that opens a fresh local test store per invocation. Use a stub for external fulfillment. Supply the factory directly to `executeScenario`. Do not load code, credentials or URLs from a scenario. The built-in CLI offers two demos. The [web integration guide](INTEGRATION_GUIDE.md) covers registered local and REST targets.
2. Declare only supported capabilities. Every run needs `receipt` and `capture`. Parallel delivery, revalidation, expiry, restart and partial payments require `parallel`, `revalidation`, `expiry`, `restart` and `partial` respectively when exercised by the corresponding scenario. Implement the optional clock and restart methods when advertising these capabilities. Unsupported capabilities result in SKIP before invoice creation.
3. In `createInvoice`, use the [fixture invoice](../packages/test-runner/src/scenarios.ts) and map the local reference `invoice-1` to your application's identifier. Apply the minimum depth and register the supplied synthetic memo, secret and credential in the controlled test surfaces. The reference amount is 100000 integer zatoshis. Never forward markers to external observability or payment systems.
4. In `deliverTestPaymentEvidence`, invoke the supplied read callback once per notification and respect the abort signal. The callback obtains the actual local service response. A success contains the fixture transaction, receipt if available, network, invoice reference, memo, chain and scan heights, index visibility, sequence and canonical flag. A failure carries a fixed transport cause. Return the real application reply. The evaluator stores an independent copy of the provider result before returning it.
5. In `getInvoice`, read the invoice, payment status, ledger, credits, total credited zatoshis, delivery count, verification flag and reason from the application. Map reasons to the contract's allowlist. The runner strips extra fields and rejects malformed counts. Never synthesize observations from the expected result or scenario name.
6. Return run-scoped application logs and replies from `collectControlledLogs`. Set `injected` only after the application accepted the probes. The runner also examines direct delivery replies. It retains marker categories and match locations. An absent capture is an execution error.
7. Reset all synthetic orders, claims and captures in `resetTestEnvironment`. Handle interrupted and partially initialized instances. Reset can be called after a skip. Honor cancellation in your own async work. Code compiled into this process is trusted and cannot be forcibly terminated by the runner.

Reports identify these invocations as `custom`. Keep the adapter revision with the evidence when comparing versions. This contract exercises local fixture behavior. A production wallet, real account or third-party service should never be used as a fault target.
