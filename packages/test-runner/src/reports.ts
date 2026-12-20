import type { Format } from "../../shared/src/index.js";
import type { Report, TestResult } from "./index.js";

const xml = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
function details(item: TestResult) {
  return [
    `Expected: ${item.expected}`,
    `Observed: ${item.observed}`,
    `Evidence: ${item.evidence.join(" | ") || "Unavailable"}`,
    `Recommendation: ${item.recommendation}`,
    `Limitations: ${item.limitations.join(" ")}`,
  ];
}
export function exportReport(report: Report, format: Format | "terminal") {
  const { application, version, timestamp, durationMs, counts, results, network, source, limitations } =
    report;
  if (format === "json") return JSON.stringify(report, null, 2);
  const header = [
    application,
    ...(report.runId ? [report.runId, report.adapterVersion] : []),
    `suite ${version}`,
    network,
    source,
    timestamp,
    `${durationMs} ms`,
    report.cancelled ? "cancelled" : "complete",
  ].join(" · ");
  if (format === "junit") {
    const cases = results.map((item) => {
      const body = xml(details(item).join("\n"));
      const tag =
        item.status === "PASS"
          ? null
          : ["SKIP", "WARNING", "UNSUPPORTED", "NOT RUN"].includes(item.status)
            ? "skipped"
            : item.status === "FAIL"
              ? "failure"
              : "error";
      const outcome = tag ? `<${tag} message="${xml(item.observed)}">${body}</${tag}>` : "";
      return `<testcase classname="ZcashStudio" name="${xml(`${item.id} ${item.name}`)}" time="${item.durationMs / 1000}">${outcome}<system-out>${xml(`${item.source} ${item.severity}\n`)}${body}</system-out></testcase>`;
    });
    return `<?xml version="1.0" encoding="UTF-8"?>\n<testsuite name="${xml(application)}" timestamp="${timestamp}" tests="${results.length}" failures="${counts.FAIL}" errors="${counts.ERROR}" skipped="${counts.SKIP + (counts.WARNING ?? 0) + (counts.UNSUPPORTED ?? 0) + (counts["NOT RUN"] ?? 0)}" time="${durationMs / 1000}">\n<properties><property name="context" value="${xml(header)}"/><property name="passed" value="${counts.PASS}"/></properties>\n${cases.join("\n")}\n</testsuite>`;
  }
  const markdown = format === "markdown";
  return [
    (markdown ? "# " : "") + header,
    Object.entries(counts)
      .map(([k, v]) => `${k} ${v}`)
      .join(" · "),
    ...limitations,
    ...results.flatMap((item) => [
      "",
      (markdown ? "## " : "") +
        [item.status, item.id, item.name, item.severity, item.source, `${item.durationMs} ms`].join(
          " · ",
        ),
      ...details(item).map((s) => (markdown ? "- " : "  ") + s),
    ]),
  ].join("\n");
}
export const formats = {
  json: { mime: "application/json", extension: "json" },
  markdown: { mime: "text/markdown", extension: "md" },
  junit: { mime: "application/xml", extension: "xml" },
};
