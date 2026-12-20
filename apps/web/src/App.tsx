import { BrowserRouter, Link, NavLink, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider, useQuery, useMutation } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Target } from "../../../packages/shared/src/index.js";
import type { InvoiceView } from "../../../packages/test-runner/src/contract.js";
import {
  Button,
  CodeBlock,
  Dropdown,
  Heading,
  Network,
  Problem,
  Tag,
  TargetPicker,
  TeachingNote,
  prefersFixture,
  api,
  useNetwork,
  useResource,
} from "./common.js";
import { Integrations, IntegrationGuide } from "./Integrations.js";
import { Entry, repository, startPath } from "./Entry.js";
import { publicDemo } from "./mode.js";
import { Icon } from "./Icon.js";
import { History, useFaults } from "./History.js";
import { LogAnalyzer, BatchInspector } from "./DataTools.js";
import { Inspect } from "./Inspect.js";
import { Lab } from "./Lab.js";
import { FaultLab } from "./FaultLab.js";
import { Runner, Reports } from "./Tests.js";

const links = [
  ["/", "Overview"],
  ["/faults", "Fault Lab"],
  ["/tests", "Privacy Tests"],
  ["/reports", "Reports"],
  ["/inspect", "Inspector"],
  ["/compare", "Comparison"],
  ["/lab", "Payment Lab"],
  ["/integrations", publicDemo ? "Run locally" : "Integrations"],
] as const;
function Navigation() {
  const health = useQuery({
    queryKey: ["health"],
    queryFn: () => api<{ ok: true }>("health"),
    refetchInterval: 30000,
    refetchOnWindowFocus: true,
  });
  const network = useNetwork();
  const { pathname } = useLocation();
  const section = links.find(([to]) => to === pathname || pathname.startsWith(`${to}/`));
  const activePath = section?.[0] ?? pathname;
  const nav = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const bar = nav.current;
    if (!bar) return;
    const link = [...bar.querySelectorAll<HTMLAnchorElement>(".nav-links > a, .utilities > a")].find(
      (item) => item.pathname === activePath,
    );
    const menu = bar.querySelector<HTMLElement>(".nav-more > button");
    const align = () => {
      const target = link?.offsetWidth ? link : menu;
      if (!target) return;
      const track = bar.getBoundingClientRect();
      const bounds = target.getBoundingClientRect();
      bar.style.setProperty("--nav-left", `${bounds.left - track.left}px`);
      bar.style.setProperty("--nav-right", `${track.right - bounds.right}px`);
    };
    align();
    const resize = new ResizeObserver(align);
    resize.observe(bar);
    for (const item of bar.children) resize.observe(item);
    if (link) resize.observe(link);
    return () => resize.disconnect();
  }, [activePath]);
  const { refetch } = health;
  useEffect(() => {
    const retry = () => void refetch({ cancelRefetch: false });
    window.addEventListener("zecfault:retry-health", retry);
    return () => window.removeEventListener("zecfault:retry-health", retry);
  }, [refetch]);
  const state =
    health.isError || network.isError
      ? "offline"
      : network.isFetching
        ? "busy"
        : network.data
          ? "checked"
          : "idle";
  const description = health.isError
    ? publicDemo
      ? "Demo unavailable"
      : "Local API offline"
    : network.isError
      ? "Testnet unavailable"
      : network.isFetching
        ? "Checking Testnet"
        : network.data
          ? `Testnet at block ${network.data.height}`
          : "Testnet not checked";
  const items = links.map(([to, label]) => (
    <NavLink
      key={to}
      aria-label={to === "/inspect" ? "Transaction Inspector" : label}
      to={to}
      end={to === "/"}
    >
      {label}
    </NavLink>
  ));
  return (
    <nav className="nav" aria-label="Workspace" ref={nav}>
      <Link className="brand" to={startPath}>
        <img width="29" height="29" alt="" src="/mark.svg" />
        ZecFault
      </Link>
      <div className="nav-links">{items}</div>
      <Dropdown
        className="nav-more"
        label="Workspace sections"
        buttonClass="ghost"
        trigger={
          <>
            <Icon name="menu" />
            {section?.[1] ?? "Sections"}
          </>
        }
      >
        {items}
      </Dropdown>
      <div className="utilities">
        <Dropdown
          label={description}
          buttonClass="network-toggle ghost"
          trigger={
            <>
              <span className="beacon" data-state={state} />
              {health.isError ? "API offline" : "Testnet"}
              <Icon name="down" size={14} />
            </>
          }
        >
          <div className="connection-status">
            <span>
              {health.isPending
                ? "Connecting…"
                : health.isError
                  ? publicDemo
                    ? "Demo unavailable"
                    : "Local API offline"
                  : publicDemo
                    ? "Browser demo ready"
                    : "Local API online"}
            </span>
            {!health.isError && <span>{description}</span>}
          </div>
          <Network />
        </Dropdown>
        <NavLink to="/guide" className="tool" aria-label="Documentation">
          <Icon name="book" size={20} />
          <span className="tooltip">Documentation</span>
        </NavLink>
        <NavLink to="/settings" className="tool" aria-label="Settings">
          <Icon name="settings" size={21} />
          <span className="tooltip">Settings</span>
        </NavLink>
      </div>
    </nav>
  );
}
function Workspace() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
    document.title =
      document.querySelector("main h1")?.textContent ??
      links.find(([to]) => pathname.startsWith(`${to}/`))?.[1] ??
      "Workspace";
  }, [pathname]);
  return (
    <main tabIndex={-1} className="workspace">
      <div key={pathname.split("/")[1]} className="page">
        <Routes>
          <Route path="/" element={<Overview />} />
          <Route path="/faults/:id?" element={<FaultLab />} />
          <Route path="/inspect/batch" element={<BatchInspector />} />
          <Route path="/tests/logs" element={<LogAnalyzer />} />
          <Route path="/inspect" element={<Inspect key="inspect" />} />
          <Route path="/compare" element={<Inspect key="compare" compare />} />
          <Route path="/lab" element={<Lab />} />
          <Route path="/tests" element={<Runner />} />
          <Route path="/reports/:id?" element={<Reports />} />
          <Route path="/integrations" element={publicDemo ? <IntegrationGuide /> : <Integrations />} />
          <Route path="/integrations/guide" element={<IntegrationGuide />} />
          <Route path="/guide" element={<Guide />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </div>
    </main>
  );
}

function Overview() {
  const [target, setTarget] = useState<Target>("secure");
  const preview = useMutation({
    mutationFn: () => api<{ steps: (InvoiceView & { action: string })[] }>("demo/preview", { target }),
  });
  const scenarios = useResource<unknown[]>("scenarios");
  const catalog = useResource<unknown[]>("faults/catalog");
  const tests = useResource<unknown[]>("tests/catalog");
  const recent = useFaults();
  const status = useResource<{ ok: true }>("health");
  return (
    <>
      <Heading
        title="Overview"
        actions={
          <Link className="btn" to="/faults">
            Open Fault Lab <Icon name="arrow" />
          </Link>
        }
      >
        {publicDemo
          ? "Public demo · Simulate payment failures in this tab. Live Testnet reads use a public provider."
          : "Test Zcash checkouts under failure and trace their recovery."}
      </Heading>
      <div className="metrics">
        {(
          [
            ["Scenarios", scenarios, "/faults"],
            ["Fault types", catalog, "/faults"],
            ["Privacy & payment checks", tests, "/tests"],
            ["Recent fault runs", recent, "/reports?type=faults"],
          ] as const
        ).map(([label, q, to]) => (
          <Link key={label} to={to}>
            <span className="eyebrow">{label}</span>
            <span className="number">{q.isError ? "—" : (q.data?.length ?? "…")}</span>
            <Icon name="external" size={18} />
          </Link>
        ))}
      </div>
      <Problem error={scenarios.error ?? catalog.error ?? tests.error} />
      <div className="split">
        <section>
          <div className="row">
            <h2>
              <Icon name="pulse" />
              Checkout walkthrough
            </h2>
            <Tag value="FIXTURE" />
          </div>
          <p>Follow one simulated payment through confirmation and a repeat delivery.</p>
          <div className="inline controls">
            <TargetPicker
              disabled={preview.isPending}
              target={target}
              change={(v) => {
                setTarget(v);
                preview.reset();
              }}
            />
            <Button icon="play" disabled={preview.isPending} onClick={() => preview.mutate()}>
              {preview.isPending ? "Running…" : "Run walkthrough"}
            </Button>
          </div>
          <TeachingNote target={target} />
          <Problem error={preview.error} />
          {preview.data ? (
            <div className="scroll reveal">
              <table aria-label="Checkout walkthrough">
                <thead>
                  <tr>
                    <th>Action</th>
                    <th>Invoice</th>
                    <th>Credits</th>
                    <th>Credited (zat)</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.data.steps.map((step) => (
                    <tr key={step.action}>
                      <td>{step.action}</td>
                      <td>
                        <Tag value={step.state} />
                      </td>
                      <td>{step.credits}</td>
                      <td>{step.creditedZat}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          <Link className="panel-link" to="/tests">
            Open test runner <Icon name="arrow" />
          </Link>
        </section>
        <section className="system" aria-label="Connection status">
          <div className="row">
            <h2>
              <Icon name="terminal" />
              {publicDemo ? "Browser demo" : "Local API"}
            </h2>
            <Tag value={status.isPending ? "PENDING" : status.isError ? "UNAVAILABLE" : "ONLINE"} />
          </div>
          {status.isError && <Problem error={status.error} />}
          <Network />
        </section>
      </div>
      <History limit={4} />
    </>
  );
}
function Settings() {
  const [demo, set] = useState(prefersFixture);
  const [error, setError] = useState<Error>();
  return (
    <>
      <Heading title="Settings">Connection and inspection preferences</Heading>
      <div className="split">
        <div className="stack">
          <section>
            <h2>Default data source</h2>
            <label className="check switch">
              <input
                type="checkbox"
                checked={demo}
                onChange={(e) => {
                  try {
                    localStorage.setItem("studio-source", e.target.checked ? "FIXTURE" : "LIVE");
                    set(e.target.checked);
                    setError(undefined);
                  } catch {
                    setError(
                      new Error(
                        "This browser blocks local storage. Choose a source in Inspector or Comparison.",
                      ),
                    );
                  }
                }}
              />
              Open inspection and comparison in fixture mode
            </label>
            <Problem error={error} />
            <p>
              This choice and saved scenarios stay in this browser. Live queries send your TXID to the
              Testnet provider.
            </p>
          </section>
          <section>
            {publicDemo ? (
              <>
                <h2>Browser demo</h2>
                <p>
                  Export reports before reloading. Run ZecFault locally for HTTP faults, external stores
                  and custom RPC settings.
                </p>
                <Link to="/integrations">
                  Run locally <Icon name="arrow" />
                </Link>
              </>
            ) : (
              <>
                <h2>Server configuration</h2>
                <p>
                  Set <code>ZCASH_RPC_URL</code> and <code>ZCASH_TIMEOUT_MS</code> on the server, then
                  restart the API. Keep credentials on the server.
                </p>
              </>
            )}
            <Link to="/guide">
              Developer documentation <Icon name="arrow" />
            </Link>
          </section>
        </div>
        <Network />
      </div>
    </>
  );
}
function Guide() {
  return (
    <>
      <Heading
        title="Developer documentation"
        actions={
          <a
            href={publicDemo ? repository : "/docs/"}
            target="_blank"
            rel="noreferrer"
            className="btn secondary"
          >
            {publicDemo ? "View on GitHub" : "Open interactive API documentation"}{" "}
            <Icon name="external" />
          </a>
        }
      />
      <div className="guide">
        <nav aria-label="On this page">
          {[
            ["resilience", "Payment resilience"],
            ["checkout", "Checkout testing"],
            ["sources", "Data sources"],
          ].map(([id, title]) => (
            <a key={id} href={`#${id}`}>
              {title}
            </a>
          ))}
        </nav>
        <div className="stack">
          <section id="resilience">
            <h2>Payment resilience</h2>
            <Link to="/integrations/guide">Open Integration Guide →</Link>
            <p>
              In <Link to="/faults">Fault Lab</Link>, select a scenario and choose Compare checkouts.
              Match the failed checks to the recovery timeline. Export JSON for a complete record of the
              run.
            </p>
            <CodeBlock
              text={
                "npm run cli -- doctor\nnpm run cli -- scenarios list\nnpm run cli -- scenarios run rpc-outage\nnpm run cli -- compare --scenario duplicate-payment-race"
              }
            />
            <p>
              Use <code>PaymentAppAdapter</code> in packages/payment-adapters to connect a local test
              instance. See docs/ADAPTER_GUIDE.md for a ticket shop example.
            </p>
          </section>
          <section id="checkout">
            <h2>Checkout testing</h2>
            <p>
              Run both fixture suites from the repository root. Exit 1 indicates failed checks or
              execution errors. Exit 3 indicates skipped checks without failures.
            </p>
            <CodeBlock
              text={
                "npm run cli -- test --target vulnerable\nnpm run cli -- test --target secure --id PAY-001\nnpm run cli -- report --target secure --format junit"
              }
            />
            <p>
              Implement <code>CheckoutFactory</code> in packages/test-runner/src/contract.ts to test your
              own controlled checkout. See docs/INTEGRATION.md for the evidence and identity rules.
            </p>
          </section>
          <section id="sources">
            <h2>Data sources</h2>
            <p>
              LIVE_TESTNET uses the configured Testnet provider. MOCK identifies local services and
              checkout responses. FIXTURE identifies synthetic data. UNAVAILABLE means required evidence
              could not be obtained.
            </p>
            <p>
              Fault Lab uses synthetic payment evidence. A live height check only verifies provider
              connectivity. A public TXID cannot prove shielded receipt. The CLI verify command requires
              an authorized local wallet. Never paste keys here.
            </p>
            <CodeBlock
              text={
                "npm run cli -- status\nnpm run cli -- inspect <txid>\nnpm run cli -- verify --input receipt.json"
              }
            />
            <a href="https://zips.z.cash/zip-0321" target="_blank" rel="noreferrer">
              Read the ZIP-321 specification <Icon name="external" />
            </a>
          </section>
        </div>
      </div>
    </>
  );
}
const client = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});
export function App() {
  return (
    <QueryClientProvider client={client}>
      <BrowserRouter>
        <Entry navigation={<Navigation />}>
          <Workspace />
        </Entry>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
