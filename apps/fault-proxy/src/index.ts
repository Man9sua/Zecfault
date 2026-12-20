import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { faultSchema, jitter, type Fault } from "../../../packages/fault-engine/src/index.js";

export const transport = {
  environment: "Local HTTP / synthetic Testnet checkout",
  limitation: "HTTP faults use isolated loopback services. Chain and Sapling receipts are fixtures.",
  cleaned: "Faults cleared, listener closed and test environment reset",
};

export type Link = "indexer" | "wallet-rpc";
export type WireResult<T> =
  { ok: true; body: T } | { ok: false; cause: "HTTP_503" | "DISCONNECTED" | "TIMEOUT" | "MALFORMED" };
export async function openProxy<T>(seed: number, signal: AbortSignal, trace: (message: string) => void) {
  const token = randomUUID();
  const stop = new AbortController();
  const life = AbortSignal.any([signal, stop.signal]);
  const pending = new Map<string, { link: Link; payload: T; fault?: Fault; delay: number }>();
  let counter = 0;
  let active: Fault | undefined;
  const server = createServer({ requestTimeout: 2500, headersTimeout: 2000 }, async (req, res) => {
    const key = req.url ?? "";
    const item = pending.get(key);
    if (req.method !== "GET" || req.headers.authorization !== token || !item) {
      res.writeHead(404).end();
      return;
    }
    pending.delete(key);
    const { fault, link, delay, payload } = item;
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Connection", "close");
    if (delay) {
      trace(`${link} delayed ${delay} ms`);
      try {
        await wait(delay, undefined, { signal: life });
      } catch {
        res.destroy();
        return;
      }
    }
    switch (fault?.type) {
      case "timeout":
        trace(`${link} response withheld`);
        return;
      case "disconnect":
        trace(`${link} connection interrupted`);
        res.destroy();
        return;
      case "outage":
      case "http-503":
        trace(`${link} HTTP 503`);
        res.writeHead(503).end();
        return;
      case "malformed":
        trace(`${link} invalid JSON`);
        res.end('{"result":');
        return;
      default:
        res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(payload));
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    server.close();
    throw Error("Listener unavailable");
  }
  const base = `http://127.0.0.1:${address.port}`;
  function clear() {
    active = undefined;
  }
  async function read(link: Link, payload: T): Promise<WireResult<T>> {
    life.throwIfAborted();
    const key = `/${randomUUID()}`;
    const fault = active?.target === link ? active : undefined;
    const delay =
      fault?.type === "jitter" ? jitter(seed, counter++, fault.delayMs ?? 1) : (fault?.delayMs ?? 0);
    pending.set(key, { link, payload, fault, delay });
    const deadline = AbortSignal.timeout(fault?.type === "timeout" ? 160 : 3000);
    const start = performance.now();
    try {
      const res = await fetch(base + key, {
        redirect: "error",
        headers: { authorization: token },
        signal: AbortSignal.any([life, deadline]),
      });
      const raw = await res.text();
      if (res.status === 503) return { ok: false, cause: "HTTP_503" };
      if (res.status !== 200) throw Error("Local service refused request");
      try {
        return { ok: true, body: JSON.parse(raw) as T };
      } catch {
        return { ok: false, cause: "MALFORMED" };
      }
    } catch (e) {
      if (life.aborted || pending.has(key)) throw e;
      return { ok: false, cause: deadline.aborted ? "TIMEOUT" : "DISCONNECTED" };
    } finally {
      pending.delete(key);
      trace(`${link} read completed in ${Math.round(performance.now() - start)} ms`);
    }
  }
  return {
    read,
    activate(fault: Fault) {
      life.throwIfAborted();
      active = faultSchema.parse(fault);
    },
    clear,
    get listening() {
      return server.listening;
    },
    async close() {
      clear();
      stop.abort();
      pending.clear();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
    },
  };
}
