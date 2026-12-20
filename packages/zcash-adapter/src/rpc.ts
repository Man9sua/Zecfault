import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { StudioError } from "../../shared/src/index.js";

const DEFAULT_NODE = "https://zcash-testnet-zebrad.gateway.tatum.io";
const loopback = new Set(["127.0.0.1", "[::1]"]);
type Method = "getblockchaininfo" | "getrawtransaction" | "z_viewtransaction";
export type Rpc = (method: Method, params: unknown[]) => Promise<unknown>;
export type RpcOptions = {
  endpoint?: string;
  timeout?: number;
  apiKey?: string;
  fetcher?: typeof fetch;
  walletAuth?: { user: string; password: string };
};

export const unavailable = (message: string, code = "UNAVAILABLE", status = 503) =>
  new StudioError(code, message, status);
export const invalid = () =>
  unavailable("Invalid response from the configured node.", "INVALID_NODE_RESPONSE", 502);
const response = z.object({
  id: z.literal(1),
  result: z.unknown().optional(),
  error: z.object({ code: z.number() }).nullish(),
});

async function boundedJson(res: Response) {
  const reader = res.body?.getReader();
  if (!reader) throw invalid();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 16 * 1024 * 1024) {
      await reader.cancel();
      throw invalid();
    }
    chunks.push(value);
  }
  try {
    return response.parse(JSON.parse(Buffer.concat(chunks).toString("utf8")));
  } catch {
    throw invalid();
  }
}

export function createRpc({
  endpoint = DEFAULT_NODE,
  timeout = 6500,
  apiKey,
  walletAuth,
  fetcher = fetch,
}: RpcOptions = {}): Rpc {
  const url = URL.canParse(endpoint) ? new URL(endpoint) : null;
  if (
    !url ||
    url.username ||
    url.password ||
    url.hash ||
    url.search ||
    !(url.protocol === "https:" || (url.protocol === "http:" && loopback.has(url.hostname))) ||
    (walletAuth && !loopback.has(url.hostname)) ||
    !Number.isInteger(timeout) ||
    timeout < 250 ||
    timeout > 15000
  )
    throw new StudioError(
      "CONFIG",
      "Use an HTTPS node or a loopback RPC address and a 250–15000 ms timeout. Wallet RPC must be local.",
    );
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (apiKey) headers["x-api-key"] = apiKey;
  if (walletAuth)
    headers.Authorization = `Basic ${Buffer.from(`${walletAuth.user}:${walletAuth.password}`).toString("base64")}`;
  return async (method, params) => {
    if (method === "z_viewtransaction" && !walletAuth) throw unavailable("No local wallet configured.");
    for (let attempt = 0; attempt < 2; attempt++) {
      const signal = AbortSignal.timeout(timeout);
      try {
        const res = await fetcher(url, {
          method: "POST",
          redirect: "error",
          headers,
          signal,
          body: JSON.stringify({ jsonrpc: walletAuth ? "1.0" : "2.0", id: 1, method, params }),
        });
        if (res.status === 429 || res.status === 401 || res.status === 403) {
          await res.body?.cancel();
          throw unavailable(
            res.status === 429
              ? "Node rate limit reached. Wait before retrying or configure your own Testnet node."
              : "Node authentication failed.",
            res.status === 429 ? "RATE_LIMIT" : "NODE_AUTH",
          );
        }
        if (!res.ok && res.status !== 500) {
          await res.body?.cancel();
          if (res.status >= 500 && !attempt) {
            await delay(300);
            continue;
          }
          throw unavailable(`Node returned HTTP ${res.status}.`);
        }
        const parsed = await boundedJson(res);
        if (parsed.error?.code === -5)
          throw unavailable(
            "Transaction unavailable. Check network, TXID and node indexing.",
            "TX_UNAVAILABLE",
            404,
          );
        if (parsed.error?.code === -32601)
          throw unavailable("Required RPC method unavailable.", "UNSUPPORTED_RPC");
        if (parsed.error || !res.ok) throw unavailable("Node declined the read request.");
        if (parsed.result == null) throw invalid();
        return parsed.result;
      } catch (e) {
        if (e instanceof StudioError) throw e;
        if (!attempt) {
          await delay(300);
          continue;
        }
        throw unavailable(
          signal.aborted ? "Node request timed out." : "Could not reach the configured node.",
          signal.aborted ? "TIMEOUT" : "CONNECTION",
        );
      }
    }
    throw unavailable("Node unavailable.");
  };
}

const info = z.object({ chain: z.string(), blocks: z.int().positive() });
export async function checkChain(rpc: Rpc) {
  const result = info.safeParse(await rpc("getblockchaininfo", []));
  if (!result.success) throw invalid();
  if (result.data.chain !== "test")
    throw unavailable("Connected node is not Zcash Testnet. Check configuration.", "NETWORK_MISMATCH");
  return { source: "LIVE", network: "testnet", height: result.data.blocks } as const;
}
