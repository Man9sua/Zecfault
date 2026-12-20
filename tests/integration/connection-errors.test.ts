import { createServer } from "node:http";
import { once } from "node:events";
import { expect, it } from "vitest";
import { Integrations } from "../../apps/api/src/integrations.js";

it("reports unreachable, incompatible, oversized and misconfigured profiles without touching production", async () => {
  const paths: string[] = [];
  const good = {
    status: "ready",
    environment: "test",
    protocolVersion: "1.0",
    application: "App",
    fulfillment: "stub",
    syntheticOnly: true,
  };
  let response: unknown = { ...good, environment: "production" };
  const server = createServer((req, res) => {
    paths.push(req.url ?? "");
    res.setHeader("content-type", "application/json");
    res.end(
      JSON.stringify(
        req.url === "/zecfault/capabilities" ? { protocolVersion: "1.0", capabilities: {} } : response,
      ),
    );
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw Error();
  const profile = { port: address.port, name: "Temporary", id: "offline", timeoutMs: 500 };
  const registry = new Integrations([
    profile,
    { ...profile, id: "missing", tokenEnv: "ZECFAULT_TOKEN_NOT_CONFIGURED" },
  ]);
  const check = async () => (await registry.change({ profile: profile.id, action: "check" })).items[0];
  try {
    const initial = await registry.change({ action: "add", profile: profile.id, name: profile.name });
    expect(initial.items[0]?.status).toBe("Incompatible");
    response = { ...good, protocolVersion: "2.0" };
    expect((await check())?.status).toBe("Incompatible");
    response = "a".repeat(150000);
    expect((await check())?.error).toContain("128 KiB");
    response = good;
    expect((await check())?.status).toBe("Unsupported Capability");
    expect(
      (await registry.change({ action: "add", profile: "missing", name: "Unset" })).items[1]?.status,
    ).toBe("Not Configured");
    expect(paths.every((path) => ["/zecfault/health", "/zecfault/capabilities"].includes(path))).toBe(
      true,
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  expect((await check())?.status).toBe("Connection Failed");
  expect(() => registry.resolve("app:offline")).toThrow();
});
