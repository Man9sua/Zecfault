# ZecFault security model

## Public browser demo

The Worker serves static assets from `apps/web/dist-demo`. Its API accepts only a Testnet height read, a single transaction lookup or comparison of two TXIDs. Live requests go to a fixed public provider. The Worker uses an IP-based Cloudflare rate limit of 20 live requests per minute per location. Provider quotas can still interrupt reads. Cloudflare handles client IP addresses and request metadata. A provider can correlate live queries.

The browser demo runs checkout code in the tab using simulated transport. It has no access to the native HTTP proxy, local report archive, store registration or wallet. Imported files, synthetic scenarios and payment request inputs are processed in the tab. Scenario drafts and preferences may persist in the browser. Use synthetic data on the public site and close the tab after exporting reports. Keep private logs, real payment requests and wallet material on a trusted machine.

The following deployment and loopback restrictions cover the separate local workspace.

## External profiles

The [integration guide](docs/INTEGRATION_GUIDE.md) specifies the local REST boundary. Only explicit numeric loopback ports from server profiles are used. Scope tokens to a test application. A health assertion and the scoped reset probe cannot establish that a third party actually isolated its infrastructure. Use disposable test data, stub every outgoing side effect and enforce the test guard on the application server. Protect access to this workstation. Each local process with API access can use connected profiles. A disconnect blocks new jobs and leaves ongoing cleanup intact.

## Files and local storage

The server persists the last 12 completed fault runs and 50 privacy reports in a private `.studio/web-history-v1.json` file. This includes scenario metadata, application names, timings and generated run IDs. The archive is plaintext. Protect the local account and backups. A single process should own the archive. If storage is invalid or unwritable the UI warns and the API keeps new results in memory. Use `ZECFAULT_HISTORY=memory` before starting the server to disable that archive. Existing files are left in place.

Log files are scanned by a browser worker. Exported matches contain fixed masks and locations. CLI JSON imports are viewed locally and the IMPORTED label identifies unverified content. Only import files you intend to read on screen. Batch input is parsed on the browser before lookup. Starting the queue sends TXIDs to the server and provider, which can associate them with each other and the server IP.

## Fault Lab boundaries

Use a private single-user workstation. Fault Lab is a local test harness with an intentionally unsafe checkout. The CLI selects the two demos. The web API can also run TicketShop and trusted local REST applications after a compatibility probe. A custom adapter is trusted TypeScript code loaded by the developer in a separate program. JSON cannot select a module, executable, RPC method, URL, shell command, port or provider. Keep custom adapters isolated and use test identities without authority over actual orders or money.

Each checkout gets an ephemeral 127.0.0.1 HTTP service. An in-memory token and a single-use random request path gate the preselected fixture response. The service accepts no upstream destination and has no public controls. The public Testnet provider and wallet client are outside this path. A wrong-network step changes a fixture field only.

* Strict schemas restrict step order, fault combinations, delay, fan-out, total notifications, timeout and metadata. The API permits two active jobs and retains twelve recent fault runs. A target gets up to 15 seconds plus cleanup. Cancellation clears the active fault, closes connections and attempts a reset. Check `cleaned` before trusting a result.
* Native fault routes check the socket peer as well as Host and browser Origin. Forwarding headers give no permission. A container uses the private bridge and loopback port publication. Any other process or container with direct access may call the unauthenticated API. Never enable `STUDIO_CONTAINER` on a host process or expose these ports through a tunnel.
* Markers for memo, credential and secret probes are synthetic and ephemeral. Reports use validated state fields, fixed error codes and marker match locations. Raw captures and exception messages stay in process. Scenario IDs, titles and descriptions are **public report fields**. The syntax filters cannot recognize every secret. Never include personal or wallet data. Saved configurations stay in browser local storage until removed. CLI reports persist under `.studio/runs` and user-selected export paths. Protect local accounts, file permissions and backups.
* Scenario hashes identify normalized inputs. They do not authenticate reports. The adapter can misrepresent its own state or omit capture surfaces. A time limit cannot preempt blocking code inside a trusted adapter. Synthetic idempotency uses a single process and a per-run journal. Production accounting requires durable transactions and a separately auditable fulfillment system.

## Supporting Studio tools

Run Studio on a trusted, single-user workstation. Use synthetic checkout data and public Testnet transactions you are comfortable linking to your IP address. Treat a payment URI, wallet receipt file and viewing key as confidential. Never provide a spending key, seed phrase or viewing key to Studio.

## Trust boundaries

Studio trusts the local operator, installed dependencies, selected RPC services and any checkout adapter compiled into the project. A compromised workstation, malicious dependency or dishonest provider can defeat checks. The browser, request bodies, checkout responses and node data can all carry unexpected inputs.

The local API has **no authentication**. Anyone who can reach it can list reports, use provider quota, run checks or cancel a run. A run ID provides correlation only. The demo checkout has no independent network listener. Its vulnerable mode intentionally mishandles synthetic secrets, memos, validation and credits. Keep both modes isolated from real accounts, production logs and payment systems.

## Controls and remaining risks

| Exposure | What Studio does | What the operator must protect |
| --- | --- | --- |
| Spending and viewing authority | Studio has no signing, sending, seed import or key management operation. The optional CLI wallet check uses a local RPC interface. | Keep wallet keys inside the wallet. Use a dedicated Testnet wallet and restrict its RPC capabilities. Even a read-only view may reveal transaction history. |
| Secrets and credentials | The provider key travels in a request header. Local wallet RPC uses HTTP Basic authentication on a loopback address. The web API exposes no wallet method. | Limit secrets to the process that needs them. Protect environment files and backup copies. Never set a secret in a frontend environment variable or include it in a URL. Rotate credentials after exposure. |
| Memos and labels | ZIP-321 generation and decoding run on the local backend. Validation can return warnings without echoing the request. QR rendering happens in the browser. | Base64url gives no confidentiality. Generation, decoding, downloads, QR images and clipboard entries can contain the full request. Use synthetic text. Avoid shell arguments for private data and use CLI file input in a private directory. |
| Logging and export | API request completion logs use route templates, generated request IDs, methods and response status. The runner emits selected checks, counts and observations. Captured payloads and arbitrary adapter exceptions stay out of its reports. | Other layers may record paths, terminal output or request bodies. Disable sensitive proxy and tracing logs. Protect report files and review what custom adapters collect. |
| Server-side requests and command injection | Test targets are fixed in code. HTTP clients cannot select a remote URL, RPC method, executable or script. The node client rejects redirects and URL credentials. Remote node traffic requires HTTPS. | Configure only trusted destinations. Changing the configured endpoint can send the configured provider key to that destination. Treat new adapters as trusted code with full process privileges. |
| Resource abuse and malformed data | Fastify uses request limits, explicit browser origins, host checks and Zod schemas. The RPC client limits response size and attempts. The runner caps active runs and retained results. | Limits apply within a process. They do not protect against hostile local software, synchronous CPU exhaustion or a compromised RPC provider. |
| Cross-network errors | Live access checks the node's Testnet chain identifier. Address checks validate the encoding and expected network. Offline payment tools support explicit network selection. | Confirm the intended network and recipient with the wallet before using a request. A valid address string cannot establish ownership or wallet support. |
| Replay and incorrect amounts | The secure demo checks exact integer amounts and claims a network, TXID, pool and output index once per instance. | A real service needs a durable unique constraint, transactional ledger posting, reorganization handling and reconciliation. Restarting Studio clears in-memory claims. |
| Incorrect chain interpretation | The inspector checks decoded fields, requested TXID and available byte lengths before displaying them. Legacy or unsupported structures can yield incomplete analysis. | The configured node supplies the decoded transaction and chain status. Studio does not independently verify consensus, proofs, the raw transaction digest or inclusion. Confirm important results on an independent trusted node. |

### Wallet and metadata exposure

The default public RPC provider can associate your server IP, query times, TXIDs and any API account. Comparison can link two lookups. Prefer your own indexed Testnet node for sensitive work. HTTP loopback traffic relies on host isolation. A local malicious service or leaked wallet RPC password can expose even more information than Studio displays.

The optional CLI receipt check reads wallet data in process memory and returns a summary. It requires an incoming output that matches the supplied address, amount and index plus sufficient confirmations. A match stands only for that observation. It establishes neither unique invoice allocation nor future settlement. Wallet responses may contain other private fields before validation. There is no secure memory erasure guarantee.

### Scope of privacy checks

The memo and secret tests look for unique synthetic markers in correlated application responses and controlled logs. They cover direct and selected base64 encodings. They may miss fragmented, transformed, delayed or third-party disclosures. They cannot establish that the adapter captured every relevant surface. A perfect pass count covers only the exercised inputs and policies. No test measures anonymity or certifies security.

### Deployment and dependencies

* Keep the API and Vite on loopback. Compose publishes ports on 127.0.0.1. The API listens on all interfaces inside its container, so isolate the container network too. Keep `STUDIO_CONTAINER` unset in native local runs.
* Do not expose this configuration publicly. CORS and Host checks cannot authenticate clients. Before any shared deployment, remove the vulnerable demo, enforce authentication and authorization, isolate users and reports, restrict egress, terminate TLS and apply external resource limits.
* Install from the lockfile with `npm ci`. Review dependency, lifecycle script, WebAssembly and container image changes. Run `npm audit` and the deterministic tests after updates. A clean audit only covers known advisories at the time of checking.
* Keep real receipt data, key material, local logs and credentials outside version control and build contexts. Ignore rules cannot prevent intentional or accidental disclosure through arbitrary filenames.

## Reporting a problem

Report an issue privately to the project maintainer using a trusted channel. Include the affected version, local configuration without secrets, expected and observed behavior, and a synthetic reproduction. Exclude wallet data, API headers, unredacted logs, private TXIDs and real memos. If credentials may have leaked, isolate the affected service and rotate them before sharing diagnostics.
