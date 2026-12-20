import { z } from "zod";
import { base64url } from "../../shared/src/encoding.js";
import { addressInfo, zatoshis } from "../../core/src/index.js";
import { MAX_URI, MAX_ZAT, networkSchema, StudioError, type Network } from "../../shared/src/index.js";

const field = z.string().max(MAX_URI);
export const paymentSchema = z.strictObject({
  address: z.string().min(1).max(2048),
  amount: field.optional(),
  memo: field.optional(),
  memoBase64: field.optional(),
  label: field.optional(),
  message: field.optional(),
  asset: field.optional(),
});
export const generateSchema = z.strictObject({
  payments: z.array(paymentSchema).min(1).max(256),
  network: networkSchema.optional(),
});
export const decodeSchema = z.strictObject({ uri: field.min(1), network: networkSchema.optional() });
export type Payment = z.infer<typeof paymentSchema>;
const error = (message: string) => new StudioError("ZIP321", message);
function decode64(s: string, limit: number) {
  if (s.length > Math.ceil((limit * 4) / 3) || !/^[a-zA-Z0-9_-]*$/.test(s) || s.length % 4 === 1)
    throw error("Invalid or oversized unpadded base64url field.");
  const raw = atob(s.replaceAll("-", "+").replaceAll("_", "/"));
  const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0));
  if (bytes.length > limit || base64url(bytes) !== s)
    throw error("Invalid or oversized unpadded base64url field.");
  return bytes;
}
function textValue(s: string) {
  if (!/^(?:[A-Za-z0-9._~!$'()*+,;:@-]|%[0-9A-Fa-f]{2})*$/.test(s))
    throw error("Invalid query character or percent encoding.");
  try {
    return decodeURIComponent(s);
  } catch {
    throw error("Invalid UTF-8 text.");
  }
}
function encodeText(s: string) {
  try {
    return encodeURIComponent(s);
  } catch {
    throw error("Invalid Unicode text.");
  }
}
function parseFields(uri: string) {
  const match = /^zcash:([a-zA-Z0-9]*)(?:\?([^#\s]*))?$/i.exec(uri);
  if (!match || uri.length > MAX_URI) throw error("Enter a valid zcash: URI up to 32 KiB.");
  const groups = new Map<number, Map<string, string>>();
  function add(index: number, name: string, value: string) {
    const fields = groups.get(index) ?? new Map<string, string>();
    if (fields.has(name)) throw error(`Duplicate parameter at payment index ${index}.`);
    fields.set(name, value);
    groups.set(index, fields);
  }
  if (match[1]) add(0, "address", match[1]);
  for (const part of (match[2] ?? "").split("&")) {
    if (!part) continue;
    const param = /^([a-zA-Z][a-zA-Z0-9+-]*)(?:\.([1-9][0-9]{0,3}))?(?:=(.*))?$/.exec(part);
    if (!param?.[1]) throw error("Invalid parameter name or index.");
    const name = param[1].toLowerCase(),
      value = param[3];
    const known = ["address", "amount", "memo", "message", "label", "req-asset"].includes(name);
    if (name.startsWith("req-") && !known) throw error("Unsupported required parameter.");
    if (known && value === undefined) throw error("Missing parameter value.");
    add(
      Number(param[2] ?? 0),
      name,
      !known || name === "message" || name === "label" ? textValue(value ?? "") : (value ?? ""),
    );
  }
  if (!groups.size || groups.size > 256) throw error("Provide 1–256 payments.");
  return [...groups.entries()].sort(([a], [b]) => a - b);
}
export function decodeUri(uri: string, network: Network = "testnet") {
  let total = 0n;
  const warnings = new Set<string>();
  const payments = parseFields(uri).map(([index, fields]) => {
    const address = fields.get("address");
    if (!address) throw error(`Missing address at payment index ${index}.`);
    const info = addressInfo(address, network);
    const amount = fields.get("amount"),
      asset = fields.get("req-asset");
    const label = fields.get("label"),
      message = fields.get("message"),
      memoBase64 = fields.get("memo");
    let memo: string | undefined, assetUnits: string | undefined;
    if (asset !== undefined) {
      const bytes = decode64(asset, 75);
      if (
        amount !== undefined ||
        !info.orchard ||
        bytes.length !== 75 ||
        bytes[0] !== 0 ||
        bytes[9] !== 0 ||
        bytes[10] !== 0
      )
        throw error("Use a version 0 asset envelope with an Orchard receiver and omit amount.");
      assetUnits = new DataView(bytes.buffer).getBigUint64(1, true).toString();
      warnings.add("Asset syntax only. Verify the issuer, asset ID and wallet support independently.");
    }
    if (memoBase64 !== undefined) {
      if (!info.shielded) throw error("Transparent recipients cannot receive memos.");
      const bytes = decode64(memoBase64, 512);
      try {
        memo = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
      } catch {
        memo = undefined;
      }
      warnings.add(
        "URI memo encoding provides no encryption. Anyone with the URI or QR can read the bytes.",
      );
    }
    if (!info.shielded)
      warnings.add("Transparent recipient. Output amounts and scripts can be linked on chain.");
    else if (info.transparent)
      warnings.add("Unified address includes a transparent receiver. Check wallet receiver selection.");
    if (
      label !== undefined ||
      message !== undefined ||
      fields.size >
        [address, amount, label, message, asset, memoBase64].filter((x) => x !== undefined).length
    )
      warnings.add(
        "Request fields may contain sensitive information. Remove personal details before sharing.",
      );
    const zat = amount === undefined ? undefined : zatoshis(amount);
    total += zat ?? 0n;
    if (total > BigInt(MAX_ZAT)) throw error("Combined ZEC amount exceeds the monetary limit.");
    return {
      index,
      address,
      kind: info.kind,
      amount,
      zatoshis: zat?.toString(),
      label,
      message,
      memoBase64,
      memo,
      asset,
      assetUnits,
    };
  });
  return { network, uri, payments, warnings: [...warnings] };
}
export function generateUri(input: Payment[], network: Network = "testnet") {
  const { payments } = generateSchema.parse({ payments: input, network });
  const parts: string[] = [];
  let path = "";
  payments.forEach((p, i) => {
    const suffix = i ? `.${i}` : "";
    addressInfo(p.address, network);
    if (payments.length === 1) path = p.address;
    else parts.push(`address${suffix}=${p.address}`);
    if (p.amount !== undefined) {
      zatoshis(p.amount);
      parts.push(`amount${suffix}=${p.amount}`);
    }
    if (p.asset !== undefined) {
      decode64(p.asset, 75);
      parts.push(`req-asset${suffix}=${p.asset}`);
    }
    if (p.memo !== undefined && p.memoBase64 !== undefined)
      throw error("Supply text or binary memo only.");
    if (p.memo !== undefined) encodeText(p.memo);
    const memo =
      p.memoBase64 ?? (p.memo !== undefined ? base64url(new TextEncoder().encode(p.memo)) : undefined);
    if (memo !== undefined) {
      decode64(memo, 512);
      parts.push(`memo${suffix}=${memo}`);
    }
    for (const key of ["label", "message"] as const)
      if (p[key] !== undefined) parts.push(`${key + suffix}=${encodeText(p[key])}`);
  });
  return decodeUri(`zcash:${path}${parts.length ? `?${parts.join("&")}` : ""}`, network);
}
export type RequestDetails = ReturnType<typeof decodeUri>;
