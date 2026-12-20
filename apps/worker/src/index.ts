import { z } from "zod";
import { StudioError, publicError, txidSchema } from "../../../packages/shared/src/index.js";
import { inspector } from "../../../packages/transaction-inspector/src/index.js";
import { liveAdapter } from "../../../packages/zcash-adapter/src/index.js";

interface Bindings {
  PUBLIC_READS: { limit(options: { key: string }): Promise<{ success: boolean }> };
}
const comparison = z.strictObject({
  first: txidSchema,
  second: txidSchema,
  source: z.enum(["FIXTURE", "LIVE"]),
});
const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

async function readPair(request: Request) {
  const reader = request.body?.getReader();
  const invalid = new StudioError("INPUT", "Expected two Testnet transaction IDs.");
  if (!reader || !request.headers.get("content-type")?.startsWith("application/json")) throw invalid;
  const buffer = new Uint8Array(512);
  let size = 0;
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    if (chunk.value.length > buffer.length - size) {
      await reader.cancel();
      throw new StudioError("SIZE", "Request too large.", 413);
    }
    buffer.set(chunk.value, size);
    size += chunk.value.length;
  }
  try {
    return comparison.parse(JSON.parse(new TextDecoder().decode(buffer.subarray(0, size))));
  } catch {
    throw invalid;
  }
}

export default {
  async fetch(request: Request, env: Bindings): Promise<Response> {
    try {
      const url = new URL(request.url);
      const origin = request.headers.get("origin");
      if (origin && origin !== url.origin) throw new StudioError("ORIGIN", "Origin denied.", 403);
      const path = url.pathname;
      const status = request.method === "GET" && path === "/api/network/status";
      const compare = request.method === "POST" && path === "/api/transactions/compare";
      const tx = request.method === "GET" && /^\/api\/transactions\/([a-fA-F0-9]{64})$/.exec(path);
      if (
        (!status && !tx && !compare) ||
        (tx ? !/^\?source=(LIVE|FIXTURE)$/.test(url.search) : url.search)
      )
        throw new StudioError("NOT_FOUND", "Unknown endpoint.", 404);
      const pair = compare ? await readPair(request) : undefined;
      const fixture = pair?.source === "FIXTURE" || url.search === "?source=FIXTURE";
      if (!fixture) {
        const quota = await env.PUBLIC_READS.limit({
          key: request.headers.get("CF-Connecting-IP") ?? "local",
        });
        if (!quota.success)
          throw new StudioError("RATE_LIMIT", "Demo quota reached. Retry in one minute.", 429);
      }
      const node = liveAdapter({ timeout: 6500 });
      const transactions = inspector(node);
      const data = pair
        ? await transactions.compare(pair.first, pair.second, pair.source)
        : tx
          ? await transactions.inspect(txidSchema.parse(tx[1]), fixture ? "FIXTURE" : "LIVE")
          : await node.getNetworkStatus();
      return Response.json(data, { headers });
    } catch (e) {
      const { code, message, status } = publicError(e);
      return Response.json({ error: { code, message } }, { status, headers });
    }
  },
};
