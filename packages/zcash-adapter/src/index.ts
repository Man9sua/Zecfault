import { z } from "zod";
import { MAX_ZAT, txidSchema, type Transaction, StudioError } from "../../shared/src/index.js";
import { checkChain, createRpc, invalid, type Rpc, type RpcOptions } from "./rpc.js";

const index = z.int().nonnegative();
const value = z.int().min(-MAX_ZAT).max(MAX_ZAT);
const components = z.array(z.object({}));
const bundle = z.object({ actions: components, valueBalanceZat: value });
const hex = z.string().regex(/^[0-9a-fA-F]*$/);
const verbose = z.object({
  txid: txidSchema,
  version: z.int().positive(),
  height: z.int().min(-1).nullish(),
  confirmations: index.nullish(),
  in_active_chain: z.boolean().optional(),
  size: index.positive().optional(),
  hex: hex.min(8).max(4000000).optional(),
  coinbase: z.object({ blockHeight: index }).optional(),
  vin: z.array(z.union([z.object({ coinbase: hex }), z.object({ txid: txidSchema, vout: index })])),
  vout: z.array(
    z.object({
      n: index,
      valueZat: value.nonnegative(),
      scriptPubKey: z.object({
        hex,
        addresses: z.array(z.string().regex(/^[a-zA-Z0-9]{1,256}$/)).optional(),
      }),
    }),
  ),
  vShieldedSpend: components.optional(),
  vShieldedOutput: components.optional(),
  valueBalanceZat: value.optional(),
  vjoinsplit: components.optional(),
  orchard: bundle.optional(),
  ironwood: bundle.optional(),
  valuePoolDeltas: z
    .array(z.object({ bundleType: index, bundleVariant: index, valueZat: value }))
    .optional(),
});

export function decodeTransaction(input: unknown, id: string, tip: number): Transaction {
  const parsed = verbose.safeParse(input);
  if (!parsed.success) throw invalid();
  const t = parsed.data;
  const v = t.version;
  const size = t.hex ? t.hex.length / 2 : (t.size ?? null);
  if (
    t.txid.toLowerCase() !== id ||
    (size !== null && !Number.isInteger(size)) ||
    (t.size !== undefined && size !== t.size) ||
    (t.hex && (Buffer.from(t.hex.slice(0, 8), "hex").readUInt32LE() & 0x7fffffff) !== v) ||
    (v >= 4 && (!t.vShieldedSpend || !t.vShieldedOutput || t.valueBalanceZat === undefined)) ||
    (v >= 5 && !t.orchard) ||
    (v >= 6 && !t.ironwood) ||
    (v >= 2 && v <= 4 && !t.vjoinsplit) ||
    t.vout.some((out, i) => out.n !== i || out.scriptPubKey.hex.length % 2 !== 0)
  )
    throw invalid();
  const orphan = t.in_active_chain === false || t.height === -1;
  const height = t.height && t.height > 0 && !orphan ? t.height : null;
  const confirmations = orphan
    ? 0
    : (t.confirmations ?? (height !== null && height <= tip ? tip - height + 1 : null));
  if ((height !== null && confirmations === 0) || (orphan && t.confirmations && t.confirmations > 0))
    throw invalid();
  const pool = (p?: z.infer<typeof bundle>) => ({
    actions: p?.actions.length ?? 0,
    balanceZat: p?.valueBalanceZat ?? 0,
  });
  return {
    source: "LIVE",
    network: "testnet",
    txid: id,
    version: v,
    size,
    height,
    confirmations,
    status: orphan
      ? "ORPHANED"
      : confirmations === null
        ? "UNKNOWN"
        : confirmations > 0
          ? "CONFIRMED"
          : "PENDING",
    coinbase: !!t.coinbase || t.vin.some((i) => "coinbase" in i),
    inputs: t.vin.flatMap((i) => ("coinbase" in i ? [] : [i])),
    outputs: t.vout.map((o) => ({
      index: o.n,
      valueZat: o.valueZat,
      script: o.scriptPubKey.hex,
      addresses: o.scriptPubKey.addresses ?? [],
    })),
    sapling: {
      spends: t.vShieldedSpend?.length ?? 0,
      outputs: t.vShieldedOutput?.length ?? 0,
      balanceZat: t.valueBalanceZat ?? 0,
    },
    orchard: pool(t.orchard),
    ironwood: pool(t.ironwood),
    joinsplits: t.vjoinsplit?.length ?? 0,
    unsupported: v > 7 || !!t.valuePoolDeltas?.some((d) => d.bundleVariant !== 0 || d.bundleType > 4),
    rawHex: t.hex,
  };
}

export interface ZcashAdapter {
  getNetworkStatus(): ReturnType<typeof checkChain>;
  getBlockHeight(): Promise<number>;
  getTransaction(id: string): Promise<Transaction>;
  getTransactionStatus(id: string): Promise<Pick<Transaction, "status" | "confirmations" | "height">>;
}
export function adapter(rpc: Rpc): ZcashAdapter {
  let pending: ReturnType<typeof checkChain> | undefined;
  const getNetworkStatus = () =>
    (pending ??= checkChain(rpc).finally(() => {
      pending = undefined;
    }));
  async function getTransaction(txid: string) {
    const id = txidSchema.parse(txid).toLowerCase();
    const { height } = await getNetworkStatus();
    return decodeTransaction(await rpc("getrawtransaction", [id, 1]), id, height);
  }
  return {
    getNetworkStatus,
    getTransaction,
    getBlockHeight: async () => (await getNetworkStatus()).height,
    async getTransactionStatus(id) {
      const { status, confirmations, height } = await getTransaction(id);
      return { status, confirmations, height };
    },
  };
}
export function liveAdapter(options?: RpcOptions) {
  if (process.env.ZCASH_NETWORK && process.env.ZCASH_NETWORK !== "testnet")
    throw new StudioError("CONFIG", "Live access requires Testnet.");
  return adapter(
    createRpc(
      options ?? {
        endpoint: process.env.ZCASH_RPC_URL,
        apiKey: process.env.ZCASH_RPC_KEY,
        timeout: Number(process.env.ZCASH_TIMEOUT_MS ?? 6500),
      },
    ),
  );
}
