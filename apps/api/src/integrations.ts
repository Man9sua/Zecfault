import { randomUUID } from "node:crypto";
import { z } from "zod";
import { ticketAdapter } from "../../../scripts/example-adapter.js";
import { type Capability, requiredCapabilities } from "../../../packages/payment-adapters/src/index.js";
import { Transport, problem, safeMessage } from "../../../packages/payment-adapters/src/http.js";
import {
  code,
  displayName,
  profileSchema,
  version,
  type Profile,
} from "../../../packages/payment-adapters/src/protocol.js";
import type { CheckoutFactory } from "../../../packages/test-runner/src/contract.js";
import { Session, restCheckout, restAdapter } from "../../../packages/payment-adapters/src/rest.js";
import { catalog, type Integration } from "../../../packages/scenario-engine/src/index.js";
import { makePacket } from "../../../packages/scenario-engine/src/fixtures.js";
import { invoice } from "../../../packages/test-runner/src/scenarios.js";
import { StudioError } from "../../../packages/shared/src/index.js";

type Status =
  | "Connected"
  | "Disconnected"
  | "Incompatible"
  | "Connection Failed"
  | "Unsupported Capability"
  | "Not Configured";
type Check = {
  name: string;
  status: "PASS" | "FAIL" | "UNSUPPORTED" | "NOT RUN" | "DECLARED";
  detail?: string;
};
type Info = {
  id: string;
  name: string;
  profile: string;
  type: "REST" | "Local";
  version: string;
  status: Status;
  checkedAt?: string;
  compatible?: boolean;
  checks: Check[];
  capabilities: Capability[];
  privacy: boolean;
  error?: string;
  test?: string;
  scenarios: string[];
};
export interface Directory {
  profiles: { id: string; name: string }[];
  items: Info[];
}
export const command = z.discriminatedUnion("action", [
  z.strictObject({ action: z.enum(["add", "edit"]), profile: code, name: displayName }),
  z.strictObject({ action: z.enum(["disconnect", "delete", "test", "check"]), profile: code }),
]);
const defaults = [
  { id: "store-a", name: "Example Store A", port: 4101 },
  { id: "store-b", name: "Example Store B", port: 4102 },
];
export function profilesFromEnv() {
  const raw = process.env.ZECFAULT_PROFILES;
  try {
    const list = z
      .array(profileSchema)
      .max(20)
      .parse(raw ? JSON.parse(raw) : defaults);
    if (new Set(list.map((p) => p.id)).size !== list.length || list.some((p) => p.id === "ticketshop"))
      throw Error();
    return list;
  } catch {
    throw Error("Invalid ZECFAULT_PROFILES. Check the server-side integration guide.");
  }
}
const fresh = (id: string, name: string): Info => ({
  id: `app:${id}`,
  profile: id,
  name,
  type: id === "ticketshop" ? "Local" : "REST",
  version,
  status: "Not Configured",
  checks: [],
  capabilities: [],
  privacy: false,
  scenarios: [],
});
const checkNames = [
  "Connection and test environment",
  "Protocol and required capabilities",
  "Invoice creation",
  "Invoice inspection",
  "Isolation and error handling",
  "Payment events",
  "Controlled logs",
  "Scoped cleanup",
];
async function probe(profile: Profile, info: Info, pass: (index: number) => void) {
  const signal = AbortSignal.timeout(13000);
  const http = new Transport(profile);
  await http.health(signal);
  pass(0);
  const features = await http.inspect(signal);
  info.capabilities = features.available;
  info.privacy = features.privacy;
  pass(1);
  const config = { profile, ...features };
  const a = new Session(config, signal),
    b = new Session(config, signal);
  const memo = `SYNTHETIC_MEMO_${randomUUID()}`;
  const create = async (s: Session) => {
    const result = await s.create(
      { ...invoice, memo },
      {
        minConfirmations: 3,
        syntheticSecret: `SYNTHETIC_KEY_${randomUUID()}`,
        credential: `SYNTHETIC_CREDENTIAL_${randomUUID()}`,
      },
    );
    if (!result.id) throw problem("Control invoice rejected.");
    return result.id;
  };
  let failure: unknown;
  try {
    const left = await create(a),
      right = await create(b);
    pass(2);
    const initial = await a.status(left);
    if (initial.invoice !== "CREATED" || initial.credits || initial.fulfillments || initial.creditedZat)
      throw problem("Expected an empty control invoice.");
    pass(3);
    await b.expectMissing(left);
    const detached = await b.capture();
    if (detached.logs.some((row) => row.invoiceId !== right))
      throw problem("Runs share controlled records.");
    pass(4);
    const send = () => a.send(left, { ok: true, packet: makePacket(1, memo, 3, undefined) });
    if (features.available.includes("parallel")) await Promise.all([send(), send()]);
    else await send();
    await a.status(left);
    const other = await b.status(right);
    if (other.credits || other.fulfillments || other.creditedZat || other.invoice !== "CREATED")
      throw problem("Invoice changes escaped the test run.");
    pass(5);
    if (!(await a.capture()).injected) throw problem("Marker injection unavailable.");
    pass(6);
    await a.reset();
    await b.status(right);
  } catch (error) {
    failure = error;
  }
  const cleanup = await Promise.allSettled([a.reset(), b.reset()]);
  if (cleanup.some((r) => r.status === "rejected"))
    throw problem("Could not confirm run cleanup. Check the test store.");
  if (failure) throw failure;
  pass(7);
}
async function probeLocal(info: Info, pass: (index: number) => void) {
  const app = ticketAdapter();
  info.capabilities = [...app.capabilities];
  const memo = `SYNTHETIC_MEMO_${randomUUID()}`;
  pass(0);
  pass(1);
  try {
    await app.createInvoice({
      memo,
      minConfirmations: 3,
      secret: `SYNTHETIC_KEY_${randomUUID()}`,
      credential: `SYNTHETIC_CREDENTIAL_${randomUUID()}`,
    });
    pass(2);
    await app.getInvoice();
    pass(3);
    const other = ticketAdapter();
    await other.createInvoice({
      memo,
      minConfirmations: 3,
      secret: `SYNTHETIC_KEY_${randomUUID()}`,
      credential: `SYNTHETIC_CREDENTIAL_${randomUUID()}`,
    });
    try {
      await other.deliverTestPaymentEvidence(
        async () => ({ ok: true, packet: makePacket(1, memo, 3, undefined) }),
        AbortSignal.timeout(3000),
      );
      if ((await other.getInvoice()).credits !== 1 || (await app.getInvoice()).credits)
        throw problem("Unexpected shared state.");
    } finally {
      await other.resetTestEnvironment();
    }
    pass(4);
    const send = () =>
      app.deliverTestPaymentEvidence(
        async () => ({ ok: true, packet: makePacket(1, memo, 3, undefined) }),
        AbortSignal.timeout(3000),
      );
    await Promise.all([send(), send()]);
    pass(5);
    if (!(await app.collectControlledLogs()).injected) throw problem("Local capture unavailable.");
    pass(6);
  } finally {
    await app.resetTestEnvironment();
  }
  pass(7);
}
export class Integrations {
  private readonly entries = new Map<string, Info>();
  private readonly busy = new Set<string>();
  constructor(private readonly profiles = profilesFromEnv()) {}
  list(): Directory {
    return {
      profiles: [
        { id: "ticketshop", name: "TicketShop" },
        ...this.profiles.map(({ id, name }) => ({ id, name })),
      ],
      items: [...this.entries.values()],
    };
  }
  async change(input: z.infer<typeof command>) {
    const id = input.profile;
    const profile = this.profiles.find((p) => p.id === id);
    if (!profile && id !== "ticketshop")
      throw new StudioError("PROFILE", "Choose a configured server profile.");
    if (this.busy.has(id)) throw new StudioError("BUSY", "Connection check in progress.", 409);
    const old = this.entries.get(id);
    if ((input.action === "add") === !!old)
      throw new StudioError("PROFILE", old ? "Profile already added." : "Connection missing.", 409);
    if (input.action === "delete") {
      this.entries.delete(id);
      return this.list();
    }
    const item = old ?? fresh(id, "name" in input ? input.name : id);
    if (input.action === "disconnect") {
      item.status = "Disconnected";
      item.test = undefined;
      return this.list();
    }
    if (input.action === "edit") {
      item.name = input.name;
      return this.list();
    }
    this.busy.add(id);
    const test = input.action === "test";
    const info = test ? item : fresh(id, item.name);
    this.entries.set(id, info);
    if (!test) info.checks = checkNames.map((name) => ({ name, status: "NOT RUN" }));
    const pass = (index: number) => {
      const c = info.checks[index];
      if (c) c.status = "PASS";
    };
    try {
      if (test) {
        if (profile) await new Transport(profile).health();
        else ticketAdapter();
        info.test =
          "Health responded. " +
          (info.status === "Connected" ? "" : "Run Check Compatibility to reconnect.");
        info.error = undefined;
      } else {
        if (profile) await probe(profile, info, pass);
        else await probeLocal(info, pass);
        info.scenarios = catalog
          .filter((s) => requiredCapabilities(s.steps).every((c) => info.capabilities.includes(c)))
          .map((s) => s.id);
        for (const cap of [
          "parallel",
          "expiry",
          "revalidation",
          "restart",
          "partial",
          "privacy",
        ] as const) {
          const supported = cap === "privacy" ? info.privacy : info.capabilities.includes(cap);
          info.checks.push({
            name: cap,
            status: supported ? (cap === "parallel" ? "PASS" : "DECLARED") : "UNSUPPORTED",
            detail:
              cap === "parallel" && supported
                ? "Two concurrent submissions"
                : supported
                  ? "Declared by adapter"
                  : "Unavailable in this profile",
          });
        }
        info.compatible = true;
        info.status = "Connected";
      }
    } catch (error) {
      info.error = safeMessage(error);
      info.status =
        error instanceof StudioError && error.code === "CONNECTION"
          ? "Connection Failed"
          : error instanceof StudioError && error.code === "NOT_CONFIGURED"
            ? "Not Configured"
            : error instanceof StudioError && error.code === "CAPABILITY"
              ? "Unsupported Capability"
              : "Incompatible";
      if (!test) {
        info.compatible = false;
        const failed = info.checks.find((c) => c.status === "NOT RUN");
        if (failed) {
          failed.status = "FAIL";
          failed.detail = info.error;
        }
      } else info.test = "Health check failed.";
    } finally {
      info.checkedAt = new Date().toISOString();
      this.busy.delete(id);
    }
    return this.list();
  }
  resolve(id: string) {
    const info = [...this.entries.values()].find((i) => i.id === id);
    if (info?.status !== "Connected" || !info.compatible || this.busy.has(info.profile))
      throw new StudioError("CONNECTION", "Check compatibility in Integrations before running.", 409);
    const profile = this.profiles.find((p) => p.id === info.profile);
    const config = profile
      ? { profile, available: info.capabilities, privacy: info.privacy }
      : undefined;
    const integration: Integration = {
      id,
      name: info.name,
      version: `${info.type} ${version}`,
      capabilities: info.capabilities,
      create: (signal, trace, runId) =>
        config ? restAdapter(config, signal, trace, runId) : ticketAdapter(),
    };
    return { integration, config };
  }
  privacySuite(target: string, id: string, signal: AbortSignal) {
    const external = this.resolve(target);
    const sessions: Session[] = [];
    const factory: CheckoutFactory = (controls) => {
      if (!external.config?.privacy) throw new Error("Privacy unsupported");
      const session = new Session(external.config, signal);
      sessions.push(session);
      return restCheckout(session, controls);
    };
    return {
      factory,
      options: {
        name: external.integration.name,
        version: external.integration.version,
        runId: id,
        supported: !!external.config?.privacy,
        async cleanup() {
          const scoped = sessions.splice(0);
          const results = await Promise.allSettled(scoped.map((s) => s.reset()));
          if (results.some((r) => r.status === "rejected")) throw Error("Cleanup");
          return scoped.map((s) => `Scoped reset confirmed · ${s.scope.runId}`);
        },
      },
    };
  }
}
