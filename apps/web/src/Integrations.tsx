import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, Button, CodeBlock, Heading, Loading, Problem, Tag, useResource } from "./common.js";
import type { Directory } from "../../api/src/integrations.js";
import { publicDemo } from "./mode.js";
import { repository } from "./Entry.js";
import { Icon } from "./Icon.js";
import { requiredCapabilities } from "../../../packages/payment-adapters/src/index.js";
import type { Scenario } from "../../../packages/scenario-engine/src/model.js";

type Info = Directory["items"][number];
type Action = {
  action: "add" | "edit" | "test" | "check" | "disconnect" | "delete";
  profile: string;
  name?: string;
};
export function useApplications() {
  const query = useResource<Directory>("integrations");
  const connected = query.data?.items.filter((i) => i.status === "Connected") ?? [];
  return { connected, query };
}
export function ApplicationSelect({
  items,
  target,
  change,
}: {
  items: Info[];
  target: string;
  change: (value: string) => void;
}) {
  return (
    <label>
      Target application
      <select value={target} aria-label="Checkout" onChange={(e) => change(e.target.value)}>
        <option value="secure">Secure demo</option>
        <option value="vulnerable">Vulnerable demo</option>
        {items.map((i) => (
          <option key={i.id} value={i.id}>
            {i.name}
          </option>
        ))}
        {target.startsWith("app:") && !items.some((i) => i.id === target) && (
          <option value={target} disabled>
            Unavailable
          </option>
        )}
      </select>
    </label>
  );
}
export function requirements(s: Scenario, item?: Info) {
  return requiredCapabilities(s.steps).filter((c) => item && !item.capabilities.includes(c));
}
export function ApplicationNote({ item, scenario }: { item: Info; scenario?: Scenario }) {
  const missing = scenario ? requirements(scenario, item) : [];
  return (
    <div className="app-note">
      <span className="inline">
        <Tag value={item.status} />
        <b>{item.name}</b> {item.type} {item.version} · Test · Controlled logs
      </span>
      {scenario ? (
        <p>
          {item.scenarios.length} compatible presets · Requires{" "}
          {requiredCapabilities(scenario.steps).join(", ")}
        </p>
      ) : null}
      <p>Synthetic receipts only. Measures application behavior. No funds or real fulfillment.</p>
      {!!missing.length && <p className="warning">Unsupported Capability · {missing.join(", ")}</p>}
      {!scenario && !item.privacy && (
        <p className="warning">UNSUPPORTED · This adapter has no isolated privacy suite.</p>
      )}
    </div>
  );
}
function Editor({
  item,
  profiles,
  apply,
  close,
}: {
  item?: Info;
  profiles: Directory["profiles"];
  apply: (a: Action) => void;
  close: () => void;
}) {
  const [profile, setProfile] = useState(item?.profile ?? profiles[0]?.id ?? "");
  const [name, setName] = useState(item?.name ?? profiles[0]?.name ?? "");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        apply({ action: item ? "edit" : "add", profile, name: name.trim() });
      }}
    >
      <div className="row">
        <h2>{item ? "Edit configuration" : "New application"}</h2>
        <Tag value={item?.status ?? "Not Configured"} />
      </div>
      <div className="inline controls">
        <label>
          Server profile
          <select
            value={profile}
            disabled={!!item}
            onChange={(e) => {
              setProfile(e.target.value);
              setName(profiles.find((p) => p.id === e.target.value)?.name ?? "");
            }}
          >
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {p.id === "ticketshop" ? "Local" : "REST"}
              </option>
            ))}
          </select>
        </label>
        <label>
          Application name
          <input required maxLength={54} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <Button type="submit" disabled={!name.trim() || !profile}>
          {item ? "Save configuration" : "Connect application"}
        </Button>
        <Button className="ghost" onClick={close}>
          Cancel
        </Button>
      </div>
      <small>
        {item
          ? "Edit the display name here. Change ports and tokens on the API server, then reconnect."
          : "Connecting creates isolated test invoices, sends synthetic notifications and verifies scoped cleanup."}
      </small>
    </form>
  );
}
export function Integrations() {
  const client = useQueryClient();
  const { data, error, isPending } = useResource<Directory>("integrations");
  const [current, choose] = useState("");
  const [mode, set] = useState<"view" | "add" | "edit">("view");
  const [remove, confirm] = useState(false);
  const task = useMutation({
    mutationFn: (input: Action) => api<Directory>("integrations", input),
    onSuccess: (value, input) => {
      client.setQueryData(["integrations"], value);
      choose(input.profile);
      set("view");
      confirm(false);
    },
  });
  const profiles = data?.profiles ?? [],
    rows = data?.items ?? [];
  const item = rows.find((i) => i.profile === current) ?? rows[0];
  const available = profiles.filter((p) => !rows.some((i) => i.profile === p.id));
  const run = (action: Action["action"]) => {
    if (item) task.mutate({ profile: item.profile, action });
  };
  return (
    <>
      <Heading
        title="Integrations"
        actions={
          <>
            <Link to="/integrations/guide" className="btn secondary">
              Open Integration Guide
            </Link>
            <Button
              onClick={() => {
                set("add");
                confirm(false);
              }}
              disabled={!available.length || task.isPending || mode === "add"}
            >
              Add Application
            </Button>
          </>
        }
      >
        Connect isolated test applications to Fault Lab and Privacy Tests.
      </Heading>
      <Problem error={error ?? task.error} />
      {isPending && <Loading>Reading server profiles…</Loading>}
      <fieldset className="stack" disabled={task.isPending}>
        {mode !== "view" && (
          <Editor
            key={mode}
            item={mode === "edit" ? item : undefined}
            profiles={mode === "edit" ? profiles : available}
            apply={task.mutate}
            close={() => set("view")}
          />
        )}
        {task.isPending && <Loading>Checking application and applying changes…</Loading>}
        {item ? (
          <div className="integration-grid">
            <section>
              <div className="row">
                <h2>Applications</h2>
                <span className="eyebrow">{rows.length}</span>
              </div>
              <div className="profiles">
                {rows.map((i) => (
                  <button
                    type="button"
                    key={i.id}
                    aria-pressed={item.id === i.id}
                    onClick={() => {
                      choose(i.profile);
                      set("view");
                      confirm(false);
                      task.reset();
                    }}
                  >
                    <b>{i.name}</b>
                    <small>
                      {i.type} · {i.status}
                    </small>
                  </button>
                ))}
              </div>
              <small>Connections last until API restart. Server profiles stay configured.</small>
            </section>
            <section aria-label="Connection details">
              <div className="row">
                <h2>
                  <Icon name="network" />
                  {item.name}
                </h2>
                <Tag value={item.status} />
              </div>
              <div className="inline">
                <code>{item.id}</code>
                <span>
                  {item.type} · Protocol {item.version} · Test only
                </span>
              </div>
              <div className="inline">
                {item.status === "Connected" && (
                  <>
                    <Link className="btn" to={`/faults?target=${encodeURIComponent(item.id)}`}>
                      Open Fault Lab
                    </Link>
                    {item.privacy && (
                      <Link
                        className="btn secondary"
                        to={`/tests?target=${encodeURIComponent(item.id)}`}
                      >
                        Open Privacy Tests
                      </Link>
                    )}
                  </>
                )}
                <Button className="secondary" onClick={() => run("test")}>
                  Test Connection
                </Button>
                <Button className="secondary" onClick={() => run("check")}>
                  Check Compatibility
                </Button>
              </div>
              {item.test && <p role="status">{item.test}</p>}
              {item.error && (
                <p className="problem" role="alert">
                  {item.error}
                </p>
              )}
              <div className="row">
                <h3>Compatibility report</h3>
                <small>
                  Last check · {item.checkedAt ? new Date(item.checkedAt).toLocaleString() : "Never"}
                </small>
              </div>
              <div className="inline">
                <Tag
                  value={
                    item.compatible === undefined
                      ? "NOT RUN"
                      : item.compatible
                        ? "Compatible"
                        : "Incompatible"
                  }
                />
                {item.compatible && (
                  <span>
                    {item.scenarios.length} presets · {item.capabilities.join(", ")}
                  </span>
                )}
              </div>
              <div className="probe-list">
                {item.checks.map((c) => (
                  <div key={c.name} title={c.detail}>
                    <span>{c.name}</span>
                    <Tag value={c.status} />
                  </div>
                ))}
              </div>
              <p>
                Compatibility checks the test contract. Optional features reflect the adapter
                declaration. Run a scenario to evaluate the checkout.
              </p>
              <div className="inline panel-link">
                <Button
                  className="ghost"
                  onClick={() => {
                    set("edit");
                    confirm(false);
                  }}
                >
                  Edit Configuration
                </Button>
                {item.status !== "Disconnected" && (
                  <Button className="ghost" onClick={() => run("disconnect")}>
                    Disconnect
                  </Button>
                )}
                <Button className="ghost" onClick={() => confirm(!remove)}>
                  {remove ? "Cancel" : "Delete Connection"}
                </Button>
                {remove && <Button onClick={() => run("delete")}>Confirm deletion</Button>}
              </div>
            </section>
          </div>
        ) : (
          !isPending &&
          mode === "view" && (
            <section>
              <h2>
                <Icon name="network" />
                Connect your first application
              </h2>
              <p>
                Select a trusted profile with Add Application. TicketShop runs locally. Start a separate
                store process for REST.
              </p>
              <div className="split">
                <div className="stack tight">
                  <h3>Example Store A</h3>
                  <p>Secure mode · port 4101</p>
                  <CodeBlock text="npm run store:secure" />
                </div>
                <div className="stack tight">
                  <h3>Example Store B</h3>
                  <p>Vulnerable mode · port 4102</p>
                  <CodeBlock text="npm run store:vulnerable" />
                </div>
              </div>
              <p>
                Use separate terminals in the repository root. Test profiles and credentials are managed
                on the API server.
              </p>
            </section>
          )
        )}
        {!available.length && !isPending && (
          <p>All configured profiles added. Configure additional profiles on the API server.</p>
        )}
      </fieldset>
    </>
  );
}
export function IntegrationGuide() {
  return (
    <>
      <Heading
        title={publicDemo ? "Run locally" : "Integration guide"}
        actions={
          publicDemo ? (
            <a className="btn" href={repository} target="_blank" rel="noreferrer">
              View on GitHub <Icon name="external" />
            </a>
          ) : (
            <Link className="btn" to="/integrations">
              Integrations
            </Link>
          )
        }
      >
        Protocol 1.0 · Local test environments
      </Heading>
      <div className="split">
        <section>
          {publicDemo && (
            <>
              <h2>Set up ZecFault</h2>
              <p>
                This demo keeps simulated checkouts in your tab. To connect a real test store, use Node
                22.12+ on your own computer. Open the local workspace at 127.0.0.1:5173 after starting
                it.
              </p>
              <CodeBlock text={`git clone ${repository}.git\ncd Zecfault\nnpm ci\nnpm run dev`} />
            </>
          )}
          <h2>01 / Run a test application</h2>
          <p>
            Start each example in its own terminal. The in-memory stores simulate ticket delivery and
            discard each test run.
          </p>
          <CodeBlock text={"npm run store:secure\nnpm run store:vulnerable"} />
          <h2>02 / Connect and verify</h2>
          <p>
            Choose Add Application in Integrations. Select the matching server profile and connect. Check
            compatibility probes separate invoices, error handling, marker capture and cleanup.
            Unsupported presets are disabled.
          </p>
          <h2>03 / Exercise the checkout</h2>
          <p>
            Open Fault Lab and select Concurrent duplicate payment. Expect one credit, 100000 zat and one
            ticket. Inspect the timeline and evidence, export JSON and repeat against the second profile.
            Use Privacy Tests to check memo and key exposure.
          </p>
        </section>
        <section>
          <h2>Your REST application</h2>
          <p>
            Set ZECFAULT_PROFILES on the API server and restart it. Only local numeric loopback ports are
            accepted.
          </p>
          <CodeBlock text={'ZECFAULT_PROFILES=[{"id":"store","name":"Store","port":4103}]'} />
          <p>
            Implement health, capabilities, invoice creation and inspection, payment delivery, scoped
            logs and reset under /zecfault. Keep credentials on the server and use a separate test
            database.
          </p>
          <p>
            See <code>docs/INTEGRATION_GUIDE.md</code> in the repository for the full wire contract,
            examples and limitations.
          </p>
          <a
            href={publicDemo ? `${repository}/blob/main/docs/INTEGRATION_GUIDE.md` : "/docs/"}
            target="_blank"
            rel="noreferrer"
          >
            {publicDemo ? "Integration guide ↗" : "ZecFault API reference ↗"}
          </a>
        </section>
      </div>
    </>
  );
}
