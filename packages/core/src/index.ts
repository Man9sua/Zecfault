import { MAX_ZAT, StudioError, type Network } from "../../shared/src/index.js";
import { parser } from "./node-parser.js";

const kinds = ["sapling", "unified", "p2pkh", "p2sh", "tex"] as const;
export function addressInfo(address: string, expected: Network = "testnet") {
  const invalid = () =>
    new StudioError("ADDRESS", "Invalid or unsupported address. Check encoding and checksum.");
  if (!/^[a-zA-Z0-9]{1,2048}$/.test(address)) throw invalid();
  let kind: (typeof kinds)[number], receivers: Record<string, string | undefined>;
  try {
    if (!parser.is_valid_zcash_address(address)) throw invalid();
    kind = parser.get_zcash_address_type(address);
    if (!kinds.includes(kind)) throw invalid();
    receivers = parser.get_address_receivers(address);
  } catch {
    throw invalid();
  }
  const network =
    /^(tm|t2)/.test(address) || /^(ztestsapling|utest|textest)1/i.test(address)
      ? "testnet"
      : /^(t1|t3)/.test(address) || /^(zs|u|tex)1/i.test(address)
        ? "mainnet"
        : null;
  if (!network) throw invalid();
  if (network !== expected)
    throw new StudioError(
      "NETWORK_MISMATCH",
      `Address network mismatch. Use an address for ${expected}.`,
    );
  const shielded = !!(receivers.sapling || receivers.orchard);
  if (kind === "unified" && !shielded) throw invalid();
  return {
    network,
    kind,
    shielded,
    sapling: !!receivers.sapling,
    orchard: !!receivers.orchard,
    transparent: !!(receivers.p2pkh || receivers.p2sh),
  };
}

export function zatoshis(amount: string): bigint {
  if (!/^[0-9]+(?:\.[0-9]{1,8})?$/.test(amount))
    throw new StudioError("AMOUNT", "Use decimal ZEC with up to eight fractional digits.");
  const [whole = "0", fraction = ""] = amount.split(".");
  const value = BigInt(whole) * 100000000n + BigInt(fraction.padEnd(8, "0"));
  if (value > BigInt(MAX_ZAT)) throw new StudioError("AMOUNT", "Amount exceeds 21 million ZEC.");
  return value;
}
