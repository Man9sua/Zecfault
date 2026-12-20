import { ticketAdapter } from "./example-adapter.js";
import { parseScenario, executeScenario } from "../packages/scenario-engine/src/index.js";

const run = await executeScenario(parseScenario("rpc-outage"), ticketAdapter);
console.log(JSON.stringify(run, null, 2));
process.exitCode = run.status === "PASS" ? 0 : 1;
