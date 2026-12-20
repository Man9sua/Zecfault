import { useState, useRef, useEffect, useId, type ReactNode, type ComponentProps } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Target } from "../../../packages/shared/src/index.js";
import { publicDemo } from "./mode.js";
import { Icon, type IconName } from "./Icon.js";

export function downloadJson(filename: string, data: unknown) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function api<T>(path: string, body?: unknown): Promise<T> {
  if (
    import.meta.env.MODE === "public-demo" &&
    path !== "network/status" &&
    !path.startsWith("transactions/")
  ) {
    const { request } = await import("./demo/runtime.js");
    return structuredClone(await request(path, body)) as T;
  }
  const response = await fetch(`/api/${path}`, {
    cache: "no-store",
    signal: AbortSignal.timeout(33000),
    ...(body === undefined
      ? {}
      : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  }).catch(() => {
    window.dispatchEvent(new Event("zecfault:retry-health"));
    throw new Error(
      publicDemo
        ? "Testnet service unavailable. Try again later."
        : "Local API unavailable or request timed out. Check the API process.",
    );
  });
  const data = await response.json().catch(() => {
    throw new Error(
      publicDemo
        ? "Unexpected Testnet service response."
        : "Invalid API response. Check the local proxy.",
    );
  });
  if (!response.ok) throw new Error(data.error?.message ?? "Request failed.");
  return data;
}

export function useResource<T>(path: string, enabled = true) {
  return useQuery({
    queryKey: [path],
    queryFn: () => api<T>(path),
    enabled,
    staleTime: ["scenarios", "faults/catalog", "tests/catalog", "fixtures"].includes(path) ? 60_000 : 0,
  });
}
export function Heading({
  title,
  children,
  actions,
}: {
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="heading">
      <div>
        <h1>{title}</h1>
        {children && <div className="subtitle">{children}</div>}
      </div>
      {actions && <div className="actions">{actions}</div>}
    </div>
  );
}
export function Problem({ error }: { error?: Error | null }) {
  if (!error) return null;
  return (
    <div className="problem" role="alert">
      <Icon name="warning" />
      <span>{error.message}</span>
    </div>
  );
}
export function Empty({ children, icon = "empty" }: { children: ReactNode; icon?: IconName }) {
  return (
    <div className="empty">
      <Icon name={icon} size={23} />
      <div>{children}</div>
    </div>
  );
}
export function Loading({ children }: { children: ReactNode }) {
  return (
    <div className="loading">
      <Icon name="refresh" />
      {children}
    </div>
  );
}
export function Button({
  icon,
  children,
  className = "",
  ...props
}: ComponentProps<"button"> & { icon?: IconName }) {
  return (
    <button type="button" className={className} {...props}>
      {icon && <Icon name={icon} />}
      {children}
    </button>
  );
}
const statusIcon: Record<string, IconName> = {
  Connected: "check",
  Compatible: "check",
  UNSUPPORTED: "warning",
  Incompatible: "cross",
  PASS: "check",
  CONFIRMED: "check",
  FAIL: "cross",
  ERROR: "cross",
  RUNNING: "refresh",
  PENDING: "clock",
  SKIP: "right",
  CANCELLED: "pause",
  WARNING: "warning",
  HIGH: "warning",
  UNAVAILABLE: "warning",
  UNKNOWN: "info",
  "NOT RUN": "clock",
  REVALIDATION_REQUIRED: "warning",
  ORPHANED: "warning",
  EXPIRED: "clock",
};
export function Tag({ value }: { value: string }) {
  const icon = statusIcon[value];
  return (
    <span key={value} className="tag" data-value={value}>
      {icon && <Icon name={icon} size={14} />}
      {value}
    </span>
  );
}
export function Progress({ value, max, label }: { value: number; max: number; label: string }) {
  return <progress aria-label={label} value={value} max={max} />;
}
export function Copy({
  text,
  label = "Copy",
  compact = false,
}: {
  text: string;
  label?: string;
  compact?: boolean;
}) {
  const [status, set] = useState("");
  useEffect(() => {
    if (!status) return;
    const timeout = setTimeout(() => set(""), 1800);
    return () => clearTimeout(timeout);
  }, [status]);
  return (
    <>
      <Button
        icon={status === "Copied" ? "check" : "copy"}
        className={compact ? "ghost icon-button" : "secondary small"}
        aria-label={label}
        title={label}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            set("Copied");
          } catch {
            set("Copy manually");
          }
        }}
      >
        {!compact && label}
      </Button>
      {status && (
        <span role="status" className="toast">
          {status}
        </span>
      )}
    </>
  );
}
export function CodeBlock({ text, label = "Copy" }: { text: string; label?: string }) {
  return (
    <div className="code-block">
      <pre>{text}</pre>
      <Copy compact label={label} text={text} />
    </div>
  );
}
export function Dropdown({
  label,
  trigger,
  children,
  className = "",
  buttonClass = "secondary small",
}: {
  label: string;
  trigger: ReactNode;
  children: ReactNode;
  className?: string;
  buttonClass?: string;
}) {
  const [open, set] = useState(false),
    ref = useRef<HTMLDivElement>(null),
    toggle = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      if (e.target instanceof Node && !ref.current?.contains(e.target)) set(false);
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        set(false);
        toggle.current?.focus();
      }
    };
    const select = (e: Event) => {
      if (e.target instanceof Element && e.target.closest("a")) set(false);
    };
    const panel = ref.current;
    panel?.addEventListener("click", select);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      panel?.removeEventListener("click", select);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [open]);
  return (
    <div className={`dropdown ${className}`} ref={ref}>
      <button
        ref={toggle}
        type="button"
        className={buttonClass}
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => set(!open)}
      >
        {trigger}
      </button>
      {open && (
        <div id={id} className="dropdown-panel">
          {children}
        </div>
      )}
    </div>
  );
}
export function Exports({ id, kind }: { id: string; kind: "runs" | "reports" }) {
  const path = `/api/${kind}/${id}`;
  function download(format: string, suffix: string) {
    if (import.meta.env.MODE !== "public-demo") return { href: path + suffix, download: true };
    return {
      href: "#download",
      onClickCapture: async (event: React.MouseEvent) => {
        event.preventDefault();
        const { save } = await import("./demo/runtime.js");
        save(kind, id, format);
      },
    };
  }
  return (
    <Dropdown
      label="Export"
      trigger={
        <>
          <Icon name="export" />
          Export
          <Icon name="down" size={15} />
        </>
      }
    >
      {Object.entries({ json: "JSON", markdown: "Markdown", junit: "JUnit XML" }).map(
        ([format, label]) => (
          <a
            key={format}
            {...download(format, `${kind === "runs" ? "/report" : "/export"}?format=${format}`)}
          >
            Download {label}
          </a>
        ),
      )}
      {kind === "runs" && <a {...download("timeline", "/timeline")}>Download timeline</a>}
    </Dropdown>
  );
}
export function Modal({
  title,
  children,
  trigger,
}: {
  title: string;
  children: ReactNode;
  trigger: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  return (
    <>
      <Button className="secondary small" icon="sliders" onClick={() => ref.current?.showModal()}>
        {trigger}
      </Button>
      <dialog aria-labelledby={id} ref={ref}>
        <div className="row">
          <h2 id={id}>{title}</h2>
          <Button
            className="icon-button ghost"
            aria-label="Close"
            icon="cross"
            onClick={() => ref.current?.close()}
          />
        </div>
        {children}
      </dialog>
    </>
  );
}
export function useNetwork() {
  return useResource<{ height: number; source: "LIVE" }>("network/status", false);
}
export function Network() {
  const q = useNetwork();
  return (
    <section className="connection">
      <h2>
        <Icon name="network" />
        Testnet connection
      </h2>
      <Problem error={q.error} />
      {!q.error && q.data ? (
        <div className="stack tight">
          <span className="number">{q.data.height.toLocaleString("en-US")}</span>
          <p className="inline">
            <Tag value="LIVE_TESTNET" />
            Block height at {new Date(q.dataUpdatedAt).toLocaleTimeString()}
          </p>
        </div>
      ) : (
        !q.error && <p>Read the current block height from the configured Zebra RPC provider.</p>
      )}
      <Button icon="refresh" disabled={q.isFetching} className="secondary" onClick={() => q.refetch()}>
        {q.isFetching ? "Checking…" : q.data ? "Refresh height" : "Check connection"}
      </Button>
    </section>
  );
}
export function TargetPicker({
  target,
  change,
  disabled = false,
}: {
  target: Target;
  change: (target: Target) => void;
  disabled?: boolean;
}) {
  return (
    <label>
      Checkout
      <select value={target} disabled={disabled} onChange={(e) => change(e.target.value as Target)}>
        <option value="secure">Secure demo</option>
        <option value="vulnerable">Vulnerable demo</option>
      </select>
    </label>
  );
}

export function prefersFixture() {
  try {
    return localStorage.getItem("studio-source") === "FIXTURE";
  } catch {
    return false;
  }
}
export function TeachingNote({ target }: { target: Target }) {
  return target === "vulnerable" ? (
    <p className="warning">
      <Icon name="warning" />
      Intentionally vulnerable demo. Use synthetic data only.
    </p>
  ) : null;
}
