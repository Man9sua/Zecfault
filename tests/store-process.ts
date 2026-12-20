import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
export async function storeProcess(mode: "secure" | "vulnerable") {
  const child = spawn(
    process.execPath,
    ["--import", "tsx", "apps/example-store/src/server.ts", mode, "0"],
    {
      windowsHide: true,
      stdio: ["ignore", "pipe", "inherit"],
      env: { ...process.env, ZECFAULT_STORE_TOKEN: "" },
    },
  );
  const lines = createInterface({ input: child.stdout });
  const exit = once(child, "exit");
  try {
    const [line] = await Promise.race([
      once(lines, "line", { signal: AbortSignal.timeout(12000) }),
      exit,
    ]);
    const port = Number(String(line).match(/127\.0\.0\.1:(\d+)/)?.[1]);
    if (!port) throw Error("Example store failed to start");
    return {
      port,
      async close() {
        if (child.exitCode === null) child.kill();
        await exit;
      },
    };
  } catch (err) {
    child.kill();
    throw err;
  } finally {
    lines.close();
  }
}
