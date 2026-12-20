import { expect, it } from "vitest";
import { openProxy } from "../../apps/fault-proxy/src/index.js";
it("intercepts real loopback HTTP reads and restores service", async () => {
  const proxy = await openProxy<number>(42, new AbortController().signal, () => {});
  try {
    for (const [type, cause] of [
      ["timeout", "TIMEOUT"],
      ["http-503", "HTTP_503"],
      ["outage", "HTTP_503"],
      ["malformed", "MALFORMED"],
      ["disconnect", "DISCONNECTED"],
    ] as const) {
      proxy.activate({ type, target: "wallet-rpc" });
      expect(await proxy.read("wallet-rpc", 1)).toEqual({ ok: false, cause });
      expect(await proxy.read("indexer", 2)).toEqual({ ok: true, body: 2 });
      proxy.clear();
      expect(await proxy.read("wallet-rpc", 3)).toEqual({ ok: true, body: 3 });
    }
    proxy.activate({ type: "latency", target: "indexer", delayMs: 90 });
    const start = performance.now();
    expect(await proxy.read("indexer", 5)).toEqual({ ok: true, body: 5 });
    expect(performance.now() - start).toBeGreaterThanOrEqual(80);
  } finally {
    await proxy.close();
  }
  expect(proxy.listening).toBe(false);
});
