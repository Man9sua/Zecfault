import { z } from "zod";
import { addressInfo, zatoshis } from "../../core/src/index.js";
import { txidSchema, MAX_ZAT, StudioError } from "../../shared/src/index.js";
import { checkChain, createRpc, invalid, type Rpc } from "./rpc.js";

export const expectedPayment = z.strictObject({
  txid: txidSchema,
  address: z.string(),
  amount: z.string(),
  pool: z.enum(["sapling", "orchard"]),
  index: z.int().nonnegative(),
  minConfirmations: z.int().positive(),
});
const output = z.object({
  pool: z.string(),
  address: z.string().optional(),
  output: z.int().nonnegative().optional(),
  action: z.int().nonnegative().optional(),
  outgoing: z.boolean(),
  valueZat: z.int().nonnegative().max(MAX_ZAT),
});
const walletTx = z.object({ txid: txidSchema, outputs: z.array(output) });
const publicTx = z.object({
  txid: txidSchema,
  confirmations: z.int(),
  in_active_chain: z.boolean().optional(),
});
const skipped = (reason: string) => ({ source: "UNAVAILABLE", status: "SKIP", reason }) as const;

export async function verifyReceipt(input: z.infer<typeof expectedPayment>, rpc?: Rpc) {
  const expected = expectedPayment.parse(input);
  const info = addressInfo(expected.address);
  const amount = zatoshis(expected.amount);
  if (amount === 0n || !info[expected.pool])
    throw new StudioError("PAYMENT", "Use a compatible shielded address and a positive amount.");
  if (!rpc) return skipped("An authorized Testnet wallet is not configured.");
  const id = expected.txid.toLowerCase();
  try {
    await checkChain(rpc);
    const tx = walletTx.safeParse(await rpc("z_viewtransaction", [id]));
    const raw = publicTx.safeParse(await rpc("getrawtransaction", [id, 1]));
    if (!tx.success || !raw.success || tx.data.txid !== id || raw.data.txid !== id) throw invalid();
    const outputs = tx.data.outputs.filter(
      (o) => o.pool === expected.pool && (o.pool === "sapling" ? o.output : o.action) === expected.index,
    );
    const [o] = outputs;
    if (!o || outputs.length !== 1 || !o.address)
      return skipped("No unambiguous address-bearing wallet output at this index.");
    const matched =
      !o.outgoing &&
      o.address === expected.address &&
      BigInt(o.valueZat) === amount &&
      raw.data.in_active_chain !== false &&
      raw.data.confirmations >= expected.minConfirmations;
    return {
      source: "LIVE",
      status: matched ? "PASS" : "FAIL",
      reason: matched
        ? "Incoming wallet output and confirmations matched."
        : "Wallet output or confirmation policy did not match.",
    } as const;
  } catch (e) {
    if (
      e instanceof StudioError &&
      [
        "TX_UNAVAILABLE",
        "UNSUPPORTED_RPC",
        "UNAVAILABLE",
        "CONNECTION",
        "TIMEOUT",
        "RATE_LIMIT",
      ].includes(e.code)
    )
      return skipped("Wallet evidence unavailable. Check synchronization, indexing and RPC support.");
    throw e;
  }
}
export function walletFromEnv() {
  const {
    ZCASH_WALLET_URL: endpoint,
    ZCASH_WALLET_USER: user,
    ZCASH_WALLET_PASSWORD: password,
  } = process.env;
  if (!endpoint || !user || !password) return undefined;
  return createRpc({ endpoint, walletAuth: { user, password } });
}
