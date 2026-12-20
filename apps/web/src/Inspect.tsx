import { Link } from "react-router-dom";
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  api,
  Button,
  CodeBlock,
  Copy,
  Heading,
  Loading,
  prefersFixture,
  Problem,
  Tag,
  useResource,
} from "./common.js";
import type { Inspection } from "../../../packages/shared/src/index.js";
import { observedTxid, observedTransfer, observedOrchard } from "../../../packages/shared/src/index.js";

import { Icon } from "./Icon.js";

const fields = [
  "classification",
  "version",
  "status",
  "size",
  "confirmations",
  "inputs",
  "outputs",
  "sapling",
  "orchard",
  "ironwood",
  "coinbase",
  "joinsplits",
] as const;
function summarize(tx: Inspection, key: (typeof fields)[number]) {
  switch (key) {
    case "inputs":
    case "outputs":
      return tx[key].length;
    case "sapling":
      return `${tx.sapling.spends} spends · ${tx.sapling.outputs} outputs · ${tx.sapling.balanceZat} zat`;
    case "orchard":
    case "ironwood":
      return `${tx[key].actions} actions · ${tx[key].balanceZat} zat`;
    case "coinbase":
      return tx[key] ? "Yes" : "No";
    default:
      return tx[key] ?? "Unknown";
  }
}
function Differences({
  left,
  right,
  changes,
}: {
  left: Inspection;
  right: Inspection;
  changes: string[];
}) {
  const [only, set] = useState(false);
  return (
    <section className="reveal">
      <div className="row">
        <h2>
          <Icon name="swap" />
          Different fields
        </h2>
        <label className="check switch">
          <input
            type="checkbox"
            role="switch"
            aria-checked={only}
            checked={only}
            onChange={(e) => set(e.target.checked)}
          />
          Differences only
        </label>
      </div>
      <p>{changes.join(", ") || "No differences in compared fields."}</p>
      {(!only || changes.length > 0) && (
        <div className="scroll">
          <table className="differences">
            <thead>
              <tr>
                <th>Field</th>
                <th>First TXID · {left.txid.slice(0, 10)}…</th>
                <th>Second TXID · {right.txid.slice(0, 10)}…</th>
              </tr>
            </thead>
            <tbody>
              {fields
                .filter((f) => !only || changes.includes(f))
                .map((field) => (
                  <tr key={field} data-changed={changes.includes(field)}>
                    <th>
                      {field} {changes.includes(field) && "≠"}
                    </th>
                    {[left, right].map((tx, i) => (
                      <td key={i === 0 ? "first" : "second"}>
                        {summarize(tx, field)}
                        {(field === "inputs" || field === "outputs") &&
                          changes.includes(field) &&
                          tx[field].length > 0 && (
                            <details>
                              <summary>View {field}</summary>
                              <CodeBlock text={JSON.stringify(tx[field], null, 2)} />
                            </details>
                          )}
                      </td>
                    ))}
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Details({ tx }: { tx: Inspection }) {
  return (
    <section className="inspection reveal">
      <div className="row">
        <h2>{tx.classification}</h2>
        <Tag value={tx.source === "LIVE" ? "LIVE_TESTNET" : tx.source} />
      </div>
      <CodeBlock text={tx.txid} label="Copy TXID" />
      <dl>
        {Object.entries({
          Network: tx.network,
          Version: tx.version,
          Type: tx.coinbase ? "Coinbase" : "Standard",
          Block: tx.height ?? "Unavailable",
          Status: tx.status,
          Confirmations: tx.confirmations ?? "Unknown",
        }).map(([key, value]) => (
          <div key={key}>
            <dt>{key}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <details>
        <summary>Technical details</summary>
        <p className="mono">
          Bytes · {tx.size ?? "Unknown"} / JoinSplits · {tx.joinsplits}
        </p>
      </details>
      <details>
        <summary>
          Transparent inputs ({tx.inputs.length}) and outputs ({tx.outputs.length})
        </summary>
        {tx.inputs.map((i) => (
          <div key={i.txid + i.vout} className="inline">
            <code>
              Input {i.txid} / {i.vout}
            </code>
            <Copy compact label="Copy input TXID" text={i.txid} />
          </div>
        ))}
        {tx.outputs.map((o) => (
          <div key={o.index}>
            <b>
              Output {o.index} · {o.valueZat} zat
            </b>
            {o.addresses.map((address) => (
              <CodeBlock key={address} text={address} label="Copy address" />
            ))}
            <code>Script {o.script}</code>
          </div>
        ))}
        {!tx.inputs.length && !tx.outputs.length && <p>No standard transparent transfers.</p>}
      </details>
      <h3>Shielded components</h3>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Pool</th>
              <th>Structure</th>
              <th>Balance (zat)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Sapling</td>
              <td>
                {tx.sapling.spends} spends, {tx.sapling.outputs} outputs
              </td>
              <td>{tx.sapling.balanceZat}</td>
            </tr>
            <tr>
              <td>Orchard</td>
              <td>{tx.orchard.actions} actions</td>
              <td>{tx.orchard.balanceZat}</td>
            </tr>
            <tr>
              <td>Ironwood</td>
              <td>{tx.ironwood.actions} actions</td>
              <td>{tx.ironwood.balanceZat}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p>Actions can include padding or change. Balances show net movements.</p>
      <h3>Privacy findings</h3>
      {tx.findings.map((f) => (
        <details key={f.id}>
          <summary>
            <Tag value={f.severity} /> {f.title}
          </summary>
          <p>
            {f.id} · {f.explanation}
          </p>
          <code>{f.evidence}</code>
          <p>{f.recommendation}</p>
          <small>{f.confidence}</small>
        </details>
      ))}
      {tx.rawHex && (
        <details>
          <summary>Raw transaction</summary>
          <CodeBlock text={tx.rawHex} label="Copy hex" />
        </details>
      )}
    </section>
  );
}

export function Inspect({ compare = false }: { compare?: boolean }) {
  const initialTx = compare
    ? ""
    : (new URLSearchParams(location.search).get("txid")?.match(/^[0-9a-fA-F]{64}$/)?.[0] ?? "");
  const [demo, setDemo] = useState(() => (initialTx ? false : prefersFixture()));
  const fixtures = useResource<{ ids: Record<string, string> }>("fixtures", demo);
  const [ids, setIds] = useState<string[]>([initialTx, ""]);
  const source = demo ? "FIXTURE" : "LIVE";
  const values = ids.map((s, i) => s || (demo ? Object.values(fixtures.data?.ids ?? {})[i] : ""));
  const inspection = useMutation({
    gcTime: 0,
    mutationFn: async () => {
      const [first, second] = values;
      if (compare)
        return api<{ left: Inspection; right: Inspection; differences: string[] }>(
          "transactions/compare",
          { first, second, source },
        );
      return {
        left: await api<Inspection>(`transactions/${first}?source=${source}`),
        right: null,
        differences: [],
      };
    },
  });
  function change(i: number, value: string) {
    setIds((old) => old.map((v, j) => (i === j ? value : v)));
    inspection.reset();
  }
  const result = inspection.data;
  return (
    <>
      <Heading
        title={compare ? "Transaction comparison" : "Transaction Inspector"}
        actions={
          compare ? undefined : (
            <Link className="btn secondary" to="/inspect/batch">
              Batch inspector
            </Link>
          )
        }
      >
        Review the public structure of {compare ? "two transactions" : "a transaction"} on Zcash Testnet.
      </Heading>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          inspection.mutate();
        }}
      >
        <fieldset disabled={inspection.isPending}>
          <div className="lookup">
            <label>
              Data source
              <select
                value={source}
                onChange={(e) => {
                  setDemo(e.target.value === "FIXTURE");
                  setIds(["", ""]);
                  inspection.reset();
                }}
              >
                <option value="LIVE">Live Testnet</option>
                <option value="FIXTURE">Fixture demo</option>
              </select>
            </label>
            {values.slice(0, compare ? 2 : 1).map((value, i) => {
              const label = compare ? (i ? "Second TXID" : "First TXID") : "Transaction ID";
              return (
                <label key={label} htmlFor={`txid-${i}`}>
                  {label}
                  {demo ? (
                    <select
                      id={`txid-${i}`}
                      value={value ?? ""}
                      onChange={(e) => change(i, e.target.value)}
                    >
                      {Object.entries(fixtures.data?.ids ?? {}).map(([name, id]) => (
                        <option key={name} value={id}>
                          {name} · {id.slice(0, 10)}…
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id={`txid-${i}`}
                      className="mono"
                      value={value ?? ""}
                      onChange={(e) => change(i, e.target.value)}
                      placeholder="64 hexadecimal characters"
                      required
                      pattern="[0-9a-fA-F]{64}"
                      maxLength={64}
                    />
                  )}
                </label>
              );
            })}
          </div>
          <div className="inline">
            <Button icon={compare ? "swap" : "search"} type="submit" disabled={demo && !fixtures.data}>
              {inspection.isPending
                ? "Reading…"
                : compare
                  ? "Compare transactions"
                  : "Inspect transaction"}
            </Button>
            {!demo && (
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setIds([observedOrchard, observedTransfer]);
                  inspection.reset();
                }}
              >
                {compare ? "Load two public TXIDs" : "Load public TXID"}
              </button>
            )}
            {!demo && !compare && (
              <button type="button" className="secondary" onClick={() => change(0, observedTxid)}>
                Load coinbase TXID
              </button>
            )}
          </div>
          {demo && fixtures.isPending && <Loading>Loading fixtures…</Loading>}
          {demo && <Problem error={fixtures.error} />}
          <p className="source-note">
            {demo
              ? "Synthetic transaction structures for offline inspection."
              : "Live lookup sends the TXID and your server IP to the configured provider."}
          </p>
        </fieldset>
      </form>
      <Problem error={inspection.error} />
      {result && (
        <>
          {result.right && (
            <Differences left={result.left} right={result.right} changes={result.differences} />
          )}
          <div className={compare ? "pair" : "grid"}>
            <Details tx={result.left} />
            {result.right && <Details tx={result.right} />}
          </div>
          <section className="stack tight">
            <h3>Analysis limits</h3>
            {[...new Set([...result.left.limitations, ...(result.right?.limitations ?? [])])].map(
              (l) => (
                <p key={l}>{l}</p>
              ),
            )}
          </section>
        </>
      )}
    </>
  );
}
