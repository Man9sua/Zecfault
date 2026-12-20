import { publicDemo } from "./mode.js";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import type { Runs } from "../../api/src/runs.js";
import type { FaultRun } from "../../../packages/scenario-engine/src/model.js";
import { Button, Empty, Loading, Problem, Tag, api, useResource } from "./common.js";
import { Icon } from "./Icon.js";

type Summary = Pick<FaultRun, "id" | "targets" | "state"> & { title: string };
export type ReportsList = ReturnType<Runs["list"]>;
export function useFaults(enabled = true) {
  return useQuery({
    queryKey: ["runs"],
    queryFn: () => api<Summary[]>("runs"),
    enabled,
    refetchInterval: (q) =>
      !q.state.error && q.state.data?.some((run) => run.state === "RUNNING") ? 2500 : false,
  });
}
export function Counts({ counts }: { counts: ReportsList[number]["counts"] }) {
  return (
    <div className="inline counts">
      {Object.entries(counts)
        .filter(([, n]) => n > 0)
        .map(([key, n]) => (
          <span key={key}>
            <Tag value={key} /> {n}
          </span>
        ))}
    </div>
  );
}

export function History({ kind = "faults", limit }: { kind?: "faults" | "checks"; limit?: number }) {
  const faults = useFaults(kind === "faults"),
    checks = useResource<ReportsList>("reports", kind === "checks");
  const scenarios = kind === "faults";
  const q = scenarios ? faults : checks;
  const history = useResource<{ storage: "disk" | "memory" | "error" }>("history/status");
  const hint = `Up to ${scenarios ? 12 : 50} reports. ${history.data?.storage === "disk" ? "Completed runs persist in .studio on the API server." : publicDemo ? "Reports stay in this tab. Export before reloading." : "In memory only. Export evidence before restarting."}`;
  return (
    <section className="history">
      {history.data?.storage === "error" && (
        <p role="alert">
          Local archive unavailable. Check .studio permissions or archive format and download your
          results.
        </p>
      )}
      <div className="row">
        <h2>
          {scenarios ? "Recent fault runs" : "Privacy reports"}{" "}
          <span className="tip">
            <button
              type="button"
              aria-label="History retention"
              aria-description={hint}
              className="icon-button ghost"
            >
              <Icon name="info" size={15} />
            </button>
            <span className="tooltip">{hint}</span>
          </span>
        </h2>
        <div className="inline">
          {limit && (
            <Link to={scenarios ? "/reports?type=faults" : "/reports"}>
              All reports <Icon name="arrow" size={15} />
            </Link>
          )}
          <Button
            icon="refresh"
            aria-label={`Refresh ${scenarios ? "fault runs" : "reports"}`}
            title="Refresh"
            className="icon-button ghost"
            disabled={q.isFetching}
            onClick={() => q.refetch()}
          />
        </div>
      </div>
      <Problem error={q.error} />
      {q.isPending && <Loading>Loading history…</Loading>}
      {q.data?.length === 0 && (
        <Empty>
          {scenarios ? "No scenarios run yet." : "No reports yet."}{" "}
          {!scenarios && <Link to="/tests">Run checks</Link>}
        </Empty>
      )}
      {scenarios
        ? faults.data?.slice(0, limit).map((run) => (
            <Link className="history-row" key={run.id} to={`/faults/${run.id}`}>
              <span>
                <b>{run.title}</b>
                <small>
                  {run.targets.length === 2
                    ? "Comparison"
                    : run.targets[0]?.startsWith("app:")
                      ? run.targets[0]
                      : `${run.targets[0]} demo`}{" "}
                  · {run.id.slice(0, 8)}
                </small>
              </span>
              <Tag value={run.state} />
              <Icon name="right" />
            </Link>
          ))
        : checks.data?.slice(0, limit).map((r) => (
            <Link className="history-row" key={r.id} to={`/reports/${r.id}`}>
              <span>
                <b>
                  {r.application}
                  {r.cancelled ? " (cancelled)" : ""}
                </b>
                <small>
                  {new Date(r.timestamp).toLocaleString()} · {r.source}
                </small>
              </span>
              <Counts counts={r.counts} />
              <Icon name="right" />
            </Link>
          ))}
    </section>
  );
}
