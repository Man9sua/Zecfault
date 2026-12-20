import type { ZcashAdapter } from "../../zcash-adapter/src/index.js";
import { analyze } from "../../privacy-engine/src/index.js";
import { StudioError, txidSchema, type Transaction } from "../../shared/src/index.js";

export const demoIds = { shielded: "a".repeat(64), transparent: "b".repeat(64), mixed: "c".repeat(64) };
export function fixture(txid: string): Transaction {
  const shielded = txid === demoIds.shielded || txid === demoIds.mixed;
  const transparent = txid === demoIds.transparent || txid === demoIds.mixed;
  if (!shielded && !transparent)
    throw new StudioError("FIXTURE_MISSING", "Select a known demo TXID.", 404);
  return {
    txid,
    source: "FIXTURE",
    network: "testnet",
    confirmations: 3,
    height: 100,
    status: "CONFIRMED",
    size: null,
    version: 5,
    coinbase: false,
    joinsplits: 0,
    unsupported: false,
    inputs: transparent ? [{ txid: "d".repeat(64), vout: 1 }] : [],
    outputs: transparent
      ? [{ index: 0, valueZat: 100000, script: `76a914${"11".repeat(20)}88ac`, addresses: [] }]
      : [],
    sapling: {
      spends: shielded ? 1 : 0,
      outputs: shielded ? 2 : 0,
      balanceZat: txid === demoIds.mixed ? 110000 : shielded ? 10000 : 0,
    },
    orchard: { actions: 0, balanceZat: 0 },
    ironwood: { actions: 0, balanceZat: 0 },
  };
}
export function inspector(node: ZcashAdapter) {
  const inspect = async (txid: string, source: "LIVE" | "FIXTURE" = "LIVE") => {
    const id = txidSchema.parse(txid).toLowerCase();
    return analyze(source === "FIXTURE" ? fixture(id) : await node.getTransaction(id));
  };
  async function compare(first: string, second: string, source: "LIVE" | "FIXTURE" = "LIVE") {
    const [left, right] = await Promise.all([inspect(first, source), inspect(second, source)]);
    const differences = [
      "classification",
      "version",
      "status",
      "size",
      "confirmations",
      "inputs",
      "outputs",
      "sapling",
      "orchard",
      "ironwood",
      "coinbase",
      "joinsplits",
    ] as const;
    return {
      left,
      right,
      differences: differences.filter((k) => JSON.stringify(left[k]) !== JSON.stringify(right[k])),
    };
  }
  return { inspect, compare };
}
