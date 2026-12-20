import { storeProcess } from "../tests/store-process.js";
import { existsSync } from "node:fs";
import { createServer } from "vite";
import { buildApi } from "../apps/api/src/app.js";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { once } from "node:events";

async function setup() {
  if (existsSync(".env")) process.loadEnvFile();
  process.env.STUDIO_ORIGIN = "http://127.0.0.1:5174";
  const stores: Awaited<ReturnType<typeof storeProcess>>[] = [];
  try {
    if (!process.argv.includes("@live") || process.argv.includes("--grep-invert")) {
      for (const mode of ["secure", "vulnerable"] as const) stores.push(await storeProcess(mode));
    }
  } catch (e) {
    await Promise.all(stores.map((s) => s.close()));
    throw e;
  }
  process.env.ZECFAULT_PROFILES = JSON.stringify(
    stores.map((s, i) => ({
      id: i ? "store-b" : "store-a",
      name: i ? "Example Store B" : "Example Store A",
      port: s.port,
    })),
  );
  const api = await buildApi({ maxRequests: 1100 });
  const web = await createServer({
    root: "apps/web",
    logLevel: "error",
    cacheDir: "../../.studio/vite-test",
    server: { port: 5174, proxy: { "/api": "http://127.0.0.1:3002", "/docs": "http://127.0.0.1:3002" } },
  });
  const close = async () => {
    await web.close();
    await api.close();
    await Promise.all(stores.map((s) => s.close()));
  };
  try {
    await api.listen({ host: "127.0.0.1", port: 3002 });
    await web.listen();
  } catch (err) {
    await close();
    throw err;
  }
  return close;
}
const close = await setup();
try {
  const cli = createRequire(import.meta.url).resolve("@playwright/test/cli");
  const child = spawn(process.execPath, [cli, "test", ...process.argv.slice(2)], { stdio: "inherit" });
  const [code] = await once(child, "exit");
  process.exitCode = code ?? 1;
} finally {
  await close();
}
