import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const browserModule = (name: string) => fileURLToPath(new URL(`./src/demo/${name}.ts`, import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      { find: "node:timers/promises", replacement: browserModule("timers") },
      { find: "./node-parser.js", replacement: browserModule("parser") },
      { find: "../../../apps/fault-proxy/src/index.js", replacement: browserModule("transport") },
    ],
  },
  plugins: [react(), tailwindcss()],
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: { "/api": "http://127.0.0.1:3001", "/docs": "http://127.0.0.1:3001" },
  },
});
