import { describe, it, expect } from "vitest";
import { testnetSamples as samples } from "../../packages/shared/src/index.js";
import { addressInfo, zatoshis } from "../../packages/core/src/index.js";
import { generateUri, decodeUri } from "../../packages/payment-uri/src/index.js";
import { demoIds, fixture } from "../../packages/transaction-inspector/src/index.js";
import { analyze, classify } from "../../packages/privacy-engine/src/index.js";
const { sapling, transparent, unified } = samples;
describe("ZIP 321", () => {
  it("decodes and regenerates the official single-payment example", () => {
    const uri =
      "zcash:ztestsapling10yy2ex5dcqkclhc7z7yrnjq2z6feyjad56ptwlfgmy77dmaqqrl9gyhprdx59qgmsnyfska2kez?amount=1&memo=VGhpcyBpcyBhIHNpbXBsZSBtZW1vLg&message=Thank%20you%20for%20your%20purchase";
    const req = decodeUri(uri);
    expect(req.payments[0]).toMatchObject({
      memo: "This is a simple memo.",
      message: "Thank you for your purchase",
      zatoshis: "100000000",
    });
    expect(
      generateUri([
        {
          address: sapling,
          amount: "1",
          memo: req.payments[0]?.memo,
          message: req.payments[0]?.message,
        },
      ]).uri,
    ).toBe(uri);
  });
  it("parses the official Unicode multi-payment example", () => {
    const uri =
      "zcash:?address=tmEZhbWHTpdKMw5it8YDspUXSMGQyFwovpU&amount=123.456&address.1=ztestsapling10yy2ex5dcqkclhc7z7yrnjq2z6feyjad56ptwlfgmy77dmaqqrl9gyhprdx59qgmsnyfska2kez&amount.1=0.789&memo.1=VGhpcyBpcyBhIHVuaWNvZGUgbWVtbyDinKjwn6aE8J-PhvCfjok";
    const req = decodeUri(uri);
    expect(req.payments[1]?.memo).toBe("This is a unicode memo ✨🦄🏆🎉");
    expect(req.payments[0]?.zatoshis).toBe("12345600000");
    expect(req.warnings).toHaveLength(2);
  });
  it("keeps sparse indices, literal plus signs, binary bytes and optional extensions", () => {
    expect(
      decodeUri(`zcash:?memo.9=_w&label.9=A+B&address.9=${sapling}&extra.9=hello`).payments[0],
    ).toMatchObject({ index: 9, label: "A+B", memoBase64: "_w", memo: undefined });
    const generated = generateUri([
      { address: transparent },
      { address: sapling, label: "a&b", memoBase64: "_w" },
    ]);
    expect(generated.uri).toContain("label.1=a%26b");
  });
  it.each([
    "amount=1&amount=2",
    "amount=2.",
    "amount=.2",
    "amount=1.000000001",
    "amount=-1",
    "amount=1e4",
    "amount=21000001",
    "amount=1%2E2",
    "memo=xx",
    "memo=a+b",
    "memo=AA=",
    `memo=${Buffer.alloc(513).toString("base64url")}`,
    "message=%80",
    "label=%",
    "message=bad?",
    "req-foo",
    "amount.1=1",
    `address.01=${sapling}`,
    `address=${transparent}`,
    "req-asset=AA",
    "extra&extra",
  ])("rejects invalid request %#", (params) => {
    expect(() => decodeUri(`zcash:${sapling}?${params}`)).toThrow();
  });
  it("rejects parameter injection and transparent memos", () => {
    expect(() => generateUri([{ address: sapling, amount: "1&label=leak" }])).toThrow();
    expect(() => decodeUri(`zcash:${transparent}?memo=`)).toThrow();
    expect(() => generateUri([{ address: sapling, memo: "🔥".repeat(129) }])).toThrow();
  });
  it("checks kind, checksum and network", () => {
    expect(addressInfo(unified).kind).toBe("unified");
    expect(addressInfo("textest1qyqszqgpqyqszqgpqyqszqgpqyqszqgpfcjgfy").kind).toBe("tex");
    expect(addressInfo("t1Hsc1LR8yKnbbe3twRp88p6vFfC5t7DLbs", "mainnet").transparent).toBe(true);
    expect(() => addressInfo("t1Hsc1LR8yKnbbe3twRp88p6vFfC5t7DLbs")).toThrow(/mismatch/);
    expect(() => addressInfo(`${unified.slice(0, -1)}q`)).toThrow();
    expect(() => addressInfo(`${sapling}q`)).toThrow();
    expect(() => addressInfo(`${transparent.slice(0, -1)}Q`)).toThrow();
  });
  it("handles the exact monetary bounds", () => {
    expect(zatoshis("000.00000001")).toBe(1n);
    expect(zatoshis("21000000.00000000")).toBe(2100000000000000n);
    expect(() => zatoshis("21000000.00000001")).toThrow();
    expect(() =>
      generateUri([
        { address: sapling, amount: "21000000" },
        { address: transparent, amount: "0.00000001" },
      ]),
    ).toThrow();
  });
});
it("distinguishes structures without inferring shielded recipients", () => {
  expect(classify(fixture(demoIds.shielded))).toBe("Shielded-only");
  expect(classify(fixture(demoIds.transparent))).toBe("Transparent-only");
  const tx = analyze(fixture(demoIds.mixed));
  expect(tx.classification).toBe("Mixed");
  expect(tx.findings.map((f) => f.id)).toEqual(["OBS-001", "OBS-002", "OBS-003"]);
  expect(classify({ ...tx, unsupported: true })).toBe("Unknown");
  expect(classify({ ...tx, joinsplits: 1 })).toBe("Unknown");
});
