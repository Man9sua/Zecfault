# ZecFault architecture

## Browser demo

The local workspace and the hosted demo use the same scenario definitions, invariant checks and synthetic checkouts. The demo build runs the engine in a browser tab. Vite loads the [in-memory transport](../apps/web/src/demo/transport.ts) and the original Zcash WebAssembly parser. Reports record the execution environment. Browser simulation and local HTTP use different scenario preconditions, so their configuration hashes can differ. Importing a scenario selects the current runtime's preconditions.

The [Worker](../apps/worker/src/index.ts) serves the built application and exposes three read-only operations for Testnet height, a transaction and a comparison. It validates request shapes and accepts no node URL or wallet credentials. The [demo runtime](../apps/web/src/demo/runtime.ts) keeps the rest of the tools in the tab. The local workspace described below also supports test stores and loopback HTTP.

## External applications and browser data tools

[Integration guide](INTEGRATION_GUIDE.md)

The API owns the profile registry. A connection selects a configured numeric loopback port or the built-in TicketShop factory. The browser receives profile IDs, names, capabilities and test results. The fault runner reads the controlled HTTP proxy and forwards either the synthetic observation or a failure to the selected application. An independent invoice read supplies observed counts. Privacy checks allocate separate REST sessions from the same registry using CheckoutFactory. Every session has a dedicated reset scope.

The local API archives completed runs in `.studio/web-history-v1.json` unless configured for memory-only operation. Live jobs, connection checks and profile names set in the UI remain process-local. CLI reports are independent. A browser-only import validates completed JSON and renders the existing evidence components in read-only mode. A Web Worker produces masked findings from local log files. The batch inspector validates CSV, JSON or pasted IDs before sending individual public Testnet queries.

## Payment Fault Lab

The React client and Commander CLI use the same TypeScript execution code. Fastify holds recent browser jobs. The CLI stores JSON files locally, so no database or background worker is required.

~~~mermaid
sequenceDiagram
    participant R as Scenario engine
    participant C as Checkout adapter
    participant P as Loopback HTTP service
    participant I as Invariant engine
    R->>C: Create isolated invoice
    R->>P: Activate wallet outage
    R->>C: Deliver notification with a read callback
    C->>P: Read index and wallet evidence
    P-->>C: HTTP 503 on wallet read
    R->>I: Compare provider result to invoice and ledger
    R->>P: Clear fault
    R->>C: Reconcile using a new read
    C->>P: Read evidence
    P-->>C: Synthetic Sapling receipt
    R->>I: Check settlement, replay and privacy
    R->>P: Close listener
    R->>C: Reset isolated state
~~~

| Boundary | Responsibility |
| --- | --- |
| `packages/fault-engine` and `apps/fault-proxy` | Validate target and parameter combinations, schedule deterministic jitter and serve local HTTP responses with per-request controls. |
| `packages/scenario-engine` | Validate JSON, normalize and hash configuration, run ordered steps, issue concurrent deliveries, track deadlines and cancellation, record typed observations and clean up. |
| `packages/payment-adapters` | Define capabilities, a one-read provider contract and an allowlisted state schema. The runner clones each read before returning it to the adapter. |
| `apps/demo-checkout` and `packages/recovery-engine` | Apply receipt validation and the posting policy through the original checkout. The state projection distinguishes invoice, payment, ledger and irreversible fulfillment. |
| `packages/invariant-engine` | Independently compare successive responses with the provider trace, required payment, exact zatoshis and depth. Reuse the privacy runner's marker scanner. |
| `packages/evidence-engine` | Render the retained outcome and transitions as terminal text, Markdown, JUnit XML and JSON. The timeline endpoint also serves event arrays independently. |

Each comparison creates separate checkout instances, receipt journals, abort scopes and local ports. Only validated input and cancellation are shared. An API job can complete with a failed checkout. A run-level error indicates execution or cleanup problems. See [policy and limits](FAULT_ENGINE.md) and the [scenario schema](SCENARIO_SPEC.md).

## Preserved Studio paths

Studio has three independent execution paths. A public inspection queries a Testnet node, the checkout suite exercises isolated application behavior, and a separate CLI command can consult an authorized local wallet. Only the wallet path can examine incoming shielded output details for an actual transaction.

~~~mermaid
flowchart LR
    Browser[React browser] -->|local HTTP| API[Fastify]
    CLI[Commander CLI] --> Lab[ZIP-321 tools]
    API --> Lab
    Lab --> Parser[Address WASM and exact amounts]
    API --> Inspector[Transaction inspector]
    CLI --> Inspector
    Inspector -->|LIVE| Adapter[Zcash adapter]
    Adapter -->|read-only JSON-RPC| Node[Configured Testnet node]
    Inspector -->|FIXTURE| Fixtures[Synthetic structures]
    Inspector --> Privacy[Privacy engine]
    API --> Runner[Test runner]
    CLI --> Runner
    Runner --> Checkout[In-process checkout adapter]
    Runner --> REST[Scoped REST checkout]
    REST --> Store[Independent local test process]
    Runner --> Reports[Sanitized results and reports]
    CLI -->|verify only| Wallet[Local wallet RPC]
~~~

## Module boundaries

| Path | Responsibility |
| --- | --- |
| `apps/web` | React Router pages, TanStack Query requests, form state, local QR generation and downloads. Vite proxies API and documentation requests during development. |
| `apps/api` | Fastify routes, schema validation, OpenAPI, request policy, bounded run registry and local archive. |
| `apps/demo-checkout` | Secure and deliberately vulnerable checkout behavior, including isolated invoices, captures and credit claims. |
| `packages/shared` | Domain types, shared validation, public errors, network selection and example inputs. |
| `packages/core` | Loads the Rust address parser through WebAssembly and converts decimal amounts into integer zatoshis. |
| `packages/payment-uri` | Groups indexed ZIP-321 parameters, validates encodings and recipients, and returns decoded payment fields and warnings. |
| `packages/zcash-adapter` | RPC transport, chain checks, typed transaction mapping and optional authorized wallet evaluation. |
| `packages/transaction-inspector` | Selects a data source, analyzes one transaction or compares two on the same source. |
| `packages/privacy-engine` | Deterministic classification, public evidence, recommendations and scope limitations. |
| `packages/test-runner` | Checkout contract, fixture scenarios, checks, progress, result aggregation and export formats. |
| `packages/cli` | Calls domain modules directly. CLI runs are independent of API run history. |

## Public transaction inspection

1. The caller supplies a 64-character hexadecimal TXID and selects a source. Live inspection is the default. Fixture mode accepts only known synthetic IDs.
2. For a live request the adapter calls `getblockchaininfo` and requires chain `test`. Concurrent operations may share an in-flight status check. The adapter then requests `getrawtransaction` with verbosity 1. The node performs transaction decoding.
3. The adapter validates the returned fields, matches the TXID, checks available raw byte lengths and normalizes transparent outpoints, scripts, integer values and shielded bundle summaries. It keeps coinbase issuance separate from ordinary input outpoints. It uses the node's confirmation count when available and can derive depth from a mined height and tip. Unknown or orphaned states remain explicit.
4. The privacy engine recognizes transparent-only, shielded-only, mixed and unknown structures. It reports net Sapling, Orchard and Ironwood balances separately. Padding, change and fees limit interpretation. A public balance cannot reveal an individual hidden note. Legacy JoinSplits and unsupported structures receive conservative classification.
5. Comparison runs both inspections and lists differences in selected public fields. The two responses may reflect different instants if the chain changes.

The RPC client allows one retry for selected transient read failures. Each attempt has a deadline and a 16 MiB response cap. Authentication and quota errors surface directly. A failed live query returns an error with `UNAVAILABLE`. Only an explicit fixture selection invokes synthetic inspector data. No local database or blockchain index is required.

## Payment requests and authorized verification

Payment generation validates each recipient and amount before assembling the URI. The generator passes its output back through the parser so both interfaces use the same rules. Indexed payments can have sparse indices. Each index must resolve to one address. ZEC amounts use decimal strings and BigInt arithmetic. Memo bytes use unpadded base64url. Network and address compatibility checks run locally. Labels, messages and memos may be visible to everyone who receives the URI. No payment is initiated.

The CLI `verify` command uses a separate loopback RPC client. It checks the wallet node's network, reads `z_viewtransaction` and requests confirmation details for the same TXID from the same service. The caller supplies the expected address, amount, pool, zero-based index and confirmation threshold. An unambiguous Sapling output or Orchard action must identify a matching incoming payment. Exact address string matching may reject alternative representations of the same receiver. Unavailable wallet evidence can produce `SKIP`. Invalid responses and configuration errors cannot yield a successful check.

There is no wallet HTTP route. The demo never receives wallet credentials, wallet RPC data or authorization to spend. See [the threat model](../SECURITY.md) for the trust placed in the wallet and provider.

## Checkout contract and evidence

The [checkout contract](../packages/test-runner/src/contract.ts) is an in-process TypeScript interface. A trusted factory receives a confirmation threshold and, for the exposure check, a synthetic marker. It produces independent checkout instances with four operations.

| Operation | Observable evidence |
| --- | --- |
| `create(input)` | Acceptance decision and an invoice ID for successful creation |
| `status(id)` | Current state, credit count and credited zatoshis |
| `submit(id, evidence)` | Decision after supplied fixture evidence or explicit unavailability |
| `capture()` | Controlled logs and responses for correlation and marker inspection |

The application label is report metadata. The checks inspect decisions, actual credit totals, state transitions and correlated captures. They use deterministic transaction structures and synthetic wallet receipts. A receipt includes a TXID, Sapling output index, recipient and integer amount. These records permit reproducible policy tests only. They carry no cryptographic authority.

The secure demo requires a Testnet Sapling receiver for its simulated Sapling receipts. It rejects mixed or transparent structures, coinbase, mismatched receipts and invalid amounts. An eligible output below the threshold moves the invoice to `PENDING`. At the threshold the checkout claims the tuple of network, normalized TXID, pool and output index, then credits the invoice once. Exact evidence can also confirm a new invoice immediately. Unconfirmed invoices expire after 15 minutes, evaluated on access. Each instance owns its state in memory. The vulnerable demo intentionally violates these policies and remains isolated from external systems.

For leak checks the trusted adapter confirms marker injection through a callback. The runner snapshots direct replies before schema parsing and checks them alongside both captured surfaces. It retains only observations and counts. Missing marker confirmation or missing correlated captures yield an error.

## Run lifecycle and reports

The API starts a selected suite asynchronously and returns its ID. The browser polls for completed checks. A cancellation request skips remaining checks cooperatively. A five-second per-check deadline bounds how long the runner waits for an asynchronous result. Custom adapters remain responsible for terminating their own work. Missing required observations or adapter failures yield errors. A failed observation is distinct from a missing one.

The API keeps up to 50 runs and permits four active suites. Starting another run at capacity evicts an inactive entry. A restart discards the registry. Exporters use the structured result model, which includes sanitized evidence, remediation and source limitations. The CLI can run a fresh suite and print or save terminal, JSON, Markdown or JUnit output. Check results describe fixture execution. Independent live smoke tests cover public Testnet inspection.
