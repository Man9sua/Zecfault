# Scenario format v1

Start with [rpc-outage.scenario.json](examples/rpc-outage.scenario.json). This is the exact input from the [sample comparison](examples/rpc-outage.json). It contains public metadata only.

~~~sh
npm run --silent cli -- scenarios list --json
npm run --silent cli -- scenarios validate docs/examples/rpc-outage.scenario.json
npm run --silent cli -- scenarios run docs/examples/rpc-outage.scenario.json --target secure
~~~

The browser imports the same JSON in **Fault Lab → Scenario Builder**. Change the ID to keep an independent copy. **Save locally** uses browser storage. **Export scenario** writes the reusable input. A full report includes extra evidence fields. Extract its `scenario` member for import.

## Validation

The [Zod schema](../packages/scenario-engine/src/catalog.ts) rejects extra properties on the scenario, each step and the fault. Only closed action and target lists are executable.

| Field | Rule |
| --- | --- |
| id, version | Lowercase ASCII slug starting with a letter, up to 58 characters. Version 1 only. |
| title, description | 1–180 characters each. Use short public phrases with letters, digits, spaces and basic punctuation. Long tokens and some credential-like terms are rejected. |
| seed | Integer 0–2147483647. Drives the variable delay sequence. |
| minConfirmations | Integer 2–20. Presets default to 3. |
| timeoutMs | Per-checkout wall clock budget of 250–15000 ms. The default is 8000. A slow scenario can exhaust this even when it validates. |
| preconditions, invariants | Keep the ordered lists from the exported preset. The engine requires the isolated fixture, empty ledger and local HTTP boundaries and all ten checks. A file cannot disable controls. |
| cleanup | Always `reset`. Also attempted on cancellation, exceptions, timeout and capability skips. |
| steps | 3–36 ordered actions, at most 64 scheduled notifications counting copies and retries. Start with create and prepare, once each. Include at least one delivery or reconciliation. |

| Action | Behavior |
| --- | --- |
| create, prepare | Create a fresh 100000 zat invoice. Prepare a synthetic Sapling transaction using the demo TXID. No broadcast leaves the process. |
| activate | Supply a `fault` object from the [fault table](FAULT_ENGINE.md). One active fault at a time. |
| deliver, reconcile | Require `expect` for the resulting invoice. Optional `depth` from 0 to 100, defaulting to policy depth. Reconcile initiates a fresh read and records completion. A delivery can launch parallel callbacks. |
| clear | Remove the current fault after at least one affected delivery. Required for every activation. |
| wait | Interruptible pause of `ms` from 1 to 2000. |
| expire | Advance the checkout clock beyond its 15-minute lifetime. |
| restart | Recreate the checkout with a cloned in-memory journal. |
| partial, remainder | Select the next payment portion. Selection persists until changed. The two Sapling outputs carry 40000 and 60000 zat. |

Allowed expectations are `CREATED`, `PENDING`, `CONFIRMED`, `REVALIDATION_REQUIRED`, `UNKNOWN` and `EXPIRED`. State expectations supplement the independent financial and privacy assertions. Changing an expected label cannot authorize a double credit.

## Built-in scenarios

Use a slug or FAULT number. Each preset can run on one target or compare both.

| ID | Slug | What to inspect |
| --- | --- | --- |
| FAULT-001 | duplicate-payment-race | Five parallel copies, one financial posting and one fulfillment |
| FAULT-002 | rpc-outage | Wallet HTTP 503, unknown state, recovery read and retry |
| FAULT-003 | wallet-scan-delay | Block 100, wallet scan 99, pending until detection |
| FAULT-004 | reorg-recovery | Depth regression, removal, hold and simulated reinclusion |
| FAULT-005 | incorrect-association | Invoice, recipient, amount, memo and missing receipt plus positive control |
| FAULT-006 | failure-leakage | Malformed wallet response and synthetic markers in error handling |
| FAULT-007 | expired-payment | Invoice expires before delayed delivery |
| FAULT-008 | event-order | Newer confirmation followed by an older notification |
| FAULT-009 | checkout-restart | Recreate checkout while pending and then retry settlement |
| FAULT-010 | split-payment | Duplicate partial, then a different output for the remainder |
| FAULT-011 | depth-boundary | Two confirmations, then the default three. Adjust the explicit depth when changing policy. |
| FAULT-012 | wrong-network | Contradictory network labels in synthetic evidence |
| FAULT-013 | lost-ack | Suppressed acknowledgment after processing, then retry |
| FAULT-014 | transient-recovery | Disconnect, timeout, indexer 503 and reconciliation |

## Replay and results

The SHA-256 covers the UTF-8 JSON serialization of the validated configuration in schema field order. A seed override changes that hash. The hash excludes checkout identity, generated markers, ports, timing and job IDs. Identical versions and inputs reproduce the logical schedule. Concurrent completion order, timestamps, generated IDs and elapsed times can vary.

A job is RUNNING, COMPLETE, CANCELLED or ERROR. Each target receives its own PASS, FAIL, SKIP, ERROR or CANCELLED. A completed comparison can contain failures. Every assertion includes an expected outcome, observation, step and timeline event number. A capability gap yields SKIP. An unavailable-only exercise without an observed receipt cannot earn PASS. A detected violation still produces FAIL. A failed reset, malformed adapter projection or unobserved provider read yields ERROR. The final snapshot precedes cleanup.
