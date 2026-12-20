import { buildApi } from "./app.js";
import { publicError } from "../../../packages/shared/src/index.js";
try {
  const app = await buildApi({
    logging: true,
    historyDirectory: process.env.ZECFAULT_HISTORY === "memory" ? undefined : ".studio",
  });
  const host = process.env.STUDIO_CONTAINER === "1" ? "0.0.0.0" : "127.0.0.1";
  await app.listen({ host, port: 3001 });
  for (const name of ["SIGTERM", "SIGINT"] as const)
    process.once(name, async () => {
      await app.close();
    });
} catch (e) {
  console.error("API startup failed.", publicError(e).message);
  process.exitCode = 1;
}
