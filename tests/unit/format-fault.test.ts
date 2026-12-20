import { describe, expect, it } from "vitest";
import { formatRun } from "../../packages/evidence-engine/src/index.js";
import type { FaultReport, FaultRun, Scenario } from "../../packages/scenario-engine/src/model.js";
import { observedTxid } from "../../packages/shared/src/index.js";

const hash = "cf".repeat(32);
const started = "2026-12-17T12:00:00.000Z";
const scenario: Scenario = {
  id: "scan",
  version: 1,
  title: "Stale scan",
  description: "Check a delayed scan.",
  seed: 42,
  minConfirmations: 2,
  timeoutMs: 5000,
  cleanup: "reset",
  steps: [{ action: "create" }, { action: "activate", fault: { type: "stale-scan", target: "wallet" } }],
  preconditions: ["Invoice open"],
  invariants: ["Hold until verified"],
};

function report(target: "secure" | "vulnerable", status: FaultReport["status"]): FaultReport {
  const pass = status === "PASS";
  const credits = pass ? 0 : 1;
  const final: FaultReport["final"] = {
    invoice: pass ? "PENDING" : "CONFIRMED",
    payment: "OBSERVED",
    ledger: pass ? "HELD" : "POSTED",
    credits,
    creditedZat: credits * 500,
    fulfillments: credits,
    verified: false,
    reason: "Behind tip",
  };
  return {
    id: target,
    target,
    status,
    hash,
    scenario,
    environment: "Local checkout",
    level: "FIXTURE_SIMULATION",
    started,
    ended: "2026-12-17T12:00:00.250Z",
    durationMs: 250,
    recoveryMs: pass ? 0 : null,
    limitations: ["Simulated scan only"],
    cleaned: true,
    final,
    assertions: [
      { step: 2, id: "no-credit", expected: "0 credits", observed: `${credits} credits`, pass },
    ],
    timeline: [
      {
        seq: 1,
        at: started,
        elapsedMs: 0,
        step: 2,
        kind: "scan",
        source: "MOCK",
        detail: observedTxid,
        state: final,
        observation: {
          layer: "wallet",
          source: "FIXTURE",
          network: "testnet",
          timestamp: started,
          height: null,
          confirmations: 0,
          scanHeight: 17,
          evidenceType: "wallet scan",
          validation: "UNKNOWN",
          limitations: "No live receipt",
        },
      },
    ],
  };
}

function run(): FaultRun {
  const reports = [report("secure", "PASS"), report("vulnerable", "FAIL")];
  return {
    id: "comparison",
    scenario,
    targets: ["secure", "vulnerable"],
    reports,
    state: "COMPLETE",
    timelines: reports.map((r) => r.timeline),
    completed: 4,
    total: 4,
  };
}

describe("fault evidence export", () => {
  it.each(["terminal", "markdown", "junit"] as const)(
    "includes comparison, checks and provenance in %s",
    (format) => {
      const output = formatRun(run(), format).replace(/ +/g, " ");
      for (const value of [
        "| Target | secure | vulnerable |",
        "| Result | PASS | FAIL |",
        "| Credits | 0 | 1 |",
        "| Recovery | 0 ms | not measured |",
        "seed 42",
        "stale-scan on wallet",
        hash,
        observedTxid,
        "FIXTURE_SIMULATION",
        "Local checkout",
        "Simulated scan only",
        "PASS · step 2 · no-credit",
        "FAIL · step 2 · no-credit",
        "Expected 0 credits",
        "Observed 1 credits",
        "#1 +0 ms",
        started,
        "MOCK",
        "wallet",
        "FIXTURE",
        "testnet",
        "wallet scan",
        "UNKNOWN",
        "height=unknown",
        "confirmations=0",
        "scan height=17",
        "No live receipt",
        "verified=false",
        "credited=500 zat",
        "reason=Behind tip",
      ])
        expect(output).toContain(value);
    },
  );

  it("round trips the full run and leaves public identifiers intact", () => {
    const view = run();
    const original = structuredClone(view);
    const output = formatRun(view, "json");
    expect(JSON.parse(output)).toEqual(original);
    expect(output).toContain(hash);
    expect(output).toContain(observedTxid);
    expect(view).toEqual(original);
  });

  it("escapes markup, control codes and invalid XML text without losing JSON data", () => {
    const view = run();
    const payload = `<tag> & "quotes" 'test' | [link](url) \`code\`\n## injected\u001b[31m\u009b\u202e\u0000\ud800\uffff`;
    view.scenario = { ...scenario, title: payload };
    for (const r of view.reports) {
      for (const assertion of r.assertions) assertion.observed = payload;
    }
    const json = formatRun(view, "json");
    const md = formatRun(view, "markdown");
    const xml = formatRun(view, "junit");
    for (const output of [json, md, xml, formatRun(view, "terminal")]) {
      for (const bad of ["\n## injected", "\u001b", "\u009b", "\u202e", "\u0000", "\ud800", "\uffff"]) {
        expect(output).not.toContain(bad);
      }
    }
    expect(JSON.parse(json)).toEqual(view);
    expect(xml).toContain("&lt;tag&gt; &amp; &quot;quotes&quot; &apos;test&apos;");
    expect(md).toContain("&lt;tag&gt; &amp;");
    expect(md).toContain("\\| \\[link\\](url) \\`code\\`");
    expect(md).not.toContain("<tag>");
  });

  it("maps each target to one JUnit case and accounts for non-pass outcomes", () => {
    const view = run();
    const xml = formatRun(view, "junit");
    expect(xml).toContain('tests="2" failures="1" errors="0" skipped="0" time="0.5"');
    expect(xml.match(/<testcase /g)).toHaveLength(2);
    expect(xml).toContain('<failure message="FAIL · step 2 · no-credit');
    expect(xml).toContain('name="secure" time="0.25"');
    for (const status of ["SKIP", "CANCELLED"] as const) {
      const reports = [report("secure", "ERROR"), report("vulnerable", status)];
      const result = formatRun({ ...view, reports }, "junit");
      expect(result).toContain('tests="2" failures="0" errors="1" skipped="1"');
      expect(result).toContain("<error ");
      expect(result).toContain("<skipped ");
    }
  });

  it("retains partial timeline evidence if a cancelled target has no final report", () => {
    const view = run();
    view.state = "CANCELLED";
    view.reports = [];
    const result = formatRun(view, "markdown");
    expect(result).toContain("CANCELLED");
    expect(result).toContain("secure · No final report");
    expect(result).toContain(observedTxid);
  });
});
