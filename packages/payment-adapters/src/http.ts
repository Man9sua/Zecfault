import type { z } from "zod";
import { StudioError } from "../../shared/src/index.js";
import {
  profileSchema,
  healthSchema,
  capabilitiesSchema,
  methods,
  optionalMethods,
  type Profile,
} from "./protocol.js";
import type { Capability } from "./index.js";

export type Trace = (kind: string, detail: string) => void;
export const problem = (message: string) => new StudioError("ADAPTER", message, 502);
export const safeMessage = (error: unknown) =>
  error instanceof StudioError ? error.message : "The test application returned incompatible data.";
export function capabilities(value: unknown) {
  const flags = capabilitiesSchema.parse(value).capabilities;
  const missing = methods.filter((k) => !flags[k]);
  if (missing.length)
    throw new StudioError("CAPABILITY", `Missing required methods · ${missing.join(", ")}`, 409);
  const available: Capability[] = ["receipt", "capture"];
  for (const [key, cap] of Object.entries(optionalMethods)) if (flags[key]) available.push(cap);
  return { available, privacy: flags.privacyTests === true };
}

export class Transport {
  readonly profile: Profile;
  private sequence = 0;
  constructor(
    profile: Profile,
    readonly trace: Trace = () => {},
  ) {
    this.profile = profileSchema.parse(profile);
  }
  async call<T>(
    route: string,
    schema: z.ZodType<T>,
    options: { body?: unknown; signal?: AbortSignal; missing?: boolean; summary?: string } = {},
  ): Promise<T> {
    const { body, signal, missing } = options;
    const { tokenEnv, port, timeoutMs } = this.profile;
    const token = tokenEnv ? process.env[tokenEnv] : undefined;
    if (tokenEnv && !token)
      throw new StudioError("NOT_CONFIGURED", "Configure the server-side profile token.", 409);
    if (
      !/^\/(?:health|capabilities|payment|reset|restart|expire|logs|invoice(?:\/[a-f0-9-]{36})?)(?:\?runId=[a-f0-9-]{36})?$/.test(
        route,
      )
    )
      throw problem("Invalid integration route.");
    const id = `#${++this.sequence}`;
    const method = body ? "POST" : "GET";
    const path = route.split("?")[0]?.replace(/\/invoice\/.+/, "/invoice/{id}");
    const label = `${id} ${method} /zecfault${path}`;
    const deadline = AbortSignal.timeout(timeoutMs);
    const started = performance.now();
    this.trace("http-start", `${label} · ${options.summary ?? "SYNTHETIC"}`);
    try {
      const res = await fetch(`http://127.0.0.1:${port}/zecfault${route}`, {
        method,
        body: body ? JSON.stringify(body) : undefined,
        signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
        headers: {
          "x-zecfault-environment": "test",
          accept: "application/json",
          "accept-encoding": "identity",
          ...(body ? { "content-type": "application/json" } : {}),
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        redirect: "manual",
      });
      const fail = async (message: string): Promise<never> => {
        await res.body?.cancel().catch(() => {});
        throw problem(message);
      };
      if (res.status >= 300 && res.status < 400) return await fail("Redirects are forbidden.");
      if (res.status !== (missing ? 404 : 200))
        return await fail(`Unexpected HTTP ${res.status} on ${path}. Check the test contract.`);
      if (
        !res.body ||
        !/^application\/json(?:;|$)/i.test(res.headers.get("content-type") ?? "") ||
        res.headers.has("content-encoding")
      )
        return await fail("Expected an uncompressed JSON reply.");
      const max = 131072;
      if (Number(res.headers.get("content-length")) > max)
        return await fail("Response exceeds 128 KiB.");
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > max) {
          await reader.cancel();
          throw problem("Response exceeds 128 KiB.");
        }
        chunks.push(value);
      }
      let value: unknown;
      try {
        value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        throw problem(`Malformed JSON on ${path}.`);
      }
      const parsed = schema.safeParse(value);
      if (!parsed.success)
        throw problem(`Incompatible ${path} reply. Require test mode, protocol 1.0 and valid fields.`);
      const row = parsed.data as Record<string, unknown>;
      const summary = [
        "accepted",
        "credits",
        "creditedAmountZat",
        "fulfillments",
        "invoice",
        "reset",
        "done",
      ].flatMap((k) => (row[k] === undefined ? [] : [`${k}=${row[k]}`]));
      if (Array.isArray(row.logs)) summary.push(`${row.logs.length} controlled log entries`);
      this.trace(
        "http-end",
        label +
          " · " +
          res.status +
          " · " +
          Math.round(performance.now() - started) +
          " ms · " +
          (summary.join(" ") || "validated"),
      );
      return parsed.data;
    } catch (error) {
      const reason =
        error instanceof StudioError
          ? error
          : deadline.aborted
            ? new StudioError("CONNECTION", "Test application request timed out.", 504)
            : new StudioError(
                "CONNECTION",
                signal?.aborted
                  ? "Request cancelled."
                  : "Cannot reach the local test application. Check the process and port.",
                502,
              );
      this.trace("http-error", `${label} · ${reason.message}`);
      throw reason;
    }
  }
  health(signal?: AbortSignal) {
    return this.call("/health", healthSchema, { signal });
  }
  async inspect(signal?: AbortSignal) {
    await this.health(signal);
    return capabilities(await this.call("/capabilities", capabilitiesSchema, { signal }));
  }
}
