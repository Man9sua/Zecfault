import { useState, useRef } from "react";
import QRCode from "qrcode";
import type { Payment, RequestDetails } from "../../../packages/payment-uri/src/index.js";
import { testnetSamples } from "../../../packages/shared/src/index.js";
import { api, Heading, Button, CodeBlock, Copy, Problem, downloadJson } from "./common.js";
import { Icon } from "./Icon.js";

export function Lab() {
  const [generate, mode] = useState(true);
  const [rows, setRows] = useState([1]);
  const seq = useRef(1);
  const [busy, setBusy] = useState(false);
  const [data, setData] = useState<RequestDetails>();
  const [error, setError] = useState<Error | null>(null);
  const [qr, setQr] = useState("");
  function clear() {
    setData(undefined);
    setError(null);
    setQr("");
  }
  async function submit(form: HTMLFormElement) {
    clear();
    setBusy(true);
    const fields = new FormData(form);
    const value = (k: string) => String(fields.get(k) ?? "");
    try {
      const payments = rows.map((i) => {
        const p: Payment = { address: value(`address${i}`) };
        for (const key of ["amount", "label", "memo", "message", "asset", "memoBase64"] as const) {
          const v = value(key + i);
          if (v) p[key] = v;
        }
        return p;
      });
      const input = { uri: value("uri") };
      if (!generate) await api("payment-uri/validate", input);
      const details = await api<RequestDetails>(
        generate ? "payment-uri/generate" : "payment-uri/decode",
        generate ? { payments } : input,
      );
      setData(details);
      if (details.uri.length <= 2953)
        try {
          setQr(
            await QRCode.toDataURL(details.uri, { margin: 4, width: 320, errorCorrectionLevel: "L" }),
          );
        } catch {
          setQr("");
        }
    } catch (e) {
      setError(e as Error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Heading title="Payment Lab">
        Create or validate a ZIP-321 payment request for Testnet. This tool never sends funds.
      </Heading>
      <div className="pair payment">
        <form
          autoComplete="off"
          onChange={clear}
          onSubmit={(e) => {
            e.preventDefault();
            void submit(e.currentTarget);
          }}
        >
          <fieldset disabled={busy}>
            <div className="tabs">
              <label className="radio-tab">
                <input type="radio" checked={generate} onChange={() => mode(true)} name="mode" />
                Generate
              </label>
              <label className="radio-tab">
                <input type="radio" checked={!generate} onChange={() => mode(false)} name="mode" />
                Validate and decode
              </label>
            </div>
            {generate ? (
              rows.map((row, i) => (
                <div key={row} className="stack">
                  <div className="row">
                    <h3>{rows.length > 1 ? `Payment ${i + 1}` : "Payment details"}</h3>
                    <div className="inline">
                      <Button
                        className="ghost small"
                        onClick={(e) => {
                          const address = e.currentTarget.form?.elements.namedItem(`address${row}`);
                          if (address instanceof HTMLInputElement) {
                            address.value = testnetSamples.sapling;
                            address.focus();
                            clear();
                          }
                        }}
                      >
                        Use example
                      </Button>
                      <Copy text={testnetSamples.sapling} label="Copy example" compact />
                      {rows.length > 1 && (
                        <button
                          type="button"
                          className="secondary small"
                          onClick={() => {
                            setRows(rows.filter((n) => n !== row));
                            clear();
                          }}
                        >
                          Remove payment {i + 1}
                        </button>
                      )}
                    </div>
                  </div>
                  <label>
                    Recipient address
                    <input
                      required
                      name={`address${row}`}
                      placeholder="utest1…, ztestsapling1…, tm… or t2…"
                      maxLength={2048}
                      className="mono"
                    />
                  </label>
                  <div className="grid md:grid-cols-2 gap-4">
                    <label>
                      Amount (ZEC)
                      <input
                        inputMode="decimal"
                        pattern="[0-9]+([.][0-9]{1,8})?"
                        name={`amount${row}`}
                        placeholder="0.00000001"
                      />
                    </label>
                    <label>
                      Memo
                      <input
                        name={`memo${row}`}
                        maxLength={512}
                        placeholder="Optional · up to 512 UTF-8 bytes"
                      />
                    </label>
                  </div>
                  <details>
                    <summary>Label, message, binary memo and asset</summary>
                    <label>
                      Label
                      <input name={`label${row}`} maxLength={4096} placeholder="Optional" />
                    </label>
                    <label>
                      Message
                      <input name={`message${row}`} />
                    </label>
                    <label>
                      Binary memo in base64url (leave text memo blank)
                      <input name={`memoBase64${row}`} />
                    </label>
                    <label>
                      Version 0 req-asset in base64url (leave amount blank)
                      <input name={`asset${row}`} />
                    </label>
                  </details>
                </div>
              ))
            ) : (
              <label>
                Payment URI
                <textarea
                  className="mono"
                  name="uri"
                  required
                  placeholder="zcash:…"
                  rows={4}
                  maxLength={32768}
                />
              </label>
            )}
            <p className="warning">
              Use test data only. URIs, QR codes and exports expose request fields, including unencrypted
              memos.
            </p>
            <div className="inline">
              <button type="submit">
                {busy ? "Checking…" : generate ? "Generate URI" : "Validate URI"}
              </button>
              {generate && (
                <button
                  type="button"
                  disabled={rows.length >= 256}
                  className="secondary"
                  onClick={() => {
                    setRows([...rows, ++seq.current]);
                    clear();
                  }}
                >
                  + Add payment
                </button>
              )}
              <button
                type="reset"
                className="secondary"
                onClick={() => {
                  setRows([1]);
                  clear();
                  mode(true);
                }}
              >
                Clear
              </button>
            </div>
          </fieldset>
        </form>
        {!data ? (
          <section className="preview">
            <h2>
              <Icon name="terminal" />
              Request preview
            </h2>
            <Problem error={error} />
            {!error && (
              <p>
                {busy
                  ? "Checking request…"
                  : generate
                    ? "Generate a URI to see the QR code and decoded fields."
                    : "Validate a URI to review its recipients and amounts."}
              </p>
            )}
          </section>
        ) : (
          <section className="reveal preview">
            <div className="row">
              <h2>Valid Testnet request</h2>
              <div className="row">
                <Copy text={data.uri} label="Copy URI" />
                <button
                  className="secondary small"
                  type="button"
                  onClick={() => downloadJson("zcash-request.json", data)}
                >
                  Export JSON
                </button>
              </div>
            </div>
            {data.warnings.map((s) => (
              <p className="warning" key={s}>
                {s}
              </p>
            ))}
            <pre>{data.uri}</pre>
            {qr ? (
              <img width="260" height="260" alt="Payment request QR code" src={qr} />
            ) : (
              <p>URI exceeds QR capacity. Use the URI or JSON export.</p>
            )}
            {data.payments.map((p) => (
              <details open key={p.index}>
                <summary>
                  Index {p.index} · {p.kind} ·{" "}
                  {p.zatoshis !== undefined
                    ? `${p.zatoshis} zat`
                    : p.assetUnits
                      ? `${p.assetUnits} asset units`
                      : "No fixed amount"}
                </summary>
                <CodeBlock text={p.address} label="Copy address" />
                {p.label !== undefined && <p>Label · {p.label}</p>}
                {p.message !== undefined && <p>Message · {p.message}</p>}
                {p.memoBase64 !== undefined && <p>Memo · {p.memo ?? `Binary ${p.memoBase64}`}</p>}
              </details>
            ))}
          </section>
        )}
      </div>
    </>
  );
}
