import * as parser from "@elemental-zcash/zaddr_wasm_parser/zaddr_wasm_parser_bg.js";
import init from "@elemental-zcash/zaddr_wasm_parser/zaddr_wasm_parser_bg.wasm?init";

const wasm = await init({ "./zaddr_wasm_parser_bg.js": parser });
parser.__wbg_set_wasm(wasm.exports);
(wasm.exports.__wbindgen_start as () => void)();
export { parser };
