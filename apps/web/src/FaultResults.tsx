import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Icon } from "./Icon.js";
import { Link } from "react-router-dom";
import type {
  Event,
  FaultReport,
  FaultRun,
  Scenario,
  Snapshot,
} from "../../../packages/scenario-engine/src/model.js";
import {
  api,
  Button,
  CodeBlock,
  downloadJson,
  Heading,
  Empty,
  Exports,
  Loading,
  Modal,
  Progress,
  Problem,
  Tag,
} from "./common.js";

function transitions(events: Event[], key: keyof Pick<Snapshot, "invoice" | "payment" | "ledger">) {
  const states: string[] = [];
  for (const event of events) {
    const value = event.state?.[key];
    if (value && states.at(-1) !== value) states.push(value);
  }
  return states.join(" → ") || "No state recorded";
}

function Comparison({ reports }: { reports: FaultReport[] }) {
  const metrics: [string, (r: FaultReport) => string | number | undefined][] = [
    ["Credits", (r) => r.final?.credits],
    ["Credited amount", (r) => (r.final ? `${r.final.creditedZat} zat` : undefined)],
    ["Fulfillments", (r) => r.final?.fulfillments],
    [
      "Failed checks",
      (r) =>
        r.assertions.length
          ? `${r.assertions.filter((a) => !a.pass).length} / ${r.assertions.length}`
          : undefined,
    ],
    ["Recovery", (r) => (r.recoveryMs === null ? "No measurement" : `${r.recoveryMs} ms`)],
  ];
  return (
    <section className="results reveal">
      <h2>
        <Icon name="swap" />
        {reports.length > 1 ? "Checkout comparison" : "Checkout result"}
      </h2>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Checkout</th>
              {reports.map((r) => (
                <th key={r.target}>
                  {r.application ?? r.target} <Tag value={r.status} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {metrics.map(([label, get]) => (
              <tr key={label}>
                <th>{label}</th>
                {reports.map((r) => (
                  <td key={r.target} data-status={r.status}>
                    {get(r) ?? "Unavailable"}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <details>
        <summary>State transitions</summary>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>State</th>
                {reports.map((r) => (
                  <th key={r.target}>{r.target}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(["invoice", "payment", "ledger"] as const).map((key) => (
                <tr key={key}>
                  <th>{key}</th>
                  {reports.map((r) => (
                    <td key={r.target}>{transitions(r.timeline, key)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}

const filters = ["Key events", "Failures only", "All events"] as const;
type Filter = (typeof filters)[number];
function level(e: Event) {
  if (
    e.kind === "error" ||
    e.kind === "http-error" ||
    e.kind === "request-error" ||
    (e.kind === "assert" && e.detail.includes(" FAIL /"))
  )
    return "error";
  if (["fault-on", "skip", "dropped", "lost-response", "late-event"].includes(e.kind)) return "warn";
  if (["recovery", "fault-off"].includes(e.kind)) return "ok";
  return "info";
}
function Terminal({ events, target, filter }: { events: Event[]; target: string; filter: Filter }) {
  const rows = events.filter(
    (e) =>
      filter === "All events" ||
      level(e) === "error" ||
      (filter === "Key events" &&
        !["assert", "transport", "step", "observation", "http-start", "http-end"].includes(e.kind)),
  );
  const sources = [...new Set(rows.map((e) => e.source))];
  return (
    <div className="terminal">
      <div className="row">
        <h3 className="capitalize">{target} checkout</h3>
        <small>
          {rows.length} / {events.length} events
        </small>
      </div>
      {rows.length === 0 ? (
        <Empty>{events.length ? "No matching events." : "Waiting for events…"}</Empty>
      ) : (
        <div className="scroll log">
          <table aria-label={`${target} timeline`}>
            <thead>
              <tr>
                <th>Elapsed</th>
                <th>Step</th>
                <th>Level</th>
                <th>Event</th>
                <th>Detail</th>
                {sources.length > 1 && <th>Source</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((e) => (
                <tr key={e.seq} data-level={level(e)}>
                  <td>
                    <time dateTime={e.at} title={e.at}>
                      +{e.elapsedMs} ms
                    </time>
                  </td>
                  <td>{e.step}</td>
                  <td>{level(e)}</td>
                  <td>{e.kind}</td>
                  <td>
                    {e.state || e.observation ? (
                      <details>
                        <summary>{e.detail}</summary>
                        {e.observation && (
                          <CodeBlock
                            text={JSON.stringify(e.observation, null, 2)}
                            label="Copy observation"
                          />
                        )}
                        {e.state && (
                          <CodeBlock text={JSON.stringify(e.state, null, 2)} label="Copy state" />
                        )}
                      </details>
                    ) : (
                      e.detail
                    )}
                  </td>
                  {sources.length > 1 && <td>{e.source}</td>}
                </tr>
              ))}
            </tbody>
            {sources.length === 1 && <caption>Source · {sources[0]}</caption>}
          </table>
        </div>
      )}
    </div>
  );
}

function Timeline({ run }: { run: FaultRun }) {
  const [filter, set] = useState<Filter>("Key events");
  return (
    <section id="timeline">
      <div className="row">
        <h2>
          <Icon name="terminal" />
          Recovery timeline
        </h2>
        <div className="tabs">
          {filters.map((f) => (
            <Button key={f} className="ghost" aria-pressed={f === filter} onClick={() => set(f)}>
              {f}
            </Button>
          ))}
        </div>
      </div>
      {run.targets.map((target, index) => (
        <Terminal
          key={target}
          target={target}
          filter={filter}
          events={run.reports.find((r) => r.target === target)?.timeline ?? run.timelines[index] ?? []}
        />
      ))}
    </section>
  );
}

function Evidence({ report, runId }: { report: FaultReport; runId: string }) {
  const sources = new Set(
    report.timeline.flatMap((e) => (e.observation ? [e.source, e.observation.source] : [e.source])),
  );
  const sorted = report.assertions.toSorted((a, b) => Number(a.pass) - Number(b.pass));
  return (
    <div className="stack tight">
      <div className="row">
        <h3 className="capitalize">{report.application ?? report.target} checkout</h3>
        <span className="inline">
          <small>{report.durationMs} ms</small>
          <Tag value={report.status} />
        </span>
      </div>
      {report.adapterVersion && (
        <>
          <div className="inline">
            <Tag value={report.provenance ?? "UNKNOWN"} />
            <code>{runId}</code> · {report.adapterVersion} · {report.target}
          </div>
          <details>
            <summary>Redacted exchanges and controlled records</summary>
            <CodeBlock
              label="Copy observations"
              text={report.timeline
                .filter((e) => e.kind.startsWith("http-") || e.kind === "capture" || e.kind === "state")
                .map((e) => `${e.at} ${e.detail}`)
                .join("\n")}
            />
          </details>
        </>
      )}
      {!report.cleaned && <p className="warning">Cleanup unconfirmed</p>}
      {sorted.length ? (
        <div className="scroll evidence">
          <table aria-label={`${report.target} evidence`}>
            <thead>
              <tr>
                <th>Step</th>
                <th>Check</th>
                <th>Expected</th>
                <th>Observed</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((a) => (
                <tr key={a.eventSeq}>
                  <td>{a.step}</td>
                  <td>
                    <Tag value={a.pass ? "PASS" : "FAIL"} /> {a.id}
                  </td>
                  <td>{a.expected}</td>
                  <td>{a.observed}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>No checks recorded.</Empty>
      )}
      <details>
        <summary>Execution details{report.final && ` · ${report.final.reason}`}</summary>
        <p>
          {report.environment} · {report.started} to {report.ended}
          {report.cleaned && " · Cleanup complete"}
        </p>
        <div className="inline">
          <Tag value={report.level} />
          {[...sources].map((s) => (
            <Tag key={s} value={s} />
          ))}
        </div>
        <p>Configuration hash</p>
        <CodeBlock text={report.hash} label="Copy hash" />
        {report.final && (
          <CodeBlock text={JSON.stringify(report.final, null, 2)} label="Copy final state" />
        )}
      </details>
    </div>
  );
}

function Configuration({ run }: { run: FaultRun }) {
  return (
    <Modal trigger="Details" title="Scenario configuration">
      <p>
        {run.scenario.id} v{run.scenario.version} · Seed {run.scenario.seed} · {run.targets.join(" + ")}
      </p>
      <div className="stack tight">
        <h3>Run ID</h3>
        <CodeBlock text={run.id} label="Copy run ID" />
      </div>
      <CodeBlock text={JSON.stringify(run.scenario, null, 2)} label="Copy scenario" />
      <Button
        icon="export"
        className="secondary small"
        onClick={() => downloadJson(`${run.scenario.id}.json`, run.scenario)}
      >
        Export scenario
      </Button>
    </Modal>
  );
}

interface Props {
  id: string;
  replay: (run: FaultRun) => void;
  edit: (scenario: Scenario) => void;
  busy: boolean;
}

export function FaultResults({ id, replay, edit, busy }: Props) {
  const validId = /^[a-f0-9-]{36}$/i.test(id);
  const query = useQuery({
    queryKey: ["fault-run", id],
    queryFn: () => api<FaultRun>(`runs/${id}`),
    enabled: validId,
    refetchInterval: (q) => (!q.state.error && q.state.data?.state === "RUNNING" ? 500 : false),
  });
  const cancel = useMutation({
    mutationFn: () => api<FaultRun>(`runs/${id}/cancel`, {}),
    onSuccess: () => query.refetch(),
  });
  const run = query.data;
  const active = run?.state === "RUNNING";
  return (
    <>
      <Link className="back" to="/faults">
        ← Fault Lab
      </Link>
      {!validId ? (
        <p role="alert">Invalid run ID.</p>
      ) : (
        query.isPending && <Loading>Loading run…</Loading>
      )}
      <Problem error={query.error ?? cancel.error} />
      {query.isError && (
        <button type="button" onClick={() => query.refetch()}>
          Retry status
        </button>
      )}
      {run && (
        <>
          <Heading
            title={run.scenario.title}
            actions={
              <>
                <Configuration run={run} />
                {active ? (
                  <Button icon="pause" disabled={cancel.isPending} onClick={() => cancel.mutate()}>
                    {cancel.isPending ? "Cancelling…" : "Cancel run"}
                  </Button>
                ) : (
                  <>
                    <Exports id={id} kind="runs" />
                    <Button
                      className="secondary small"
                      disabled={busy}
                      onClick={() => edit(run.scenario)}
                    >
                      Edit scenario
                    </Button>
                    <Button icon="refresh" disabled={busy} onClick={() => replay(run)}>
                      Replay run
                    </Button>
                  </>
                )}
              </>
            }
          >
            <span className="inline" aria-live="polite">
              <Tag value={run.state} /> {run.completed} / {run.total} steps
            </span>
            <Tag
              value={
                run.reports[0]?.adapterVersion
                  ? "SYNTHETIC"
                  : (run.reports[0]?.level ??
                    (run.targets[0]?.startsWith("app:") ? "SYNTHETIC" : "FIXTURE"))
              }
            />
          </Heading>
          {active && <Progress label="Scenario progress" value={run.completed} max={run.total} />}
          {run.state === "ERROR" && (
            <p className="problem" role="alert">
              Execution stopped. Review the recorded events below.
            </p>
          )}
          <FaultEvidence run={run} />
        </>
      )}
    </>
  );
}

export function FaultEvidence({ run }: { run: FaultRun }) {
  return (
    <>
      {" "}
      {run.reports.length > 0 && <Comparison reports={run.reports} />}
      <Timeline run={run} />
      {run.reports.length > 0 && (
        <section id="evidence">
          <h2>
            <Icon name="shield" />
            Evidence viewer
          </h2>
          {run.reports.map((report) => (
            <Evidence key={report.target} report={report} runId={run.id} />
          ))}
          {[...new Set(run.reports.flatMap((r) => r.limitations))].map((text) => (
            <p key={text} className="warning">
              {text}
            </p>
          ))}
        </section>
      )}
    </>
  );
}
