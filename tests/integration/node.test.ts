import { expect, it, vi } from "vitest";
import { adapter, liveAdapter } from "../../packages/zcash-adapter/src/index.js";
import { createRpc } from "../../packages/zcash-adapter/src/rpc.js";
import { verifyReceipt } from "../../packages/zcash-adapter/src/wallet.js";
import { testnetSamples } from "../../packages/shared/src/index.js";
import { inspector } from "../../packages/transaction-inspector/src/index.js";
const txid = "1".repeat(64);
const info = { chain: "test", blocks: 300 };
const transfer = {
  txid,
  version: 5,
  height: 299,
  vin: [],
  vout: [],
  vShieldedSpend: [],
  vShieldedOutput: [],
  valueBalanceZat: 0,
  orchard: { actions: [{}, {}], valueBalanceZat: 10000 },
};
const json = (result: unknown) => new Response(JSON.stringify({ id: 1, result }));
it("reports unavailable transactions and enforces the retry deadline", async () => {
  const missing = vi
    .fn()
    .mockResolvedValueOnce(json(info))
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ id: 1, error: { code: -5, message: "private" }, result: null }), {
        status: 500,
      }),
    );
  await expect(liveAdapter({ fetcher: missing }).getTransaction(txid)).rejects.toMatchObject({
    status: 404,
    code: "TX_UNAVAILABLE",
  });
  const timeout = vi.fn<typeof fetch>(
    (_, init) =>
      new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("timeout")), { once: true });
      }),
  );
  await expect(liveAdapter({ fetcher: timeout, timeout: 250 }).getNetworkStatus()).rejects.toMatchObject(
    { code: "TIMEOUT" },
  );
  expect(timeout).toHaveBeenCalledTimes(2);
});
it("separates pending, unknown and orphaned evidence", async () => {
  const read = (overrides: object) =>
    adapter(async (m) =>
      m === "getblockchaininfo" ? info : { ...transfer, height: null, ...overrides },
    ).getTransactionStatus(txid);
  expect((await read({ confirmations: 0 })).status).toBe("PENDING");
  expect((await read({})).status).toBe("UNKNOWN");
  expect((await read({ height: -1 })).status).toBe("ORPHANED");
  await expect(read({ hex: "05000080", size: 5 })).rejects.toThrow();
});
it("retrieves a structured transaction and derives depth from the tip", async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(json(info)).mockResolvedValueOnce(json(transfer));
  const result = await inspector(liveAdapter({ fetcher })).inspect(txid);
  expect(result).toMatchObject({
    confirmations: 2,
    status: "CONFIRMED",
    classification: "Shielded-only",
    orchard: { actions: 2 },
  });
  expect(JSON.parse(fetcher.mock.calls[1]?.[1].body)).toMatchObject({
    method: "getrawtransaction",
    params: [txid, 1],
  });
});
it("limits retries and never switches to a fixture", async () => {
  const fetcher = vi.fn().mockRejectedValue(new Error("private endpoint"));
  await expect(inspector(liveAdapter({ fetcher })).inspect(txid)).rejects.toMatchObject({
    code: "CONNECTION",
  });
  expect(fetcher).toHaveBeenCalledTimes(2);
});
it("rejects insecure configuration, wrong chain, bad responses and a mismatching id", async () => {
  expect(() => createRpc({ endpoint: "http://example.org" })).toThrow();
  expect(() =>
    createRpc({ endpoint: "https://example.org", walletAuth: { user: "demo", password: "demo" } }),
  ).toThrow();
  await expect(
    adapter(async () => ({ ...info, chain: "main" })).getTransaction(txid),
  ).rejects.toMatchObject({ code: "NETWORK_MISMATCH" });
  await expect(
    adapter(async (m) => (m === "getblockchaininfo" ? info : transfer)).getTransaction("2".repeat(64)),
  ).rejects.toThrow(/Invalid/);
  await expect(
    liveAdapter({ fetcher: async () => new Response("bad") }).getNetworkStatus(),
  ).rejects.toThrow(/Invalid/);
  await expect(
    liveAdapter({ fetcher: async () => new Response(null, { status: 429 }) }).getNetworkStatus(),
  ).rejects.toMatchObject({ code: "RATE_LIMIT" });
});
it("requires authorized incoming exact output evidence", async () => {
  const input = {
    txid,
    address: testnetSamples.sapling,
    pool: "sapling" as const,
    index: 0,
    amount: "0.1",
    minConfirmations: 2,
  };
  const wallet = (outgoing = false, valueZat = 10000000, confirmations = 2) =>
    verifyReceipt(input, async (method) =>
      method === "getblockchaininfo"
        ? info
        : method === "getrawtransaction"
          ? { txid, confirmations }
          : {
              txid,
              outputs: [
                {
                  address: input.address,
                  pool: "sapling",
                  output: 0,
                  outgoing,
                  valueZat,
                  memo: "ignored",
                },
              ],
            },
    );
  expect((await verifyReceipt(input)).status).toBe("SKIP");
  expect((await wallet()).status).toBe("PASS");
  expect((await wallet(true)).status).toBe("FAIL");
  expect((await wallet(false, 42)).status).toBe("FAIL");
  expect((await wallet(false, 10000000, 1)).status).toBe("FAIL");
});
