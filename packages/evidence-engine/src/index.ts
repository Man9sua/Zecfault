import type {
  Assertion,
  Event,
  FaultReport,
  FaultRun,
  Snapshot,
} from "../../scenario-engine/src/model.js";

const unsafe = /[\p{Cc}\p{Cs}\p{Bidi_Control}\u2028\u2029\ufffe\uffff]/gu;
const escapeCode = (c: string) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`;
const plain = (text: string) => text.replace(unsafe, escapeCode);
const entities = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const xml = (text: string) => entities(text).replaceAll('"', "&quot;").replaceAll("'", "&apos;");
const markdown = (text: string) =>
  entities(plain(text)).replace(/[\\`*[\]~|]|(?<!\w)_|_(?!\w)/g, "\\$&");

function snapshot(s: Snapshot) {
  return [
    `invoice=${s.invoice}`,
    `payment=${s.payment}`,
    `ledger=${s.ledger}`,
    `credits=${s.credits}`,
    `credited=${s.creditedZat} zat`,
    `fulfillments=${s.fulfillments}`,
    `verified=${s.verified}`,
    `reason=${s.reason}`,
  ].join(", ");
}

function timeline(event: Event) {
  const { seq, at, elapsedMs, step, kind, detail, source, state, observation: o } = event;
  const lines = [`#${seq} +${elapsedMs} ms at ${at} · step ${step} · ${kind} [${source}] ${detail}`];
  if (o) {
    lines.push(
      [
        `Observation · ${o.layer} [${o.source}] ${o.network} at ${o.timestamp}`,
        `${o.evidenceType} · ${o.validation}`,
        `height=${o.height ?? "unknown"}`,
        `tip height=${o.tipHeight ?? "unknown"}`,
        `confirmations=${o.confirmations ?? "unknown"}`,
        `scan height=${o.scanHeight ?? "unknown"}`,
        `Limitations · ${o.limitations}`,
      ].join(" · "),
    );
  }
  if (state) lines.push(`State · ${snapshot(state)}`);
  return lines;
}

function assertion(a: Assertion) {
  return `${a.pass ? "PASS" : "FAIL"} · step ${a.step} · ${a.id} · Expected ${a.expected} · Observed ${a.observed}`;
}

function comparison(reports: FaultReport[], md: boolean) {
  const text = md ? markdown : plain;
  const row = (label: string, value: (r: FaultReport) => string) =>
    [label, ...reports.map(value)].map(text);
  const rows = [
    row("Target", (r) => r.target),
    row("Result", (r) => r.status),
    row("Evidence level", (r) => r.level),
    row("Invoice", (r) => r.final?.invoice ?? "unknown"),
    row("Payment", (r) => r.final?.payment ?? "unknown"),
    row("Ledger", (r) => r.final?.ledger ?? "unknown"),
    row("Credits", (r) => String(r.final?.credits ?? "unknown")),
    row("Credited (zat)", (r) => String(r.final?.creditedZat ?? "unknown")),
    row("Fulfillments", (r) => String(r.final?.fulfillments ?? "unknown")),
    row("Failed assertions", (r) =>
      r.assertions.length
        ? `${r.assertions.filter((a) => !a.pass).length}/${r.assertions.length}`
        : "none run",
    ),
    row("Duration", (r) => `${r.durationMs} ms`),
    row("Recovery", (r) => (r.recoveryMs === null ? "not measured" : `${r.recoveryMs} ms`)),
    row("Cleanup", (r) => (r.cleaned ? "complete" : "unconfirmed")),
  ];
  if (md)
    rows.splice(
      1,
      0,
      row("---", () => "---"),
    );
  const widths = Array.from({ length: reports.length + 1 }, (_, i) =>
    md ? 0 : Math.max(...rows.map((cells) => cells[i]?.length ?? 0)),
  );
  return rows.map((cells) => `| ${cells.map((cell, i) => cell.padEnd(widths[i] ?? 0)).join(" | ")} |`);
}

function summary(view: FaultRun, md: boolean) {
  const text = md ? markdown : plain;
  const { scenario: s, reports } = view;
  const lines = [
    (md ? "# " : "") + text(`ZecFault · ${s.title}`),
    "",
    ...[
      `Run ${view.id} · ${view.state} · progress ${view.completed}/${view.total}`,
      `Scenario ${s.id} v${s.version} · seed ${s.seed} · minimum confirmations ${s.minConfirmations} · timeout ${s.timeoutMs} ms · cleanup ${s.cleanup}`,
      `Description · ${s.description}`,
      ...s.steps.flatMap(({ fault }) =>
        fault
          ? [
              `Configured fault · ${fault.type} on ${fault.target}` +
                (fault.delayMs !== undefined ? ` · delay ${fault.delayMs} ms` : "") +
                (fault.count !== undefined ? ` · count ${fault.count}` : ""),
            ]
          : [],
      ),
      ...s.preconditions.map((p) => `Precondition · ${p}`),
      ...s.invariants.map((i) => `Invariant · ${i}`),
    ].map((line) => (md ? "- " : "") + text(line)),
  ];
  if (reports.length) {
    lines.push(
      "",
      (md ? "## " : "") + (reports.length > 1 ? "Checkout comparison" : "Checkout result"),
      "",
      ...comparison(reports, md),
    );
  }
  view.targets.forEach((target, i) => {
    if (reports.some((r) => r.target === target)) return;
    lines.push(
      "",
      (md ? "## " : "") + text(`${target} · No final report`),
      "",
      ...(view.timelines[i] ?? []).flatMap(timeline).map((line) => (md ? "- " : "") + text(line)),
    );
  });
  return lines.join("\n");
}

function details(r: FaultReport, md: boolean) {
  const text = md ? markdown : plain;
  const item = (line: string) => (md ? "- " : "  ") + text(line);
  return [
    (md ? "## " : "") + text(`${r.target} · ${r.status}`),
    "",
    item(`Report ${r.id} · ${r.environment} · ${r.level}`),
    item(`Configuration hash ${r.hash}`),
    item(`${r.started} to ${r.ended} · ${r.durationMs} ms`),
    ...r.limitations.map((limit) => item(`Limitation · ${limit}`)),
    item(`Final state · ${r.final ? snapshot(r.final) : "unavailable"}`),
    "",
    `${md ? "### " : ""}Assertions`,
    "",
    ...(r.assertions.length ? r.assertions.map((a) => item(assertion(a))) : ["No assertions recorded."]),
    "",
    `${md ? "### " : ""}Timeline`,
    "",
    ...(r.timeline.length
      ? r.timeline.flatMap((e) => timeline(e).map((line, i) => (i ? "  " : "") + item(line)))
      : ["No events recorded."]),
  ].join("\n");
}

function junit(view: FaultRun) {
  const { reports } = view;
  const attr = (value: string) => xml(plain(value));
  const name = attr(`ZecFault.${view.scenario.id}`);
  const count = (...statuses: FaultReport["status"][]) =>
    reports.filter((r) => statuses.includes(r.status)).length;
  const seconds = reports.reduce((ms, r) => ms + r.durationMs, 0) / 1000;
  const cases = reports.map((r) => {
    const tag = r.status === "FAIL" ? "failure" : r.status === "ERROR" ? "error" : "skipped";
    const failed = r.assertions.filter((a) => !a.pass).map(assertion);
    const reason = failed.length ? failed : r.limitations;
    const message = attr(reason[0] ?? r.status);
    const outcome =
      r.status === "PASS"
        ? ""
        : tag === "skipped"
          ? `<skipped message="${message}"/>`
          : `<${tag} message="${message}">${xml(reason.map(plain).join("\n"))}</${tag}>`;
    return [
      `  <testcase classname="${name}" name="${attr(r.target)}" time="${r.durationMs / 1000}">`,
      outcome,
      `    <system-out>${xml(details(r, false))}</system-out>`,
      "  </testcase>",
    ].join("\n");
  });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuite name="${name}" tests="${reports.length}" failures="${count("FAIL")}" errors="${count("ERROR")}" skipped="${count("SKIP", "CANCELLED")}" time="${seconds}">`,
    ...cases,
    `  <system-out>${xml(summary(view, false))}</system-out>`,
    "</testsuite>",
  ].join("\n");
}

export function formatRun(view: FaultRun, format: "json" | "markdown" | "junit" | "terminal"): string {
  if (format === "json") {
    return JSON.stringify(view, null, 2)
      .replace(unsafe, (c) => (c === "\n" ? c : escapeCode(c)))
      .replace(/[<>&]/g, escapeCode);
  }
  if (format === "junit") return junit(view);
  const md = format === "markdown";
  return [summary(view, md), ...view.reports.map((r) => details(r, md))].join("\n\n");
}
