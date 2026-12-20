# Fault injection and recovery

## What is real

Each target runs a Node HTTP server on an ephemeral loopback port. An application calls its supplied provider. The provider performs an indexer GET and, if that succeeds, a wallet GET. Each request uses a fresh path and run-local token. The server selects the response from an internal test fixture. No outbound forwarding or public fault API exists on that listener.

The transport delay, socket close, timeout, invalid response and HTTP status are real. The responses model a Testnet application provider. They do not implement a full node or wallet protocol. The scriptable event dispatcher controls delivery independently of transport. Chain and receipt changes are synthetic. See [proxy code](../apps/fault-proxy/src/index.ts) and [transport integration test](../tests/integration/proxy.test.ts).

## Configuration

Every activation uses a `type` and `target`. The only optional keys are the required parameter for a particular type. Example activation step follows.

~~~json
{"action":"activate","fault":{"type":"jitter","target":"indexer","delayMs":250}}
~~~

| Types | Target | Implementation |
| --- | --- | --- |
| latency, jitter | indexer or wallet-rpc | Require delayMs 1–2000. Fixed wait or seeded integer from 1 through the configured limit, using the per-run read counter. |
| timeout | indexer or wallet-rpc | Withhold the response until the client aborts at 160 ms. Normal request deadline is 3000 ms. |
| disconnect | indexer or wallet-rpc | Destroy the server side of the connection. |
| outage, http-503 | indexer or wallet-rpc | Return HTTP 503 while active. Both use the same transport behavior. Clear restores service. |
| malformed | indexer or wallet-rpc | Return truncated JSON and observe a parsing failure. |
| duplicate, concurrent | events | Require count 2–10. Deliver the same output sequentially or launch independent reads in parallel. |
| delay | events | Hold the notification for delayMs 1–2000 before delivery. |
| missing, replay | events | Suppress delivery entirely or repeat a captured packet within this run. |
| out-of-order, lost-response | events | Send an older shallow notification after a newer one, or withhold the application reply from the dispatcher and retry. |
| stale-height, regression, removed | chain | Simulate tip 99 below the inclusion height, one confirmation, or removal from the local canonical history. |
| delayed-index | indexer | Keep chain knowledge while withholding indexed receipt visibility. |
| stale-scan, missing-receipt | wallet | Report scan height 99 below the payment block or omit authorized output details. |
| wrong-invoice, wrong-recipient, wrong-amount, wrong-memo, wrong-network | wallet | Change an association field in the synthetic packet. A network mismatch never contacts Mainnet. |

**Removal and cancellation.** A scheduled clear affects subsequent reads. Each request captures its fault before transmission. Cancellation aborts waits and HTTP requests. A finally path clears faults, closes all local connections and calls the adapter reset with a separate budget of one second for demos and 3.2 seconds for connected targets. Progress counts completed steps across targets. Execution duration includes cleanup. Timings use a monotonic clock for elapsed milliseconds and ISO timestamps for trace correlation.

## Settlement policy

A fresh instance checks the network, matching transaction and receipt, Sapling pool, index bounds, recipient, memo, invoice reference, exact amount, visibility and confirmation depth. The original checkout claims an output by network, TXID, pool and output index in a synchronous critical section. No asynchronous work occurs between checking and claiming. The split-payment path reserves each distinct portion and posts the full 100000 zat only when the sum is exact. No floating point coin conversions enter the ledger.

A provider error produces UNKNOWN. An indexer or wallet that is behind leaves the invoice pending. An older sequence cannot regress the state. A new observation with falling confirmations or removal after settlement requires revalidation. The posting remains recorded as HELD and previously issued fulfillment remains counted. Reconciliation restores POSTED after a matching receipt reaches the required depth. Reusing the same claim creates no additional delivery. A restart recreates the checkout from in-memory records within a single process. Power-loss durability and a real order system are outside the test.

The negative control trusts unverified notifications, can issue credits during an outage and exposes synthetic markers in controlled outputs. Both modes receive the same schedule. The evaluator reads states and cloned evidence independently of the target label.

## Interpreting evidence

Observations distinguish broadcast preparation, blockchain visibility, inclusion, indexing, wallet discovery, merchant verification, invoice confirmation and fulfillment. A missing value stays null. FIXTURE denotes controlled chain and receipt observations. MOCK denotes local checkout, service and dispatcher activity. UNAVAILABLE denotes absent evidence or failed access. LIVE_TESTNET applies to separate public inspection only. Legacy interfaces retain the pair `source=LIVE` and `network=testnet`.

Recovery time measures the interval from clearing a relevant fault to a consistent confirmed snapshot with one posting and fulfillment. The report retains the last measured interval. A missing measurement is null. It excludes the outage itself. It does not estimate network performance.

| Reorganization evidence level | Availability |
| --- | --- |
| FIXTURE_SIMULATION | Implemented. A scripted change reaches the application through local HTTP. |
| DARKSIDE_SIMULATION | Reserved for a future controlled light-wallet history and verified wallet reads. No such service was available. |
| REAL_REGTEST_REORG | Reserved for a verified competing chain on an isolated consensus network with REAL_REGTEST observations. No such network was available. |

The [ObservationProvider contract](../packages/payment-adapters/src/index.ts) preserves a separate future integration boundary. Scenario JSON cannot choose a stronger evidence level. No current lab path upgrades a fixture to a live claim.
