# Testnet and local operation

## Public reads

Start with `npm run test:live` from the repository root. This checks connectivity and chain, fetches a mined transaction, validates the response and requires raw bytes and confirmation evidence. It prints a summary. A nonzero exit means the check did not establish all required observations. Try the example transaction in the [README](../README.md#6-testing) to inspect a public version 7 transaction.

To use your own infrastructure, start a synced [Zebra node](https://github.com/ZcashFoundation/zebra) on Testnet with a restricted RPC interface. The endpoint must provide readable `getblockchaininfo` and verbose `getrawtransaction` responses. A local example for a service on the usual Testnet RPC port follows.

~~~dotenv
ZCASH_NETWORK=testnet
ZCASH_RPC_URL=http://127.0.0.1:18232
ZCASH_TIMEOUT_MS=6500
~~~

Configure the actual endpoint for your installation. If your node requires cookie or Basic authentication, put a trusted, access-controlled, read-only local proxy in front of it. Studio's public node client supports an optional x-api-key header. Never disable authentication on a shared node. A lightwalletd gRPC port speaks a different protocol and cannot be used as this URL. In a container, loopback refers to that container.

[Devtool's inspection command](https://github.com/zcash/zcash-devtool) can independently look up public transactions. On a machine with a compatible Devtool build, check `zcash-devtool inspect --help` and then use the Testnet server explicitly.

~~~sh
zcash-devtool inspect --lookup --server testnet.zec.rocks:443 d9725d1a62d5e1a20a9bf14e0269d64fc445c6beffe311a9a90437a44dade849
~~~

Studio does not execute Devtool. Its command interface was checked against source. Live reads in Studio use the node's JSON-RPC decoder. If a deployment returns 429, wait for the quota window or supply a different trusted provider in your environment. Requests have at most two attempts per method. A provider may be stale, unindexed or on the wrong chain.

## Optional authorized wallet check

A live payment test requires a funded Testnet sender and an authorized recipient wallet capable of reporting the incoming output. No such wallet was provided during development. Studio has no signing or sending command.

1. Keep both wallets outside Studio. Check network and sync status in the wallet software. Obtain test coins through the Testnet community or an available faucet. Never use real funds or a Mainnet seed.
2. Generate an address in the recipient wallet. Record its exact representation and agreed decimal amount privately. If testing an actual transfer, use supported wallet controls, check the receiver and fee, and approve the Testnet payment manually. Record the TXID, mined height and wallet-reported pool and index. Public inspection alone provides no receipt evidence.
3. The CLI currently understands a local service implementing the documented [z_viewtransaction](https://zcash.github.io/rpc/z_viewtransaction.html) contract plus [getrawtransaction](https://zcash.github.io/rpc/getrawtransaction.html) and [getblockchaininfo](https://zcash.github.io/rpc/getblockchaininfo.html). It uses a dedicated loopback URL with Basic authentication and legacy JSON-RPC envelopes. Use an authorized supported wallet or a reviewed compatibility service. Zebra alone lacks this wallet method. Avoid running obsolete wallet software for this purpose.
4. Configure `ZCASH_WALLET_URL`, `ZCASH_WALLET_USER` and `ZCASH_WALLET_PASSWORD` privately for the CLI process. Use a numeric loopback host. Grant access only to the three required reads. Protect local files and RPC credentials independently of the frontend. Do not include any key material in a receipt.
5. Make a private copy of [the sample receipt](../tests/fixtures/receipt.json) outside version control. Replace the synthetic fields with the expected Testnet payment. Use a decimal ZEC string, the exact recipient address, a positive minimum confirmation count and either `sapling` with its zero-based output index or `orchard` with its zero-based action index. The address must include a receiver for the selected pool. Run `npm run --silent cli -- verify --input /private/path/receipt.json --json`.

The CLI looks for an unambiguous in-wallet output for the specified transaction and index, with an explicit address, correct value in zatoshis and `outgoing` false. Confirmation information must come from the same Testnet service. Different encodings of the same receiver can fail exact comparison. Missing credentials, missing address-bearing evidence or unavailable wallet support yield SKIP. Invalid data, network mismatch and authentication failures are operational errors. A result describes one observation. The application must still prevent duplicate settlement and handle reorganizations.

The current wallet contract has no Ironwood receipt path. Newer wallets may report Ironwood for an Orchard receiver. Do not substitute Orchard as a label. The wallet check cannot certify those payments. With no wallet configured, `npm run cli -- verify --input tests/fixtures/receipt.json` demonstrates SKIP with exit 3. The eight checkout checks remain independent fixture tests.

## Local packaging

Run `npm ci`, `npm run build`, then `npm start` for the backend. The compiled modules live under `dist`. Keep the root package metadata and installed production dependencies available. Static frontend assets live in `apps/web/dist`. Serve them over HTTP with the routing pattern in [nginx.conf](../apps/web/nginx.conf). The supplied proxy uses the Compose service name `api`. For a native setup replace that upstream with the local API. Use an allowed browser origin. The local build uses this API for scenarios and checkout checks.

For containers, install Docker Engine and Compose, ensure local ports 3001 and 5173 are free, and run the following in the workspace.

~~~sh
docker compose config --quiet
docker compose up --build --wait
curl http://127.0.0.1:5173/api/health
docker compose exec -T api node dist/packages/cli/src/index.js test --target secure --json
docker compose down
~~~

The compose stack includes only the API and static web server. It does not provision a full node, a wallet or persistent storage. Wallet credentials are omitted. On a private VPS keep the loopback bindings, restrict host access and use an authenticated SSH tunnel to reach the UI. Keep the local API, test stores and Swagger UI private. The separate [browser demo](../README.md#8-demo) uses a read-only Worker for Testnet. It has no external store or wallet API.
