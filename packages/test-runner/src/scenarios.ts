import { testnetSamples } from "../../shared/src/index.js";
import { fixture, demoIds } from "../../transaction-inspector/src/index.js";
import { amount, minimum, type CheckoutFactory, type Evidence, type InvoiceInput } from "./contract.js";

export const invoice: InvoiceInput = {
  address: testnetSamples.sapling,
  amountZat: amount,
  network: "testnet",
};
export function payment(
  confirmations = minimum,
  amountZat = amount,
  txid = demoIds.shielded,
): Extract<Evidence, { source: "FIXTURE" }> {
  const transaction = fixture(txid);
  return {
    source: "FIXTURE",
    network: "testnet",
    transaction: {
      ...transaction,
      confirmations,
      status: confirmations ? "CONFIRMED" : "PENDING",
      height: confirmations ? transaction.height : null,
    },
    receipt: { txid, pool: "sapling", index: 0, address: invoice.address, amountZat },
  };
}

export async function walkthrough(factory: CheckoutFactory) {
  const app = factory({ minConfirmations: minimum });
  const { id } = await app.create(invoice);
  if (!id) throw new Error("Demo unavailable");
  const steps = [{ action: "Create invoice", ...(await app.status(id)) }];
  for (const [action, proof] of [
    ["1 confirmation", payment(1)],
    ["3 confirmations", payment()],
    ["Replay same output", payment()],
  ] as const) {
    await app.submit(id, proof);
    steps.push({ action, ...(await app.status(id)) });
  }
  return steps;
}
