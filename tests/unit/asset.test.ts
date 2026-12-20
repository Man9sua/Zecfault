import { it, expect } from "vitest";
import { addressInfo } from "../../packages/core/src/index.js";
import { generateUri, decodeUri } from "../../packages/payment-uri/src/index.js";
const address =
  "u1pg2aaph7jp8rpf6yhsza25722sg5fcn3vaca6ze27hqjw7jvvhhuxkpcg0ge9xh6drsgdkda8qjq5chpehkcpxf87rnjryjqwymdheptpvnljqqrjqzjwkc2ma6hcq666kgwfytxwac8eyex6ndgr6ezte66706e3vaqrd25dzvzkc69kw0jgywtd0cmq52q5lkw6uh7hyvzjse8ksx";
const asset =
  "AEcnAAAAAAAAAADerb7v3q2-796tvu_erb7v3q2-796tvu_erb7v3q2-7xEiM0RVZneImQCqu8zd7v8AESIzRFVmd4iZqrvM3e7_";
it("decodes the official ZIP 321 asset envelope using integer units", () => {
  expect(addressInfo(address, "mainnet").orchard).toBe(true);
  const request = generateUri([{ address, asset }], "mainnet");
  expect(request.payments[0]?.assetUnits).toBe("10055");
  expect(() => decodeUri(`${request.uri}&amount=1`, "mainnet")).toThrow();
  expect(() => generateUri([{ address, asset: `B${asset.slice(1)}` }], "mainnet")).toThrow();
});
