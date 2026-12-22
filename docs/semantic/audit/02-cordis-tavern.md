# 02 · Ownership and composition laws

English | [中文](02-cordis-tavern.zh.md)

The citations refer to the local Tavern paper, paper/main.typ, with revision recorded in [the evidence guide](../evidence/README.md). Tests below witness particular executions. They do not prove the calculus for arbitrary JavaScript.

| Property and paper lines | Engineering interpretation | Evidence and boundary |
|---|---|---|
| Effects and coeffects 115–136, 1406–1489 | Register through the caller’s Fiber. Separate service injection from traits a renderer consumes. | vendor/cordis/src/fiber.ts:446 and semantic/registry.mjs:77–134 own withdrawal. A requires list cannot replace Cordis injection or authority. |
| Temporal composition 1141–1191 | Remove only the owned contribution. | An old stream ends and its ref stays dead after reinstall. An already committed domain write must survive unload. |
| Spatial composition 1192–1218 | Resolve scoped overlays independently of layout containment. | scope/src/store.ts:153–208 merges ancestors first. test-semantic exercises replacement and fallback. Nested project selection narrows a snapshot in the client. |
| Observational equivalence 621–633 | Define observations per consumer. | A fresh ref should differ. An unchanged sibling should keep its selected date. Saved order and keyboard focus can be observable. |
| Progress 1219–1269 | Cancellation and teardown must settle. | test-composer pairs all seven command and approval cases. Provider waits are cooperative. No guarantee for an unresolved external wait. |
| Confluence 1270–1353 | Compare independent schedules under an explicit equivalence. | Two unload/reload orders yield equal ID sets but different catalog iteration order. No conclusion for competing writes. |
| Limits 1748–1779 | Distinguish cleanup, rollback and process isolation. | An aborted signal alone cannot reverse external effects. A trusted plugin executes in the host process. |

## Is this a second runtime?

The observed SemanticRegistry is a Cordis Service. Its NamedEntries and ScopedLayers index contracts. It creates no root or independent plugin scheduler. The client does have a separate occurrence reconciler and a renderer table. Keep those only for local presentation. Giving them installation, dependency resolution or authority would duplicate host ownership.

See [observations](../evidence/observed.json) for the two orders. Compare normalized membership for discovery, explicit order for presentation, and observable domain effects for writes.
