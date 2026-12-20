#!/usr/bin/env node
import { readFileSync, writeFileSync, statSync } from "node:fs";
import { inspect } from "node:util";
import { Command, CommanderError } from "commander";
import { checkout } from "../../../apps/demo-checkout/src/index.js";
import {
  networkSchema,
  targetSchema,
  formatSchema,
  StudioError,
  publicError,
  type Inspection,
  type Target,
} from "../../shared/src/index.js";
import { liveAdapter } from "../../zcash-adapter/src/index.js";
import { verifyReceipt, walletFromEnv, expectedPayment } from "../../zcash-adapter/src/wallet.js";
import { inspector, demoIds } from "../../transaction-inspector/src/index.js";
import { generateSchema, generateUri, decodeUri } from "../../payment-uri/src/index.js";
import { runSuite, catalog } from "../../test-runner/src/index.js";
import { exportReport } from "../../test-runner/src/reports.js";
import { faultTypes } from "../../fault-engine/src/index.js";
import {
  catalog as scenarios,
  configHash,
  formatRun,
  parseScenario,
  scenarioSchema,
  startRun,
} from "../../scenario-engine/src/index.js";
import { checkStorage, loadRun, saveRun } from "./evidence.js";

const cli = new Command()
  .name("zecfault")
  .description("Local payment resilience scenarios and read-only Zcash Testnet tools")
  .version("0.1.0")
  .option("--json", "Emit machine-readable JSON")
  .exitOverride()
  .configureOutput({
    writeErr: () => undefined,
  });
const print = (value: unknown) =>
  console.log(
    cli.opts().json
      ? JSON.stringify(value)
      : typeof value === "string"
        ? value
        : inspect(value, { colors: !!process.stdout.isTTY, depth: null, breakLength: 90 }),
  );
function read(path: string) {
  try {
    const stat = statSync(path);
    if (!stat.isFile() || stat.size > 131072) throw new Error();
    return readFileSync(path, "utf8");
  } catch {
    throw new StudioError("INPUT", "Use a readable local file up to 128 KiB.");
  }
}
function readJson(path: string) {
  try {
    return JSON.parse(read(path)) as unknown;
  } catch {
    throw new StudioError("INPUT", "Provide a valid JSON input file up to 128 KiB.");
  }
}
function write(path: string, text: string) {
  try {
    writeFileSync(path, text, { flag: "wx", mode: 0o600 });
  } catch {
    throw new StudioError("OUTPUT", "Choose a writable, new file. Existing files are protected.");
  }
}
function brief({ rawHex: _hex, ...data }: Inspection) {
  return data;
}
type ReportOptions = { output?: string; format?: string };
function reportFormat(opts: ReportOptions) {
  const format = opts.format === undefined ? "terminal" : formatSchema.parse(opts.format);
  return cli.opts().json ? ("json" as const) : format;
}
function emit(text: string, opts: ReportOptions) {
  if (opts.output) write(opts.output, text);
  else console.log(text);
}
async function cancellable<T>(task: (signal: AbortSignal) => Promise<T>) {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.once("SIGINT", cancel);
  process.once("SIGTERM", cancel);
  try {
    return await task(controller.signal);
  } finally {
    process.off("SIGINT", cancel);
    process.off("SIGTERM", cancel);
  }
}
function readScenario(file: string) {
  if (/^(?:[\\/]{2}|[a-z][\w+.-]*:\/\/)/i.test(file))
    throw new StudioError("INPUT", "Choose a local scenario file.");
  return scenarioSchema.parse(readJson(file));
}
async function runScenario(input: string, targets: Target[], opts: ReportOptions & { seed?: string }) {
  const format = reportFormat(opts);
  let scenario = input.toLowerCase().endsWith(".json") ? readScenario(input) : parseScenario(input);
  if (opts.seed !== undefined) {
    if (!/^\d+$/.test(opts.seed)) throw new StudioError("SEED", "Use a nonnegative integer seed.");
    scenario = parseScenario({ ...scenario, seed: Number(opts.seed) });
  }
  checkStorage();
  const run = await cancellable((signal) => startRun(scenario, targets, signal).done);
  saveRun(run);
  emit(formatRun(run, format), opts);
  if (run.state === "ERROR" || run.reports.some((r) => r.status === "ERROR" || r.status === "FAIL"))
    process.exitCode = 1;
  else if (run.state === "CANCELLED" || run.reports.some((r) => r.status !== "PASS"))
    process.exitCode = 3;
}
function scenarioOptions(command: Command) {
  return command
    .option("--seed <integer>", "Override the deterministic seed")
    .option("--format <name>", "json, markdown or junit")
    .option("--output <file>", "Save the report to a new file");
}
cli
  .command("doctor")
  .description("Check the local runtime, built-in scenarios and CLI report directory offline")
  .action(() => {
    const [major = 0, minor = 0] = process.versions.node.split(".").map(Number);
    const runtime = major > 22 || (major === 22 && minor >= 12);
    const valid =
      scenarios.length > 0 && scenarios.every((entry) => scenarioSchema.safeParse(entry).success);
    checkStorage();
    const ok = runtime && valid;
    print({
      ok,
      node: process.versions.node,
      runtime,
      scenarios: scenarios.length,
      valid,
      faults: faultTypes.length,
      storage: ".studio/runs",
      testnet: "NOT_CHECKED",
    });
    if (!ok) process.exitCode = 1;
  });
const scenarioCommands = cli.command("scenarios").description("Payment resilience scenarios");
scenarioCommands
  .command("list")
  .description("List the built-in scenarios")
  .action(() =>
    print(cli.opts().json ? scenarios : scenarios.map((s) => `${s.id}  ${s.title}`).join("\n")),
  );
scenarioCommands
  .command("validate <file>")
  .description("Validate a local scenario JSON file")
  .action((file) => {
    const scenario = readScenario(file);
    print({ valid: true, id: scenario.id, version: scenario.version, hash: configHash(scenario) });
  });
scenarioOptions(
  scenarioCommands
    .command("run <scenario>")
    .description("Run a built-in scenario ID or local .json file")
    .option("--target <name>", "secure or vulnerable", "secure"),
).action((input, opts) => runScenario(input, [targetSchema.parse(opts.target)], opts));
cli
  .command("status")
  .description("Check the configured Testnet node")
  .action(async () => print(await liveAdapter().getNetworkStatus()));
cli
  .command("fixtures")
  .description("List inspector demo IDs")
  .action(() => print({ source: "FIXTURE", ids: demoIds }));
cli
  .command("inspect <txid>")
  .option("--fixture", "Only use explicit demo data")
  .option("--raw <path>", "Save raw hex to a new file")
  .action(async (id, opts) => {
    const tx = await inspector(liveAdapter()).inspect(id, opts.fixture ? "FIXTURE" : "LIVE");
    if (opts.raw) {
      if (!tx.rawHex) throw new StudioError("NO_RAW", "Raw data unavailable for this transaction.");
      write(opts.raw, tx.rawHex);
    }
    print(brief(tx));
  });
scenarioOptions(
  cli
    .command("compare [txid1] [txid2]")
    .description("Compare two transactions or run a scenario against both local checkouts")
    .option("--scenario <id-or-file>", "Built-in scenario ID or local .json file")
    .option("--fixture", "Only use explicit transaction demo data"),
).action(async (first, second, opts) => {
  if (opts.scenario !== undefined) {
    if (first !== undefined || second !== undefined || opts.fixture)
      throw new StudioError("ARGUMENTS", "Use --scenario without TXIDs or --fixture.");
    return runScenario(opts.scenario, ["vulnerable", "secure"], opts);
  }
  if (
    !first ||
    !second ||
    opts.seed !== undefined ||
    opts.output !== undefined ||
    opts.format !== undefined
  )
    throw new StudioError("ARGUMENTS", "Pass two TXIDs or select --scenario.");
  const { left, right, differences } = await inspector(liveAdapter()).compare(
    first,
    second,
    opts.fixture ? "FIXTURE" : "LIVE",
  );
  print({ differences, left: brief(left), right: brief(right) });
});

const uri = cli.command("uri").description("ZIP-321 tools. Use files for private inputs.");
uri
  .command("generate")
  .option("--address <recipient>")
  .option("--amount <decimal>")
  .option("--input <file>", "JSON with payments array and optional network")
  .option("--output <file>", "Required for memo, label or message fields. Saves the URI privately.")
  .action((opts) => {
    const request = generateSchema.parse(
      opts.input ? readJson(opts.input) : { payments: [{ address: opts.address, amount: opts.amount }] },
    );
    const data = generateUri(request.payments, request.network);
    if (opts.output) {
      write(opts.output, data.uri);
      print({ saved: true, count: data.payments.length, warnings: data.warnings });
    } else if (
      data.payments.some(
        (p) => p.memoBase64 !== undefined || p.label !== undefined || p.message !== undefined,
      )
    )
      throw new StudioError("PRIVATE", "Use --output to save a URI containing metadata.");
    else print(cli.opts().json ? data : data.uri);
  });
for (const action of ["validate", "decode"]) {
  uri
    .command(`${action} [uri]`)
    .option("--input <file>", "Read a URI from a file")
    .option("--network <name>", "testnet or mainnet (offline)", "testnet")
    .option("--output <file>", "Save full decoded details to a new file")
    .action((value, opts) => {
      const text = opts.input ? read(opts.input).trim() : value;
      if (!text) throw new StudioError("INPUT", "Pass a URI or --input.");
      const data = decodeUri(text, networkSchema.parse(opts.network));
      if (opts.output) write(opts.output, JSON.stringify(data, null, 2));
      print({
        valid: true,
        network: data.network,
        count: data.payments.length,
        warnings: data.warnings,
        payments:
          action === "decode"
            ? data.payments.map(({ index, kind, amount, zatoshis, memoBase64, assetUnits }) => ({
                index,
                kind,
                amount,
                zatoshis,
                assetUnits,
                hasMemo: memoBase64 !== undefined,
              }))
            : undefined,
      });
    });
}
cli
  .command("verify")
  .description("Check an authorized wallet output without printing private fields")
  .requiredOption("--input <file>", "Expected receipt JSON")
  .action(async (opts) => {
    const result = await verifyReceipt(expectedPayment.parse(readJson(opts.input)), walletFromEnv());
    print(result);
    process.exitCode = result.status === "PASS" ? 0 : result.status === "SKIP" ? 3 : 1;
  });
cli.command("catalog").action(() => print(catalog));
for (const command of ["test", "report"]) {
  const suite = cli
    .command(command)
    .description(
      command === "test"
        ? "Execute a fresh fixture suite"
        : "Export a saved scenario or run a fresh fixture suite",
    )
    .option("--target <name>", "secure (default) or vulnerable")
    .option("--id <id...>", "Run selected check IDs")
    .option("--format <name>", "json, markdown or junit", command === "report" ? "json" : undefined)
    .option("--output <file>", "Save report to a new file");
  if (command === "report")
    suite.option("--run-id <uuid>", "Export a saved CLI scenario without running it again");
  suite.action(async (opts) => {
    const format = reportFormat(opts);
    if (opts.runId !== undefined) {
      if (opts.target !== undefined || opts.id !== undefined)
        throw new StudioError("ARGUMENTS", "Use --run-id without --target or --id.");
      return emit(formatRun(loadRun(opts.runId), format), opts);
    }
    const target = targetSchema.parse(opts.target ?? "secure");
    const report = await cancellable((signal) =>
      runSuite(checkout(target), {
        application: target,
        ids: opts.id,
        signal,
      }),
    );
    emit(exportReport(report, format), opts);
    process.exitCode = report.counts.FAIL || report.counts.ERROR ? 1 : report.counts.SKIP ? 3 : 0;
  });
}
try {
  await cli.parseAsync();
} catch (e) {
  if (e instanceof CommanderError && !e.exitCode) process.exitCode = 0;
  else {
    const safe =
      e instanceof CommanderError
        ? new StudioError("ARGUMENTS", "Invalid arguments. See --help.")
        : publicError(e);
    console.error(
      cli.opts().json
        ? JSON.stringify({ source: "UNAVAILABLE", code: safe.code, message: safe.message })
        : `${safe.code} — ${safe.message}`,
    );
    process.exitCode = 2;
  }
}
