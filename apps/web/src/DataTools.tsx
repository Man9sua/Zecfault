import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Button, Heading, Tag, Progress, Problem, Loading, downloadJson } from "./common.js";
import { type analyzeLog, batchInput, maxFile } from "./files.js";
import { txidSchema } from "../../../packages/shared/src/index.js";
import { z } from "zod";

export function LogAnalyzer() {
  const worker = useRef<Worker | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<Error>();
  const [data, show] = useState<ReturnType<typeof analyzeLog>>();
  useEffect(() => () => worker.current?.terminate(), []);
  const clear = () => {
    worker.current?.terminate();
    worker.current = null;
    setBusy(false);
    setError(undefined);
    show(undefined);
  };
  const start = (file: File) => {
    clear();
    const format = file.name.toLowerCase().split(".").at(-1);
    if (
      !format ||
      !["txt", "log", "ndjson", "csv", "json"].includes(format) ||
      file.size > maxFile ||
      !file.size
    ) {
      setError(Error("Choose a supported file up to 2 MiB."));
      return;
    }
    try {
      const job = new Worker(new URL("./log.worker.ts", import.meta.url), { type: "module" });
      worker.current = job;
      setBusy(true);
      job.onmessage = ({ data }) => {
        if (job !== worker.current) return;
        clear();
        if (data.error) setError(Error(data.error));
        else show(data.data);
      };
      job.onerror = () => {
        if (job !== worker.current) return;
        clear();
        setError(Error("Local analysis unavailable."));
      };
      job.postMessage({ file, format });
    } catch {
      clear();
      setError(Error("Worker unavailable. Check browser permissions."));
    }
  };
  return (
    <>
      <Link className="back" to="/tests">
        ← Privacy Tests
      </Link>
      <Heading title="Log analyzer" actions={<Tag value="LOCAL ONLY" />}>
        The file stays in this tab. A browser worker returns masked findings only.
      </Heading>
      <section>
        <label>
          Log file · TXT, LOG, JSON, NDJSON or CSV · 2 MiB maximum
          <input
            type="file"
            accept=".log,.txt,.json,.ndjson,.csv"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) start(file);
            }}
          />
        </label>
        <p>
          Heuristic results may miss encoded data or flag unrelated identifiers. Review the original
          record locally.
        </p>
        {busy && <Loading>Scanning locally…</Loading>}
        <Problem error={error} />
        {(busy || data) && (
          <div className="inline">
            <Button className="secondary" onClick={clear}>
              {busy ? "Cancel" : "Clear results"}
            </Button>
            {data && (
              <Button onClick={() => downloadJson("masked-findings.json", data)}>
                Export masked results
              </Button>
            )}
          </div>
        )}
      </section>
      {data && (
        <section>
          <div className="row">
            <h2>Findings · {data.count}</h2>
            <small>
              {data.records} {data.records === 1 ? "record" : "records"} checked
            </small>
          </div>
          {data.count > 500 && <p>Showing and exporting the first 500 matches.</p>}
          {data.count === 0 ? (
            <p>No recognized patterns found.</p>
          ) : (
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>Location</th>
                    <th>Risk</th>
                    <th>Possible exposure</th>
                    <th>Masked fragment</th>
                  </tr>
                </thead>
                <tbody>
                  {data.matches.map((m) => (
                    <tr key={m.position + m.kind}>
                      <td>{m.position}</td>
                      <td>
                        <Tag value={m.risk} />
                      </td>
                      <td>{m.kind}</td>
                      <td>{m.fragment}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </>
  );
}
const observation = z.object({
  txid: txidSchema,
  source: z.literal("LIVE"),
  network: z.literal("testnet"),
  classification: z.string().max(32),
  status: z.enum(["CONFIRMED", "ORPHANED", "UNKNOWN", "PENDING"]),
  height: z.int().nullable(),
  confirmations: z.int().nullable(),
  findings: z.array(z.object({ id: z.string().max(24) })),
});
type Row = {
  txid: string;
  source: "LIVE_TESTNET" | "UNAVAILABLE";
  status: string;
  classification?: string;
  height?: number | null;
  confirmations?: number | null;
  findings?: string[];
};
export function BatchInspector() {
  const [raw, set] = useState(""),
    [error, setError] = useState<Error>();
  const [batch, prepare] = useState<ReturnType<typeof batchInput>>();
  const [results, show] = useState<Row[]>([]);
  const [phase, mark] = useState<"Ready" | "Reading" | "Cancelled" | "Complete" | "Rate limited">(
    "Ready",
  );
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const busy = phase === "Reading";
  const reset = () => {
    mark("Ready");
    setError(undefined);
    show([]);
    prepare(undefined);
  };
  const load = (input: string, format: string) => {
    reset();
    try {
      prepare(batchInput(input, format));
    } catch (err) {
      setError(err as Error);
    }
  };
  const start = async () => {
    if (!batch?.ids.length || busy) return;
    mark("Reading");
    setError(undefined);
    const control = new AbortController();
    controller.current = control;
    let next = 0,
      limited = false;
    const resume = phase === "Rate limited" || phase === "Cancelled";
    const done = new Map<string, Row>();
    if (resume) for (const row of results) if (row.status !== "RATE_LIMIT") done.set(row.txid, row);
    const queue = batch.ids.filter((id) => !done.has(id));
    show([...done.values()]);
    const read = async () => {
      while (next < queue.length && !control.signal.aborted && !limited) {
        const id = queue[next++];
        if (!id) break;
        let row: Row = { txid: id, source: "UNAVAILABLE", status: "UNAVAILABLE" };
        try {
          const response = await fetch(`/api/transactions/${id}?source=LIVE`, {
            cache: "no-store",
            signal: AbortSignal.any([control.signal, AbortSignal.timeout(32000)]),
          });
          const payload = await response.json().catch(() => null);
          if (response.status === 429 || payload?.error?.code === "RATE_LIMIT") {
            limited = true;
            row.status = "RATE_LIMIT";
          } else if (response.ok) {
            const value = observation.parse(payload);
            if (value.txid !== id) throw Error();
            row = { ...value, source: "LIVE_TESTNET", findings: value.findings.map((f) => f.id) };
          }
        } catch {
          if (control.signal.aborted) break;
        }
        if (control.signal.aborted) break;
        done.set(id, row);
        show(batch.ids.flatMap((id) => done.get(id) ?? []));
      }
    };
    await Promise.all([read(), read()]);
    if (controller.current === control) {
      mark(control.signal.aborted ? "Cancelled" : limited ? "Rate limited" : "Complete");
      controller.current = null;
    }
  };
  return (
    <>
      <Link className="back" to="/inspect">
        ← Transaction Inspector
      </Link>
      <Heading title="Batch inspector">
        Public Testnet lookups only. The provider receives each selected TXID and the server IP. A public
        TXID cannot verify a shielded amount or recipient.
      </Heading>
      <section>
        <fieldset disabled={busy} className="stack">
          <label>
            Paste TXIDs · 500 rows maximum
            <textarea
              rows={4}
              value={raw}
              placeholder="One public Testnet TXID per line"
              onChange={(e) => {
                reset();
                set(e.target.value);
              }}
            />
          </label>
          <div className="inline controls">
            <Button className="secondary" disabled={!raw.trim()} onClick={() => load(raw, "text")}>
              Validate list
            </Button>
            <label>
              Import CSV or JSON · 2 MiB maximum
              <input
                type="file"
                accept=".csv,.json"
                onChange={async (e) => {
                  const file = e.currentTarget.files?.[0];
                  e.currentTarget.value = "";
                  if (!file) return;
                  reset();
                  set("");
                  const format = file.name.toLowerCase().split(".").at(-1);
                  if (!format || !["csv", "json"].includes(format) || file.size > maxFile) {
                    setError(Error("Choose a CSV or JSON file up to 2 MiB."));
                    return;
                  }
                  try {
                    load(await file.text(), format);
                  } catch {
                    setError(Error("File unreadable."));
                  }
                }}
              />
            </label>
          </div>
          <small>
            Use a txid column in CSV or a JSON array of IDs or objects with a txid field. Other fields
            are discarded.
          </small>
        </fieldset>
        <Problem error={error} />
        {batch && (
          <>
            <div className="row">
              <h2>{batch.ids.length} unique TXIDs</h2>
              <p>
                {batch.duplicates.length} duplicates · {batch.invalid.length} invalid
              </p>
            </div>
            {!!(batch.duplicates.length + batch.invalid.length) && (
              <details>
                <summary>Skipped rows</summary>
                <p>Invalid · {batch.invalid.join(", ") || "None"}</p>
                <p>Duplicates · {batch.duplicates.join(", ") || "None"}</p>
              </details>
            )}
            <div className="inline">
              <Button disabled={!batch.ids.length || busy} onClick={start}>
                {phase === "Rate limited" || phase === "Cancelled" ? "Resume batch" : "Inspect Testnet"}
              </Button>
              {busy && (
                <Button className="secondary" onClick={() => controller.current?.abort()}>
                  Cancel batch
                </Button>
              )}
              {!!results.length && (
                <Button
                  className="secondary"
                  onClick={() =>
                    downloadJson("testnet-batch.json", { network: "testnet", phase, ...batch, results })
                  }
                >
                  Export batch JSON
                </Button>
              )}
              <span role="status">
                {phase} · {results.length}/{batch.ids.length}
              </span>
            </div>
            {busy && <Progress label="Batch progress" value={results.length} max={batch.ids.length} />}
            {phase === "Cancelled" && (
              <p>Queue stopped. Requests already sent may reach the provider.</p>
            )}
            {phase === "Rate limited" && (
              <p className="warning">
                Rate limit reached. Remaining requests stopped. Retry after the provider window resets.
              </p>
            )}
          </>
        )}
      </section>
      {!!results.length && (
        <section>
          <h2>Public observations</h2>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>TXID</th>
                  <th>Source</th>
                  <th>Status</th>
                  <th>Structure</th>
                  <th>Block</th>
                  <th>Confirmations</th>
                </tr>
              </thead>
              <tbody>
                {results.map((r) => (
                  <tr key={r.txid}>
                    <td title={r.txid}>
                      <Link to={`/inspect?txid=${r.txid}`}>
                        {r.txid.slice(0, 12)}…{r.txid.slice(-8)}
                      </Link>
                    </td>
                    <td>
                      <Tag value={r.source} />
                    </td>
                    <td>{r.status}</td>
                    <td>{r.classification ?? "—"}</td>
                    <td>{r.height ?? "—"}</td>
                    <td>{r.confirmations ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
