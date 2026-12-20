import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const entry = pathToFileURL(
  createRequire(import.meta.url).resolve("@elemental-zcash/zaddr_wasm_parser"),
);
const glue = "./zaddr_wasm_parser_bg.js";
export const parser = await import(new URL(glue, entry).href);
const module = new WebAssembly.Module(readFileSync(new URL("./zaddr_wasm_parser_bg.wasm", entry)));
const wasm = new WebAssembly.Instance(module, { [glue]: parser });
parser.__wbg_set_wasm(wasm.exports);
(wasm.exports.__wbindgen_start as () => void)();
