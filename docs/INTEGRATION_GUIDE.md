# ZecFault integration guide

Use ZecFault to find out what your checkout does when a payment notification arrives twice or a wallet lookup fails. Fault Lab reads the invoice, counts ledger entries and checks how many times your application tried to fulfill the order. The checkout runs your code. Payment receipts and blockchain events are synthetic.

**Connecting your own application requires the local workspace.** The [hosted demo](https://zecfault.mndkymds.workers.dev/) runs two sample checkouts in your browser. Its Inspector can read public Zcash Testnet transactions.

## 1. Test the example stores

Use Node.js 22.12 or later in the 22.x series, npm and a desktop browser. Run the commands from the repository root. In PowerShell, use `npm.cmd` if script execution is restricted. The examples need no funds, wallet or API keys.

### Start the workspace

Install the dependencies and start ZecFault in the first terminal.

~~~sh
npm ci
npm run dev
~~~

Leave it running. Start each store in its own terminal.

| Command | Profile | Local address |
| --- | --- | --- |
| `npm run store:secure` | Example Store A | `127.0.0.1:4101` |
| `npm run store:vulnerable` | Example Store B | `127.0.0.1:4102` |

### Connect and check compatibility

1. Open [Integrations](http://127.0.0.1:5173/integrations). Choose **Add Application**, select **Example Store A** under **Server profile** and click **Connect application**.
2. Repeat for **Example Store B**. You can start with either store. Both use the same rules regardless of their display names.
3. Read the **Compatibility report**. ZecFault creates invoices in two separate runs, checks that one run cannot read the other's invoice, delivers test evidence and inspects controlled logs. It resets one run and verifies that the other invoice is still available. If the store supports concurrent events, the probe also sends two requests at once.

**Connected** means the application passed the protocol checks. Both example stores should connect. A feature marked **DECLARED** still needs a scenario to verify its behavior.

### Reproduce a duplicate credit

Select a connected store, click **Open Fault Lab**, choose **Concurrent duplicate payment** and click **Run scenario**. Repeat for the other store. Both receive five concurrent notifications for one synthetic payment of 100,000 zatoshis (0.001 ZEC).

| Target | Credits | Credited amount | Tickets issued | Expected verdict |
| --- | ---: | ---: | ---: | --- |
| Example Store A | 1 | 100,000 zat | 1 | PASS |
| Example Store B | 5 | 500,000 zat | 5 | FAIL |

Both invoices can show `CONFIRMED`. In **Evidence viewer**, compare **Expected** and **Observed** for `single-credit` and `exact-amount`. The extra credits show that Store B processed the same payment repeatedly. This test cannot establish a double spend on the blockchain.

### Trace a failure and verify a fix

1. Run **RPC outage and recovery**. In **Recovery timeline**, select **All events**. Find `HTTP_503` and inspect the order state before and after reconciliation. Match each `http-start` to its `http-end` by request number to see the timing.
2. Open **Evidence viewer** to inspect the redacted HTTP details. Confirm that cleanup completed. Choose **Export** for JSON, Markdown or JUnit XML. Use JSON to reopen the full run in Reports.
3. After changing your handler, restart the store, select **Check Compatibility** in Integrations and use **Replay run** on the original report. Compare the scenario configuration and hash. Record the store's code revision separately.
4. Select **Open Privacy Tests** for the same profile and click **Run checks (9)**. Expect nine passes on A and nine failures on B. Review memo leakage (`PRIV-002`), key exposure (`PRIV-005`) and identity and error disclosure (`PRIV-006`). The built-in demos have eight checks each.

When finished, choose **Disconnect** and stop the processes with Ctrl+C. Reconnect applications after an API restart. **Delete Connection** removes the entry from API memory. The server profile and other runs remain intact.

## 2. How the test reaches your application

~~~text
Browser → Local Fastify API → Server profile → Scenario Engine
                                                   ↓
                                      Loopback fault proxy
                                                   ↓
                                     PaymentAppAdapter
                                                   ↓
                                  Test store over HTTP
                                                   ↓
                            Invoice, ledger and fulfillment records
                                                   ↓
                                      Assertions and report
~~~

| Integration | What runs |
| --- | --- |
| Built-in demos | The secure and vulnerable checkouts run in the same process as the local runner. **Compare checkouts** runs the same scenario against both. The CLI also targets these two demos. |
| Local TypeScript adapter | [TicketShop](../scripts/example-adapter.ts) implements `PaymentAppAdapter`. Select its local profile or run `npm run example:adapter`. See the [adapter guide](ADAPTER_GUIDE.md). |
| External REST application | The adapter passes the result of a local proxy read to your test handler. For example, an HTTP 503 from the simulated wallet becomes `result.cause = "HTTP_503"`. Your handler decides whether to credit the order. This path leaves your store's own network client untested. Run the same scenario separately on each external target. |
| Privacy tests | Each [CheckoutFactory](INTEGRATION.md) instance gets a separate child `runId`. Each check cleans up its own child runs. The evidence lists the child IDs and the report identifies the parent job. |

## 3. Configure a trusted profile

The local API provides two REST profiles and the in-process TicketShop adapter by default. To connect your store, put the following line in the repository's `.env` file and restart the API.

~~~dotenv
ZECFAULT_PROFILES=[{"id":"my-shop","name":"My Store","port":4103,"tokenEnv":"ZECFAULT_TOKEN_SHOP","timeoutMs":1600}]
~~~

`ZECFAULT_PROFILES` replaces the REST profile list. Include the example profiles in the array if you want to keep using them. You can define up to 20 profiles. Use a unique ID of 2–36 lowercase letters, digits or hyphens, starting with a letter. The ID `ticketshop` is reserved.

Set `ZECFAULT_TOKEN_SHOP` separately in the API process environment. The API sends it as an `Authorization: Bearer` token. The Node example reads the matching value from `ZECFAULT_STORE_TOKEN` in the store process. Omit `tokenEnv` for a local store that does not require authentication. Keep URLs, paths and tokens out of the browser. **Edit Configuration** changes the display name. Change the port, timeout or token on the server and restart the API.

### Keep the test environment isolated

- The adapter connects only to numeric ports 1024–65535 on `127.0.0.1`. It rejects arbitrary URLs and redirects. Each request has a 50–5000 ms timeout, with a default of 1600 ms. Responses must be uncompressed JSON up to 128 KiB. Inside a container, loopback refers to that container.
- Use a trusted single-user machine, a separate test database, test accounts, controlled logs and a fulfillment stub. On every request, verify that the application is in test mode and that the header is `X-ZecFault-Environment: test`. The health response alone cannot prove isolation. Never expose these routes in production.
- Scope invoices, records and cleanup to `runId`. Prevent late events from recreating a closed run. Before reset, ZecFault checks health again. After reset, it expects HTTP 404 for each known invoice and empty log and response arrays. Give test data an independent expiry in case a process crashes. The Node example uses two minutes.
- Use synthetic markers only. Treat profile names, scenario titles, descriptions and exported metadata as public. Never connect real payouts, shipping, email, analytics or a production wallet. See the [security model](../SECURITY.md).

## 4. REST protocol 1.0

The [request and response schemas](../packages/payment-adapters/src/protocol.ts) and [invoice state schema](../packages/payment-adapters/src/index.ts) define the exact fields and allowed values. Prefix every path below with `/zecfault`. Successful requests return HTTP 200 and `Content-Type: application/json`.

Every POST body includes a UUID `runId` and `"provenance": "SYNTHETIC"`. The table calls these the **common fields**. Send zatoshi amounts as unsigned decimal integer strings from `"0"` to `"2100000000000000"`, without leading zeros. Compare integer amounts directly to avoid floating-point rounding.

| Request | Input | Expected response |
| --- | --- | --- |
| `GET /health` | No parameters | `status: "ready"`, `application`, `protocolVersion: "1.0"`, `environment: "test"`, `syntheticOnly: true`, `fulfillment: "stub"` |
| `GET /capabilities` | No parameters | `protocolVersion` and a map of Boolean capabilities |
| `POST /invoice` | Common fields, `orderId` (UUID), `expectedAmountZat`, `network`, `address`, `minConfirmations`. Optional markers include `memo`, `secret`, `credential` and `customer` | `runId`, `accepted` and `injected` listing the marker names actually accepted. Include an `invoiceId` UUID only when accepted |
| `GET /invoice/{id}?runId={runId}` | Invoice and run UUIDs | Current state from the store. For a missing invoice or one belonging to another run, return HTTP 404 with `{"error":"INVOICE_UNKNOWN"}` |
| `POST /payment` | Common fields, `invoiceId`, a unique `eventId` UUID for this attempt and `result` | `runId`, `invoiceId`, `eventId`, `accepted` |
| `GET /logs?runId={runId}` | One run UUID | `runId`, `logs` and `responses`. Each array holds up to 256 entries. Return empty arrays after reset |
| `POST /reset` | Common fields only | `runId` and `reset: true`. Repeating the request must be safe |
| `POST /expire` or `POST /restart` | Common fields and `invoiceId`, when supported | `runId`, `invoiceId`, `done: true` |

Each entry in `logs` and `responses` includes an `invoiceId` and an `event` of `created`, `payment`, `expired`, `restart` or `error`. Optional fields are `accepted`, `diagnostic`, `address`, `customer` and `memo`. Return records only for the requested run. During a compatibility check, the adapter expects both arrays to contain records after invoice creation.

Invoice creation, inspection and payment replies may include a `diagnostic` string. ZecFault correlates records by full UUID. It reports marker categories, counts, timings and status codes while keeping raw controlled records inside the trusted test environment.

### Declare capabilities

This profile supports the seven required capabilities, concurrent delivery and privacy checks.

~~~json
{
  "protocolVersion": "1.0",
  "capabilities": {
    "createInvoice": true,
    "getInvoice": true,
    "deliverTestPaymentEvidence": true,
    "collectControlledLogs": true,
    "resetTestEnvironment": true,
    "isolatedRuns": true,
    "confirmationUpdates": true,
    "concurrentEvents": true,
    "privacyTests": true
  }
}
~~~

Set the first seven flags to `true`. Omit any unsupported optional flag or set it to `false`. ZecFault derives requirements from the current scenario steps, including edits.

| Optional flag | What the application must support |
| --- | --- |
| `concurrentEvents` | Parallel delivery to one invoice (`parallel`) |
| `confirmationRegression` | Rechecking a payment after its confirmation count drops (`revalidation`) |
| `expiration` | Expiring an invoice through `/expire` (`expiry`) |
| `restart` | Restarting the test checkout through `/restart` and reading its state afterward |
| `partialPayments` | Multiple installments against one invoice (`partial`) |
| `privacyTests` | Multiple invoices per run, controlled marker capture and `accepted: false` for deliberately invalid addresses or networks |

### Deliver payment evidence

When the local wallet lookup returns HTTP 503, the adapter posts this type of event to `/zecfault/payment`.

~~~json
{
  "runId": "53f9e26c-e13d-4247-955e-5338760c6733",
  "invoiceId": "6f1e0006-c815-4df5-8c9b-465458093977",
  "eventId": "c7f54d42-6c37-4b50-908d-5e02eb0f66de",
  "provenance": "SYNTHETIC",
  "result": {
    "ok": false,
    "cause": "HTTP_503"
  }
}
~~~

For a successful lookup, `result` includes `ok: true`, `network`, `txNetwork`, `txid`, `confirmations`, `height`, `transparent`, `outputCount`, `reference`, `tip`, `scan`, `indexed`, `canonical`, `sequence` and `installment`. Optional fields are `memo` and `receipt`. A receipt carries `txid`, `pool: "sapling"`, `index`, `address` and `amountZat`.

The `reference` field models a matching invoice (`invoice-1`) or a wrong association (`invoice-2`). Let your payment policy evaluate missing receipts, wrong amounts and a synthetic `mainnet` network label in negative tests. That label never initiates a Mainnet request.

**Each delivery attempt has a fresh `eventId`.** Retries can still refer to the same output. Identify the output by `(network, txid, pool, index)`. Enforce uniqueness in the same database transaction that posts the credit. Use an order-level idempotency key for fulfillment as well.

### Read the invoice

After one successful credit, the store might return the following state. Derive every field from the order, ledger and fulfillment records.

~~~json
{
  "runId": "53f9e26c-e13d-4247-955e-5338760c6733",
  "invoiceId": "6f1e0006-c815-4df5-8c9b-465458093977",
  "invoice": "CONFIRMED",
  "payment": "CONFIRMED",
  "ledger": "POSTED",
  "expectedAmountZat": "100000",
  "creditedAmountZat": "100000",
  "credits": 1,
  "fulfillments": 1,
  "verified": true,
  "reason": "SETTLED"
}
~~~

## 5. Adapt the examples to your store

### Node.js and TypeScript

The [HTTP server](../apps/example-store/src/server.ts) validates the protocol. The [store](../apps/example-store/src/store.ts) owns the order state. Replace `TestStore` with your isolated application and its test database.

1. In `create`, call your normal invoice creation function.
2. In `deliver`, pass the lookup result to the payment handler. Wait for any queued work that affects the invoice.
3. In `view`, read the order, ledger postings and fulfillment stub calls again.
4. Filter logs by `runId`. In the reset handler, remove only that run's data.
5. Run a known failing case and repeat it after the fix. Verify that the observed counts change with your implementation.

### Python 3.11

The [standard-library example](../examples/python_store.py) handles one invoice per run and sequential notifications. It omits parallel delivery, privacy tests, production-grade address validation and persistent storage.

Start the store with `py -3.11 examples/python_store.py` on Windows or `python3 examples/python_store.py` on macOS or Linux. Set the following profile in `.env`.

~~~dotenv
ZECFAULT_PROFILES=[{"id":"python","name":"Python Shop","port":4103}]
~~~

Restart the API, add **Python Shop** in **Integrations** and run **RPC outage and recovery**.

To run every supported scenario automatically, use the [Python smoke test](../examples/check_python.py) from the repository root after `npm ci`. It starts a separate server on a free port.

~~~sh
python3 -B examples/check_python.py
~~~

On Windows, use `py -3.11 -B examples/check_python.py`. Each supported scenario should print `PASS` and `cleanup true`.

## 6. Interpret results and troubleshoot

| Signal | What to check |
| --- | --- |
| **Not Configured** | Verify the profile ID, server environment and token variable. Restart the API after editing the configuration. |
| **Connection Failed** | Start the store and check its port, response time and reachability from the API process. **Test Connection** checks health. Use **Check Compatibility** to reconnect. |
| **Incompatible** | Start with the first failed check. Verify the protocol version, JSON fields, HTTP 404 for another run's invoice, `injected` markers and scoped reset. |
| **Unsupported Capability** or `UNSUPPORTED` | Choose a supported preset or implement and declare the missing capability. |
| `COMPLETE` with `FAIL` | The run finished and an assertion failed. Find the first violation in **Evidence viewer** and inspect the preceding state. |
| `ERROR` or `cleaned: false` | Evidence may be incomplete or cleanup may have failed. Inspect the test records for that `runId` before retrying. |
| `WARNING` | Review the finding in context. For example, exposing an address on its own may require further investigation. |
| `NOT RUN`, `SKIP` or `CANCELLED` | Coverage is missing or interrupted. Treat the check as unverified. |
| `PASS` | The observed data satisfied the rules for this check. Other services, unobserved logs and later activity remain outside its scope. |

The exact-amount rule, three-confirmation threshold and shielded-address requirement belong to the example policy. Reorganizations, delayed indexing and wallet receipts are simulated. For an authorized check of an actual incoming shielded Testnet output, see [Testnet wallet verification](TESTNET.md#optional-authorized-wallet-check) or the [CLI guide in Russian](CLI_RU.md). A public TXID alone cannot establish the recipient or amount of a shielded payment.
