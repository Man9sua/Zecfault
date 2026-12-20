import { FaultEvidence } from "./FaultResults.js";
import { type Imported, maxImport, parseReport } from "./importReport.js";
import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  api,
  Button,
  CodeBlock,
  Exports,
  Heading,
  Loading,
  Progress,
  Problem,
  Tag,
  TeachingNote,
  useResource,
} from "./common.js";
import { ApplicationSelect, ApplicationNote, useApplications } from "./Integrations.js";
import type { Report, TestResult } from "../../../packages/test-runner/src/index.js";
import { Counts, History } from "./History.js";
import { Icon } from "./Icon.js";
import type { RunView } from "../../api/src/runs.js";

function Findings({ results }: { results: TestResult[] }) {
  return (
    <div className="findings">
      {results.map((item) => (
        <details key={item.id}>
          <summary>
            <Tag value={item.status} /> {item.name}
            {item.status !== "PASS" && (
              <span className="severity" data-risk={item.severity}>
                {item.severity}
              </span>
            )}
          </summary>
          <p>
            <code>{item.id}</code> · {item.source} · {item.durationMs} ms
            {item.status === "PASS" && ` · Severity if failed: ${item.severity}`}
          </p>
          <p>
            <b>Expected</b> {item.expected}
          </p>
          <p>
            <b>Observed</b> {item.observed}
          </p>
          {item.evidence.length > 0 && (
            <CodeBlock text={item.evidence.join("\n")} label="Copy evidence" />
          )}
          <p>
            <b>Recommendation</b> {item.recommendation}
          </p>
          {item.limitations.map((l) => (
            <p key={l}>{l}</p>
          ))}
        </details>
      ))}
    </div>
  );
}
export function Runner() {
  const [target, setTarget] = useState(
    () =>
      new URLSearchParams(location.search).get("target")?.match(/^app:[a-z][a-z0-9-]{1,35}$/)?.[0] ??
      "secure",
  );
  const { connected, query } = useApplications();
  const item = connected.find((row) => row.id === target);
  const external = target.startsWith("app:");
  const [selected, setSelected] = useState<string[]>();
  const [id, setId] = useState("");
  const catalog = useResource<typeof import("../../../packages/test-runner/src/index.js").catalog>(
    external ? "integrations/checks" : "tests/catalog",
  );
  const all = catalog.data?.map((c) => c.id) ?? [];
  const ids = selected ?? all;
  const start = useMutation({
    mutationFn: () => api<RunView>("tests/run", { ids, target }),
    onSuccess: (r) => setId(r.id),
  });
  const run = useQuery({
    queryKey: ["run", id],
    queryFn: () => api<RunView>(`tests/runs/${id}`),
    enabled: !!id,
    refetchInterval: (q) => (q.state.data?.state === "RUNNING" ? 180 : false),
  });
  const cancel = useMutation({
    mutationFn: () => api<RunView>(`tests/runs/${id}/cancel`, {}),
    onSuccess: () => run.refetch(),
  });
  const view = run.data;
  const busy =
    start.isPending || (!!id && (run.isPending || (view?.state === "RUNNING" && !run.isError)));
  return (
    <>
      <Heading
        title="Privacy Test Runner"
        actions={
          <>
            <Tag value={external ? "SYNTHETIC" : "FIXTURE"} />
            <Link to="/tests/logs" className="btn secondary">
              Analyze logs
            </Link>
          </>
        }
      >
        Exercise payment policies and inspect controlled application responses and logs.
      </Heading>
      <div className="runner">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setId("");
            cancel.reset();
            start.mutate();
          }}
        >
          <fieldset disabled={busy}>
            <ApplicationSelect
              items={connected}
              target={target}
              change={(t) => {
                setTarget(t);
                setSelected(undefined);
                setId("");
              }}
            />
            <Problem error={query.error} />
            {item ? (
              <ApplicationNote item={item} />
            ) : external ? (
              <p>Check the connection in Integrations.</p>
            ) : (
              <TeachingNote target={target === "secure" ? "secure" : "vulnerable"} />
            )}
            <div className="row">
              <h2>
                <Icon name="shield" />
                Checks
              </h2>
              {all.length > 0 && (
                <Button
                  className="secondary small"
                  onClick={() => {
                    setSelected(ids.length === all.length ? [] : all);
                    setId("");
                  }}
                >
                  {ids.length === all.length ? "Clear selection" : "Select all"}
                </Button>
              )}
            </div>
            {catalog.isPending && <Loading>Loading check catalog…</Loading>}
            <Problem error={catalog.error} />
            {catalog.data &&
              ["Privacy", "Payments"].map((group) => (
                <div className="checks" key={group}>
                  <span className="eyebrow">{group}</span>
                  {catalog.data
                    .filter((check) => check.id.startsWith("PAY-") === (group === "Payments"))
                    .map((check) => (
                      <label key={check.id} className="check" title={`${check.id} · ${check.expected}`}>
                        <input
                          type="checkbox"
                          checked={ids.includes(check.id)}
                          onChange={(e) => {
                            setSelected(
                              e.target.checked ? [...ids, check.id] : ids.filter((s) => s !== check.id),
                            );
                            setId("");
                          }}
                        />
                        <span className="sr-only">{check.id}</span>
                        {check.name}
                      </label>
                    ))}
                </div>
              ))}
            <Button type="submit" icon="play" disabled={!ids.length || (external && !item?.privacy)}>
              {busy ? "Running…" : "Run checks"} ({ids.length})
            </Button>
          </fieldset>
          {busy && id && (
            <button
              className="secondary"
              type="button"
              disabled={cancel.isPending}
              onClick={() => cancel.mutate()}
            >
              Cancel run
            </button>
          )}
        </form>
        <div className="stack">
          {!view && !start.error && !run.error && (
            <section>
              <div className="row">
                <h2>
                  <Icon name="terminal" />
                  Results
                </h2>
                <Tag value={busy ? "PENDING" : "NOT RUN"} />
              </div>
              <p>
                {busy
                  ? "Waiting for the first result…"
                  : ids.length
                    ? "Run the selected checks to review expected and observed behavior."
                    : "Select at least one check to run."}
              </p>
            </section>
          )}
          <Problem error={start.error ?? run.error ?? cancel.error} />
          {run.isError && (
            <button type="button" onClick={() => run.refetch()}>
              Retry status
            </button>
          )}
          {view && (
            <section className="reveal" aria-live="polite">
              <div className="row">
                <h2>
                  {item?.name ?? (view.target === "secure" ? "Secure demo" : "Vulnerable demo")} ·{" "}
                  {view.results.length}/{view.total}
                </h2>
                <Tag value={view.state} />
                {["COMPLETE", "CANCELLED"].includes(view.state) && (
                  <Link to={`/reports/${id}`}>Open report →</Link>
                )}
              </div>
              {view.state === "RUNNING" && (
                <Progress label="Test progress" value={view.results.length} max={view.total} />
              )}
              {view.state === "ERROR" && (
                <p className="problem" role="alert">
                  Suite execution stopped. Run the checks again.
                </p>
              )}
              <Findings results={view.results} />
            </section>
          )}
        </div>
      </div>
    </>
  );
}

function ImportReport() {
  const [loaded, load] = useState<Imported>();
  const [error, setError] = useState<Error>();
  const [busy, setBusy] = useState(false);
  return (
    <>
      <section>
        <h2>Import CLI report</h2>
        <p>
          Local read-only view. Select a complete fault run or a privacy suite. Files stay in this tab
          and never create a run.
        </p>
        <label>
          Report JSON · up to 8 MiB
          <input
            type="file"
            accept=".json,application/json"
            disabled={busy}
            onChange={async (e) => {
              const file = e.currentTarget.files?.[0];
              e.currentTarget.value = "";
              if (!file) return;
              setBusy(true);
              setError(undefined);
              load(undefined);
              try {
                if (file.size > maxImport) throw Error("Use a JSON report up to 8 MiB.");
                load(await parseReport(await file.text()));
              } catch (err) {
                setError(err instanceof Error ? err : new Error("Cannot read report."));
              } finally {
                setBusy(false);
              }
            }}
          />
        </label>
        <Problem error={error} />
        {busy && <Loading>Checking report…</Loading>}
        {loaded && (
          <>
            <div className="row">
              <h2>{loaded.kind === "fault" ? loaded.value.scenario.title : loaded.value.application}</h2>
              <Button className="ghost" onClick={() => load(undefined)}>
                Close report
              </Button>
            </div>
            <div className="inline">
              <Tag value={loaded.source} /> Original source <Tag value={loaded.original} /> ·{" "}
              {loaded.legacy ? "Legacy v1" : "Schema v1"}
            </div>
            <p>Results are claims from the file. Structural checks cannot authenticate the author.</p>
            {loaded.kind === "fault" ? (
              <code>{loaded.value.id}</code>
            ) : (
              <>
                <Counts counts={loaded.value.counts} />
                <Findings results={loaded.value.results} />
              </>
            )}
          </>
        )}
      </section>
      {loaded?.kind === "fault" && <FaultEvidence run={loaded.value} />}
    </>
  );
}
const reportViews = [
  ["", "Privacy tests"],
  ["faults", "Fault runs"],
  ["import", "Import CLI report"],
] as const;

function alignReportTab(button: HTMLButtonElement | null) {
  const group = button?.parentElement;
  if (!button || !group) return;
  const align = () => {
    group.style.setProperty("--tab-left", `${button.offsetLeft}px`);
    group.style.setProperty("--tab-width", `${button.offsetWidth}px`);
  };
  align();
  const resize = new ResizeObserver(align);
  for (const tab of group.children) resize.observe(tab);
  return () => resize.disconnect();
}

export function Reports() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const type = params.get("type");
  const view = type === "faults" || type === "import" ? type : "";
  const single = useResource<Report>(`reports/${id}`, !!id);
  const data = single.data;
  if (!id)
    return (
      <>
        <Heading
          title="Reports"
          actions={
            <div className="tabs report-tabs">
              {reportViews.map(([value, label]) => (
                <Button
                  key={value}
                  className="ghost"
                  aria-pressed={view === value}
                  ref={view === value ? alignReportTab : undefined}
                  onClick={() => setParams(value ? { type: value } : {})}
                >
                  {label}
                </Button>
              ))}
            </div>
          }
        />
        {view === "import" ? (
          <ImportReport />
        ) : (
          <History kind={view === "faults" ? "faults" : "checks"} />
        )}
      </>
    );
  return (
    <>
      <Link className="back" to="/reports">
        ← All reports
      </Link>
      {single.isPending && <Loading>Loading report…</Loading>}
      <Problem error={single.error} />
      {data && (
        <>
          <Heading
            title={data.application + (data.cancelled ? " (cancelled)" : "")}
            actions={<Exports id={id} kind="reports" />}
          >
            <Tag value={data.source} /> Suite {data.version} · {data.network} ·{" "}
            {new Date(data.timestamp).toLocaleString()} · {data.durationMs} ms
          </Heading>
          <section className="reveal">
            <div className="row">
              <h2>
                <Icon name="shield" />
                Test results
              </h2>
              <Counts counts={data.counts} />
            </div>
            {data.runId && (
              <p>
                <code>{data.runId}</code> · {data.adapterVersion}
              </p>
            )}
            <Findings results={data.results} />
            {data.limitations.map((s) => (
              <p className="note" key={s}>
                {s}
              </p>
            ))}
          </section>
        </>
      )}
    </>
  );
}
