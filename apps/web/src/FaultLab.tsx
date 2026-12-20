import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import type { FaultRun, Scenario } from "../../../packages/scenario-engine/src/model.js";

import { api, Heading, Loading, Problem, Tag, useResource } from "./common.js";
import { FaultResults } from "./FaultResults.js";
import { ScenarioBuilder } from "./ScenarioBuilder.js";

import { publicDemo } from "./mode.js";
import { History } from "./History.js";

export function FaultLab() {
  const { id } = useParams();
  const navigate = useNavigate();
  const client = useQueryClient();
  const presets = useResource<Scenario[]>("scenarios", !id);
  const [draft, setDraft] = useState<Scenario>();
  const [target, setTarget] = useState(
    () =>
      new URLSearchParams(location.search).get("target")?.match(/^app:[a-z][a-z0-9-]{1,35}$/)?.[0] ??
      "secure",
  );
  const start = useMutation({
    mutationFn: ({ scenario, target }: { scenario: Scenario; target?: string }) =>
      target
        ? api<FaultRun>("scenarios/run", { scenario, target })
        : api<FaultRun>("scenarios/compare", { scenario }),
    onSuccess: (run) => {
      client.setQueryData(["fault-run", run.id], run);
      navigate(`/faults/${run.id}`);
      window.scrollTo(0, 0);
    },
  });
  if (id)
    return (
      <>
        <Problem error={start.error} />
        <FaultResults
          key={id}
          id={id}
          busy={start.isPending}
          replay={(run) =>
            start.mutate({
              scenario: run.scenario,
              target: run.targets.length === 1 ? run.targets[0] : undefined,
            })
          }
          edit={(scenario) => {
            start.reset();
            setDraft(scenario);
            navigate("/faults");
          }}
        />
      </>
    );
  return (
    <>
      <Heading
        title="Fault Lab"
        actions={<Tag value={target.startsWith("app:") ? "SYNTHETIC" : "FIXTURE"} />}
      >
        {publicDemo
          ? "Browser simulation · Both checkouts run in this tab with synthetic payments and simulated network failures."
          : "Run a synthetic payment against a test application or compare both demos."}
      </Heading>
      {presets.isPending && <Loading>Loading scenarios…</Loading>}
      <Problem error={presets.error} />
      {presets.data?.[0] && (
        <ScenarioBuilder
          presets={presets.data}
          scenario={
            draft ?? presets.data.find((preset) => preset.id === "rpc-outage") ?? presets.data[0]
          }
          change={(scenario) => {
            start.reset();
            setDraft(scenario);
          }}
          target={target}
          selectTarget={setTarget}
          busy={start.isPending}
          launch={start.mutate}
        />
      )}
      <Problem error={start.error} />
      <History limit={4} />
    </>
  );
}
