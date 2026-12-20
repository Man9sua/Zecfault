# ZecFault

**One payment, five notifications. How many tickets did your checkout issue?**

[Open the desktop demo](https://zecfault.mndkymds.workers.dev/) | [Try Fault Lab](https://zecfault.mndkymds.workers.dev/faults) | [Connect a test store](docs/INTEGRATION_GUIDE.md)

Zcash Build Weekend 2026 · **Developer Tools & Infrastructure**

[![Open the ZecFault desktop demo — the start screen types out ZecFault and draws a red ASCII !?](docs/assets/zecfault-start.gif)](https://zecfault.mndkymds.workers.dev/)

## 1. Team

**Mansur** ([@Man9sua](https://github.com/Man9sua)) — solo developer.

I defined the product, chose the payment failure cases, directed the design and set the acceptance criteria. The original Zcash Studio tools, CLI, fixture checkouts and first fault engine were built before the event. During Build Weekend I extended that base with external REST profiles, compatibility checks, independent example stores, browser data tools and a hosted demo.

**AI assistance.** I used OpenAI Codex extensively to implement the TypeScript and Python code, build the interface, write documentation and tests, run checks and prepare the deployment. The two example checkouts are controlled test programs. The project has not had an independent security review. See [third-party credits](docs/THIRD_PARTY.md) and the [MIT license](LICENSE).

## 2. Project Description

A ticket store may receive several notifications for one Zcash payment. A retry after a wallet outage can release a second ticket even when the payment itself is valid. ZecFault helps developers find that mistake before shipping a checkout.

Fault Lab sends controlled events, reads the invoice and counts actual credits and deliveries. The timeline shows when the first incorrect decision occurred. The evidence viewer compares expected and observed values. After a fix, replay the scenario and export JSON, Markdown or JUnit XML.

| Same five notifications | Credits | Credited amount | Tickets | Verdict |
| --- | ---: | ---: | ---: | --- |
| Secure demo / Example Store A | 1 | 100,000 zat | 1 | PASS |
| Vulnerable demo / Example Store B | 5 | 500,000 zat | 5 | FAIL |

Both stores can end in `CONFIRMED`. The extra ledger entries reveal the bug. This experiment tests application-level idempotency. It cannot establish a double spend on the blockchain.

## 3. Zcash Integration

- **Checkout evidence.** The scenario engine models wallet visibility, confirmation depth, payment association, revalidation and retries. The secure example claims each output once by network, TXID, shielded pool and output index. Amounts use integer zatoshis. Fault Lab uses synthetic receipts and never transfers funds.
- **Public Testnet.** The inspector checks the Zebra network and reads transaction data with `getblockchaininfo` and `getrawtransaction`. It shows public transaction structure and flags privacy risks. A public TXID alone cannot verify a shielded recipient or amount.
- **Payment requests.** Payment Lab builds and decodes ZIP-321 requests, validates addresses with the Rust-backed Zcash address parser and generates QR codes. Anyone with a payment URI can read its memo.
- **Privacy.** Tests plant synthetic markers and inspect controlled logs and replies. The log scanner and JSON report viewer read files in the browser. Only use synthetic examples in the hosted demo. Cloudflare receives web request metadata. The public RPC provider receives live TXID queries. The hosted demo keeps reports in tab memory until reload. The local API saves a rolling, unencrypted archive under `.studio` unless `ZECFAULT_HISTORY=memory` is set.

An optional local CLI check can verify an expected incoming payment with an authorized Testnet wallet. No wallet credentials enter the web interface. See [Testnet setup](docs/TESTNET.md) and the [security model](SECURITY.md).

## 4. Installation

Use Git, **Node.js 22.12 or later in the 22.x series**, npm and a current desktop browser. The repository uses npm workspaces and includes a lockfile. Use `npm.cmd` in PowerShell if scripts are restricted.

~~~sh
git clone https://github.com/Man9sua/Zecfault.git
cd Zecfault
npm ci
~~~

The local examples need no database, wallet, funding or API key. For custom Testnet settings copy [.env.example](.env.example) to `.env` and edit it locally. Keep secrets out of version control.

## 5. Running the Project

~~~sh
npm run dev
~~~

The command starts the web UI and the Fastify API on port 3001. Open [127.0.0.1:5173](http://127.0.0.1:5173/) and press **START**. The [API reference](http://127.0.0.1:3001/docs/) is served locally.

To test independent applications, keep the first terminal open. Run each of the following commands in a separate terminal at the repository root.

~~~sh
npm run store:secure
npm run store:vulnerable
~~~

In **Integrations**, use **Add Application** to connect Example Store A (4101) and Example Store B (4102). Check each compatibility report. Run the same preset separately on both targets. The API accepts trusted loopback profiles only. Stop each process with Ctrl+C.

See the [REST guide](docs/INTEGRATION_GUIDE.md), [TypeScript adapter](docs/ADAPTER_GUIDE.md), [Python example](examples/python_store.py) and [CLI walkthrough](docs/CLI_RU.md).

## 6. Testing

1. In **Fault Lab**, select **Concurrent duplicate payment** and click **Compare checkouts**. Verify the counts in the table above. Open **Evidence viewer** and export JSON.
2. Select **RPC outage and recovery**. During the simulated outage, the secure checkout should hold the order in `UNKNOWN`. After reconciliation and replay it should issue one ticket. The vulnerable checkout issues three.
3. In **Privacy Tests**, run all eight checks on both built-in demos. Expect eight passes on secure and eight failures on vulnerable. The local REST examples support nine checks each.
4. Open [this public Testnet transaction](https://zecfault.mndkymds.workers.dev/inspect?txid=4470cfe5d98aaea412d45f0e936f2e4f8cbb9a6432a5a7c0d3212d89ad6db51a) and click **Inspect transaction**. Expect version 7 and height 4,753,050 when the provider is available. The transaction predates this demo.

~~~sh
npm run typecheck
npm run lint
npm test
npm run test:integration
npx playwright install chromium
npm run test:e2e
npm run build
npm run build:demo
~~~

The offline test suites cover 64 unit tests, 54 integration tests and 25 browser tests. Run `npm run test:live` and `npm run test:e2e:live` separately for public Testnet reads. Network or quota errors can interrupt these checks.

~~~sh
npm run cli -- doctor --json
npm run cli -- compare --scenario duplicate-payment-race --json
~~~

The comparison intentionally exits with code 1 when it catches the vulnerable checkout. See the [scenario format](docs/SCENARIO_SPEC.md), [failure policies](docs/FAULT_ENGINE.md) and [sample evidence](docs/examples/rpc-outage.json).

## 7. Project Limitations

- The browser demo simulates transport failures in memory. The local workspace starts isolated HTTP services and can exercise external test applications. Keep the local API and example stores private.
- The independent stores keep orders in memory. They support 13 of 14 presets. Process restart is unavailable for those profiles. A production merchant and durable crash recovery remain unverified.
- Public reads are Testnet only. Hosted live reads are rate limited. No funded shielded receipt, live chain reorganization or real fulfillment was tested.
- Controlled logs can miss leaks on other surfaces. File analysis is heuristic. An imported report is unauthenticated and opens for review only.
- The UI is desktop only. See [architecture](docs/ARCHITECTURE.md) for the boundaries between the two builds.

## 8. Demo

[Launch ZecFault](https://zecfault.mndkymds.workers.dev/) | [Compare checkouts](https://zecfault.mndkymds.workers.dev/faults) | [Inspect Testnet](https://zecfault.mndkymds.workers.dev/inspect) | [Run locally](https://zecfault.mndkymds.workers.dev/integrations) | [Promo](https://youtu.be/f-sdm-MISdo?si=T_Wu7sug4e7JNwuf)

For a quick review, run the first test in section 6. Use the local build to repeat it over REST against separate processes.

Pleasin' you read the instructions carefully if you're gonna use CLI

Best regards, Mansur.
