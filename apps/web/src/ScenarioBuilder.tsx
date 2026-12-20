import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { type Fault, faultTypes, targetsForFault } from "../../../packages/fault-engine/src/index.js";
import type { Scenario, Step } from "../../../packages/scenario-engine/src/model.js";
import { ApplicationSelect, ApplicationNote, useApplications, requirements } from "./Integrations.js";
import { api, Button, CodeBlock, downloadJson, Problem, TeachingNote } from "./common.js";

import { Icon } from "./Icon.js";

function Plan({ steps }: { steps: Step[] }) {
  return (
    <section className="plan">
      <div className="row">
        <h2>
          <Icon name="list" />
          Execution plan
        </h2>
        <span className="eyebrow">{steps.length} steps</span>
      </div>
      <ol>
        {steps.map((step, index) => {
          const n = index + 1;
          const value = step.fault
            ? `${step.fault.type} / ${step.fault.target}`
            : step.ms !== undefined
              ? `${step.ms} ms`
              : step.expect;
          return (
            <li key={n} data-action={step.action}>
              <span>{String(n).padStart(2, "0")}</span>
              <b>{step.action}</b>
              <code>{value}</code>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

const storagePrefix = "zecfault:scenario:";
const actions: Step["action"][] = [
  "activate",
  "clear",
  "deliver",
  "reconcile",
  "wait",
  "expire",
  "restart",
  "partial",
  "remainder",
];

function savedIds() {
  try {
    return Object.keys(localStorage)
      .filter((key) => key.startsWith(storagePrefix))
      .map((key) => key.slice(storagePrefix.length))
      .sort();
  } catch {
    return [];
  }
}

function newFault(type: Fault["type"]): Fault {
  const [target] = targetsForFault(type);
  if (!target) throw new Error("Unsupported fault");
  if (type === "concurrent" || type === "duplicate") return { type, target, count: 5 };
  if (type === "latency" || type === "jitter" || type === "delay") return { type, target, delayMs: 250 };
  return { type, target };
}

function newStep(action: Step["action"]): Step {
  if (action === "activate") return { action, fault: newFault("outage") };
  if (action === "wait") return { action, ms: 250 };
  if (action === "deliver" || action === "reconcile") return { action, expect: "CONFIRMED" };
  return { action };
}

function NumberField({
  label,
  value,
  min,
  max,
  change,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  change: (n: number) => void;
}) {
  return (
    <label>
      {label}
      <input
        type="number"
        required
        min={min}
        max={max}
        value={Number.isFinite(value) ? value : ""}
        onChange={(e) => change(e.target.valueAsNumber)}
      />
    </label>
  );
}

function FaultFields({
  fault,
  step,
  change,
}: {
  fault: Fault;
  step: number;
  change: (fault: Fault) => void;
}) {
  return (
    <div className="fault-fields">
      <label>
        Fault at step {step}
        <select value={fault.type} onChange={(e) => change(newFault(e.target.value as Fault["type"]))}>
          {faultTypes.map((type) => (
            <option key={type}>{type}</option>
          ))}
        </select>
      </label>
      <label>
        Service
        <select
          value={fault.target}
          onChange={(e) => change({ ...fault, target: e.target.value as Fault["target"] })}
        >
          {targetsForFault(fault.type).map((target) => (
            <option key={target}>{target}</option>
          ))}
        </select>
      </label>
      {fault.count !== undefined && (
        <NumberField
          label="Event count"
          min={2}
          max={10}
          value={fault.count}
          change={(count) => change({ ...fault, count })}
        />
      )}
      {fault.delayMs !== undefined && (
        <NumberField
          label="Delay (ms)"
          min={1}
          max={2000}
          value={fault.delayMs}
          change={(delayMs) => change({ ...fault, delayMs })}
        />
      )}
    </div>
  );
}

function Steps({ steps, change }: { steps: Step[]; change: (steps: Step[]) => void }) {
  return (
    <details>
      <summary>Edit steps ({steps.length})</summary>
      <p>Start with invoice creation and payment preparation. Configure each active fault above.</p>
      {steps.map((step, index) => {
        const n = index + 1;
        const update = (value: Step) => change(steps.with(index, value));
        if (index < 2)
          return (
            <p key={n}>
              Step {n} · {step.action}
            </p>
          );
        return (
          <div key={n} className="row justify-start items-end">
            <label>
              Step {n}
              <select
                value={step.action}
                onChange={(e) => update(newStep(e.target.value as Step["action"]))}
              >
                {actions.map((action) => (
                  <option key={action}>{action}</option>
                ))}
              </select>
            </label>
            {step.fault && (
              <span>
                {step.fault.type} · {step.fault.target}
              </span>
            )}
            {step.ms !== undefined && (
              <NumberField
                label="Wait (ms)"
                min={1}
                max={2000}
                value={step.ms}
                change={(ms) => update({ ...step, ms })}
              />
            )}
            {step.expect && (
              <>
                <label>
                  Expected invoice
                  <select
                    value={step.expect}
                    onChange={(e) => update({ ...step, expect: e.target.value as Step["expect"] })}
                  >
                    {[
                      "CREATED",
                      "PENDING",
                      "CONFIRMED",
                      "REVALIDATION_REQUIRED",
                      "EXPIRED",
                      "UNKNOWN",
                    ].map((state) => (
                      <option key={state}>{state}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Depth (optional)
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={step.depth ?? ""}
                    onChange={(e) =>
                      update({
                        ...step,
                        depth: e.target.value === "" ? undefined : e.target.valueAsNumber,
                      })
                    }
                  />
                </label>
              </>
            )}
            <button
              type="button"
              className="secondary small"
              onClick={() => change(steps.toSpliced(index, 0, newStep("wait")))}
            >
              Insert before
            </button>
            <button
              type="button"
              className="secondary small"
              onClick={() => change(steps.toSpliced(index, 1))}
            >
              Remove step {n}
            </button>
          </div>
        );
      })}
      <button type="button" className="secondary" onClick={() => change([...steps, newStep("wait")])}>
        Add step
      </button>
    </details>
  );
}

type Operation =
  | { type: "import"; file: File }
  | { type: "load"; key: string }
  | { type: "validate" | "save" | "export" };

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("Cannot read scenario. Choose a valid JSON file.");
  }
}

interface Props {
  presets: Scenario[];
  scenario: Scenario;
  change: (scenario: Scenario) => void;
  target: string;
  selectTarget: (target: string) => void;
  busy: boolean;
  launch: (request: { scenario: Scenario; target?: string }) => void;
}

export function ScenarioBuilder({
  presets,
  scenario,
  change,
  target,
  selectTarget,
  busy,
  launch,
}: Props) {
  const { connected, query } = useApplications();
  const item = connected.find((i) => i.id === target);
  const external = target.startsWith("app:");
  const unavailable = external && (!item || requirements(scenario, item).length > 0);
  const [saved, setSaved] = useState(savedIds);
  const task = useMutation({
    mutationFn: async (op: Operation) => {
      let body: unknown = scenario;
      if (op.type === "import") {
        if (op.file.size > 127 * 1024) throw new Error("Choose a JSON file up to 127 KiB.");
        body = parse(await op.file.text());
      } else if (op.type === "load") {
        body = parse(localStorage.getItem(op.key) ?? "");
      }
      const { scenario: valid, hash } = await api<{ scenario: Scenario; hash: string }>(
        "scenarios/validate",
        body,
      );
      if (op.type === "save") {
        localStorage.setItem(storagePrefix + valid.id, JSON.stringify(valid));
        setSaved(savedIds());
        return { message: `Saved locally · ${valid.id}` };
      }
      if (op.type === "export") downloadJson(`${valid.id}.json`, valid);
      if (op.type === "import" || op.type === "load") change(valid);
      return { message: `Valid scenario · ${valid.id}`, hash };
    },
  });
  function update(patch: Partial<Scenario>) {
    task.reset();
    change({ ...scenario, ...patch });
  }
  return (
    <div className="scenario-work">
      <form
        autoComplete="off"
        onSubmit={(e) => {
          e.preventDefault();
          const action = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
          if (action === "compare") launch({ scenario });
          else if (action === "run" && !unavailable) launch({ scenario, target });
          else task.mutate({ type: action === "save" || action === "export" ? action : "validate" });
        }}
      >
        <fieldset disabled={busy || task.isPending}>
          <label>
            Scenario
            <select
              value={presets.includes(scenario) ? scenario.id : ""}
              onChange={(e) => {
                const key = e.target.value;
                const preset = presets.find((p) => p.id === key);
                if (preset) {
                  task.reset();
                  change(preset);
                } else if (key.startsWith(storagePrefix)) task.mutate({ type: "load", key });
              }}
            >
              <option disabled value="">
                Current draft · {scenario.id}
              </option>
              <optgroup label="Presets">
                {presets.map((preset) => (
                  <option
                    key={preset.id}
                    value={preset.id}
                    disabled={!!requirements(preset, item).length}
                  >
                    {preset.title}
                    {requirements(preset, item).length
                      ? ` — requires ${requirements(preset, item).join(", ")}`
                      : ""}
                  </option>
                ))}
              </optgroup>
              {saved.length > 0 && (
                <optgroup label="Saved in this browser">
                  {saved.map((id) => (
                    <option key={id} value={storagePrefix + id}>
                      Saved · {id}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </label>
          <p className="scenario-note">{scenario.description}</p>
          {scenario.steps.map((step, index) => {
            const position = index + 1;
            return (
              step.fault && (
                <FaultFields
                  key={position}
                  step={position}
                  fault={step.fault}
                  change={(fault) => update({ steps: scenario.steps.with(index, { ...step, fault }) })}
                />
              )
            );
          })}
          <div className="launch">
            <ApplicationSelect target={target} items={connected} change={selectTarget} />
            <Button
              type="submit"
              disabled={unavailable}
              icon="play"
              className={external ? "" : "secondary"}
              value="run"
            >
              Run scenario
            </Button>
            {!external && (
              <Button type="submit" icon="swap" value="compare">
                Compare checkouts
              </Button>
            )}
          </div>
          <Problem error={query.error} />
          {item ? (
            <ApplicationNote item={item} scenario={scenario} />
          ) : external ? (
            <p>Check the connection in Integrations.</p>
          ) : (
            <TeachingNote target={target === "secure" ? "secure" : "vulnerable"} />
          )}

          <details className="builder">
            <summary>Scenario Builder</summary>
            <p>
              Use a preset as a starting point. Change the ID to create a new local scenario. Only use
              synthetic data. Never enter credentials or private keys.
            </p>
            <div className="grid gap-3 md:grid-cols-2">
              <label>
                Scenario ID
                <input required value={scenario.id} onChange={(e) => update({ id: e.target.value })} />
              </label>
              <label>
                Title
                <input
                  required
                  value={scenario.title}
                  onChange={(e) => update({ title: e.target.value })}
                />
              </label>
            </div>
            <label>
              Description
              <textarea
                value={scenario.description}
                onChange={(e) => update({ description: e.target.value })}
              />
            </label>
            <div className="grid gap-3 md:grid-cols-3">
              <NumberField
                label="Seed"
                min={0}
                max={2147483647}
                value={scenario.seed}
                change={(seed) => update({ seed })}
              />
              <NumberField
                label="Minimum confirmations"
                min={2}
                max={20}
                value={scenario.minConfirmations}
                change={(minConfirmations) => update({ minConfirmations })}
              />
              <NumberField
                label="Timeout (ms)"
                min={250}
                max={15000}
                value={scenario.timeoutMs}
                change={(timeoutMs) => update({ timeoutMs })}
              />
            </div>
            <Steps steps={scenario.steps} change={(steps) => update({ steps })} />
            <details>
              <summary>Scenario JSON</summary>
              <CodeBlock text={JSON.stringify(scenario, null, 2)} label="Copy scenario" />
            </details>
            <label>
              Import JSON
              <input
                type="file"
                accept=".json,application/json"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) task.mutate({ type: "import", file });
                  e.target.value = "";
                }}
              />
            </label>
            <div className="row justify-start">
              <button type="submit" value="validate">
                Validate scenario
              </button>
              <button className="secondary" type="submit" value="save">
                {saved.includes(scenario.id) ? "Replace local copy" : "Save locally"}
              </button>
              <button className="secondary" type="submit" value="export">
                Export scenario
              </button>
            </div>
          </details>
        </fieldset>
        {task.data && (
          <div role="status">
            <p className="inline">
              <Icon name="check" />
              {task.data.message}
            </p>
            {task.data.hash && (
              <details>
                <summary>Configuration hash</summary>
                <CodeBlock text={task.data.hash} />
              </details>
            )}
          </div>
        )}
        <Problem error={task.error} />
      </form>
      <Plan steps={scenario.steps} />
    </div>
  );
}
