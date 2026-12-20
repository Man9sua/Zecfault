import { faultSchema, jitter, type Fault } from "../../../../packages/fault-engine/src/index.js";
import type { Link, WireResult } from "../../../fault-proxy/src/index.js";
import { setTimeout as delay } from "./timers.js";

export const transport = {
  environment: "Browser simulation / synthetic Testnet checkout",
  limitation:
    "Transport errors, wallet replies and chain events are simulated in this tab. No HTTP fault was injected.",
  cleaned: "Simulation stopped, pending reads cancelled and test checkout reset",
};

export async function openProxy<T>(seed: number, signal: AbortSignal, trace: (message: string) => void) {
  const stop = new AbortController();
  const life = AbortSignal.any([stop.signal, signal]);
  let active: Fault | undefined;
  let count = 0;
  return {
    activate(fault: Fault) {
      life.throwIfAborted();
      active = faultSchema.parse(fault);
    },
    clear() {
      active = undefined;
    },
    get listening() {
      return !stop.signal.aborted;
    },
    async read(link: Link, payload: T): Promise<WireResult<T>> {
      life.throwIfAborted();
      const fault = active?.target === link ? active : undefined;
      const ms = fault?.type === "jitter" ? jitter(seed, count++, fault.delayMs ?? 1) : fault?.delayMs;
      if (ms) {
        trace(`Simulated ${link} delay · ${ms} ms`);
        await delay(ms, undefined, { signal: life });
      }
      switch (fault?.type) {
        case "disconnect":
          trace(`Simulated ${link} connection interrupted`);
          return { ok: false, cause: "DISCONNECTED" };
        case "timeout":
          trace(`Simulated ${link} response withheld`);
          await delay(160, undefined, { signal: life });
          return { ok: false, cause: "TIMEOUT" };
        case "http-503":
        case "outage":
          trace(`Simulated ${link} HTTP 503`);
          return { ok: false, cause: "HTTP_503" };
        case "malformed":
          trace(`Simulated ${link} invalid JSON`);
          return { ok: false, cause: "MALFORMED" };
        default:
          trace(`Simulated ${link} fixture read`);
          return { ok: true, body: structuredClone(payload) };
      }
    },
    async close() {
      active = undefined;
      stop.abort();
    },
  };
}
