"""Smoke test with an ephemeral port. Run from the repository root."""
from python_store import Handler, HTTPServer
from subprocess import run
from threading import Thread
import os
import json

with HTTPServer(("127.0.0.1", 0), Handler) as server:
    task = Thread(target=server.serve_forever)
    task.start()
    config = [{"id": "python", "name": "Python Shop", "port": server.server_port}]
    try:
        run(["node", "--import", "tsx", "--input-type=module", "-e", """
import { Integrations } from './apps/api/src/integrations.ts';
import { startRun, parseScenario } from './packages/scenario-engine/src/index.ts';
const registry = new Integrations();
const { items: [item] } = await registry.change({action:'add', name:'Python Shop',profile:'python'});
console.log(item.status, item.scenarios.length, item.error ?? '');
const {integration} = registry.resolve(item.id);
for (const key of item.scenarios) {
  const run = await startRun(parseScenario(key), [item.id], undefined, integration).done;
  const result = run.reports[0];
  console.log(key, result.status, result.final?.credits, 'cleanup', result.cleaned);
  if(result.status !== 'PASS' || !result.cleaned) process.exitCode=1;
}
"""], env={**os.environ, "ZECFAULT_PROFILES": json.dumps(config)}, check=True, timeout=60)
    finally:
        server.shutdown()
        task.join()
