import { it, expect } from "vitest";
import { checkout, sanitizeLog } from "../../apps/demo-checkout/src/index.js";
import { invoice, payment, walkthrough } from "../../packages/test-runner/src/scenarios.js";
import { minimum } from "../../packages/test-runner/src/contract.js";
import { runSuite } from "../../packages/test-runner/src/index.js";
import { exportReport } from "../../packages/test-runner/src/reports.js";

it("observes the actual lifecycle and replays", async () => {
  const secure = await walkthrough(checkout("secure"));
  expect(secure.map((s) => s.state)).toEqual(["CREATED", "PENDING", "CONFIRMED", "CONFIRMED"]);
  expect(secure.map((s) => s.credits)).toEqual([0, 0, 1, 1]);
  expect((await walkthrough(checkout("vulnerable"))).map((s) => s.credits)).toEqual([0, 1, 2, 3]);
});
it("expires unconfirmed invoices and refuses later credit", async () => {
  let now = 0;
  const app = checkout("secure", () => now)({ minConfirmations: minimum });
  const { id = "" } = await app.create(invoice);
  await app.submit(id, payment(1));
  now = 900000;
  expect((await app.status(id)).state).toBe("EXPIRED");
  expect((await app.submit(id, payment())).accepted).toBe(false);
});
it("distinguishes output identity from transaction identity", async () => {
  const app = checkout("secure")({ minConfirmations: minimum });
  const first = await app.create(invoice),
    second = await app.create(invoice);
  const e = payment();
  await app.submit(first.id ?? "", e);
  expect((await app.submit(second.id ?? "", e)).accepted).toBe(false);
  const upper = e.transaction.txid.toUpperCase();
  expect(
    (
      await app.submit(second.id ?? "", {
        ...e,
        transaction: { ...e.transaction, txid: upper },
        receipt: e.receipt && { ...e.receipt, txid: upper },
      })
    ).accepted,
  ).toBe(false);
  expect(
    (await app.submit(second.id ?? "", { ...e, receipt: e.receipt && { ...e.receipt, index: 1 } }))
      .accepted,
  ).toBe(true);
});
it("uses positive-list logging and excludes captures and markers in every report", async () => {
  expect(Object.keys(sanitizeLog("created", "abc"))).toEqual(["event", "id"]);
  const r = await runSuite(checkout("vulnerable"), { application: "vulnerable" });
  for (const format of ["json", "markdown", "junit", "terminal"] as const) {
    const text = exportReport(r, format);
    expect(text).not.toMatch(/SYNTHETIC_(KEY|MEMO)_|["']debug["']|ztestsapling|secret-extended/i);
    expect(text).toContain("PRIV-002");
    expect(text).toContain("FIXTURE");
  }
  expect(exportReport(r, "junit")).toContain('failures="8"');
});
