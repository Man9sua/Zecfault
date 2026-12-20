import { addressInfo } from "../../../packages/core/src/index.js";
import { classify } from "../../../packages/privacy-engine/src/index.js";
import { type Target, MAX_ZAT, StudioError, txidSchema } from "../../../packages/shared/src/index.js";
import type { CheckoutFactory, InvoiceView } from "../../../packages/test-runner/src/contract.js";

type Invoice = InvoiceView & { expires: number; address: string; amountZat: number };
export function checkoutStorage() {
  return {
    invoices: new Map<string, Invoice>(),
    claimed: new Map<string, string>(),
    parts: new Map<string, number>(),
  };
}
export function sanitizeLog(event: "created" | "rejected" | "submitted" | "status", id?: string) {
  return { event, id };
}

export function checkout(
  mode: Target,
  now = Date.now,
  storage?: ReturnType<typeof checkoutStorage>,
): CheckoutFactory {
  const vulnerable = mode === "vulnerable";
  return ({ syntheticSecret, minConfirmations, confirmMarker }) => {
    const { invoices, claimed, parts } = storage ?? checkoutStorage();
    const logs: unknown[] = [],
      responses: unknown[] = [];
    if (syntheticSecret && !/^SYNTHETIC_KEY_[a-f0-9-]{36}$/.test(syntheticSecret))
      throw new Error("Synthetic markers only");
    if (syntheticSecret) confirmMarker?.(syntheticSecret);
    function read(id: string) {
      const invoice = invoices.get(id);
      if (!invoice) throw new StudioError("INVOICE", "Unknown demo invoice.");
      if (invoice.state !== "CONFIRMED" && now() >= invoice.expires) invoice.state = "EXPIRED";
      return invoice;
    }
    function reply(accepted: boolean, id?: string) {
      const body = { accepted, id, ...(vulnerable ? { debug: syntheticSecret } : {}) };
      responses.push(body);
      return body;
    }
    return {
      create(input) {
        if (input.memo !== undefined && !/^SYNTHETIC_MEMO_[a-f0-9-]{36}$/.test(input.memo))
          throw new Error("Synthetic markers only");
        if (!Number.isSafeInteger(input.amountZat) || input.amountZat <= 0 || input.amountZat > MAX_ZAT)
          return reply(false);
        if (!vulnerable) {
          let allowed = false;
          try {
            allowed = input.network === "testnet" && addressInfo(input.address).sapling;
          } catch {
            allowed = false;
          }
          if (!allowed) {
            logs.push(sanitizeLog("rejected"));
            return reply(false);
          }
        }
        const id = crypto.randomUUID();
        invoices.set(id, {
          state: "CREATED",
          credits: 0,
          creditedZat: 0,
          expires: now() + 900000,
          address: input.address,
          amountZat: input.amountZat,
        });
        logs.push(vulnerable ? { event: "created", id, memo: input.memo } : sanitizeLog("created", id));
        if (input.memo) confirmMarker?.(input.memo);
        return reply(true, id);
      },
      status(id) {
        const { state, credits, creditedZat } = read(id);
        const view = { state, credits, creditedZat };
        logs.push(sanitizeLog("status", id));
        responses.push(view);
        return view;
      },
      submit(id, e) {
        const invoice = read(id);
        logs.push(sanitizeLog("submitted", id));
        if (
          (invoice.state === "EXPIRED" && !(storage && vulnerable)) ||
          e.source !== "FIXTURE" ||
          e.transaction.source !== "FIXTURE"
        )
          return reply(false, id);
        const { transaction: tx, receipt: r } = e;
        if (!vulnerable) {
          if (
            e.network !== "testnet" ||
            tx.network !== e.network ||
            tx.coinbase ||
            classify(tx) !== "Shielded-only" ||
            !r ||
            r.pool !== "sapling" ||
            !txidSchema.safeParse(r.txid).success ||
            r.txid.toLowerCase() !== tx.txid.toLowerCase() ||
            !Number.isSafeInteger(r.index) ||
            r.index < 0 ||
            r.index >= tx.sapling.outputs ||
            (!storage && r.amountZat !== invoice.amountZat) ||
            !Number.isSafeInteger(r.amountZat) ||
            r.amountZat <= 0 ||
            r.amountZat > invoice.amountZat ||
            r.address !== invoice.address ||
            !Number.isSafeInteger(tx.confirmations) ||
            tx.confirmations === null ||
            tx.confirmations < 0 ||
            tx.status !== (tx.confirmations === 0 ? "PENDING" : "CONFIRMED")
          )
            return reply(false, id);
          const key = [e.network, r.txid.toLowerCase(), r.pool, r.index].join("/");
          const owner = claimed.get(key);
          if (owner || invoice.state === "CONFIRMED") return reply(owner === id, id);
          if (tx.confirmations < minConfirmations) {
            invoice.state = "PENDING";
            return reply(true, id);
          }
          const sum = (parts.get(id) ?? 0) + r.amountZat;
          if (sum > invoice.amountZat) return reply(false, id);
          claimed.set(key, id);
          parts.set(id, sum);
          if (sum < invoice.amountZat) {
            invoice.state = "PENDING";
            return reply(true, id);
          }
        }
        invoice.state = "CONFIRMED";
        invoice.credits++;
        invoice.creditedZat += vulnerable ? (r?.amountZat ?? invoice.amountZat) : invoice.amountZat;
        return reply(true, id);
      },
      capture() {
        return { logs: structuredClone(logs), responses: structuredClone(responses) };
      },
    };
  };
}
