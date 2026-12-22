# 08 · Independent consumption

English | [中文](08-developer-experience.zh.md)

## F9 · Data portability and presentation portability differ

[The interop test](../evidence/interop.mjs) copies [a Node reader](../evidence/client.mjs) into a temporary directory and starts a fresh process with an empty environment. The reader imports only node:fs and node:events. Using a temporary workspace credential it discovered records.v1, described each collection, checked its declared primary field, observed the initial snapshot and released each subscription. It made 13 requests for four collections containing 3, 3, 4 and 6 rows. No business names or SDK imports were needed.

This proves one authorized read path. The test uses a broad credential, shares a local host and does not implement reconnection, writes, layout rendering or touch input. The five renderers in studio.mjs:12–18 are locally installed. Unknown view descriptions do not supply code. A new rendering vocabulary still requires client work.

| Developer | What works now | Acceptance condition |
|---|---|---|
| Business author | examples/project-store.mjs has no UI dependency | Build and load a standalone package without relative Native imports |
| Adapter author | contributions.mjs projects DSH Todo without synthetic IDs | Reuse public types outside this repository |
| View author | examples/meter.mjs reuses an installed renderer | Negotiate an unsupported version on a second platform |
| Composition author | Nested references and sibling links | Same validation results for manual, Agent and external writes |
| Platform author | Independent record reader | Reconnect and render from published fixtures only |
| Agent author | Explicit catalog and approved flat task layouts | Independently implement an unfamiliar non-task contract |
| End user | Local pairing, editor, proposals | Recover missing capabilities without leaking drafts |

Publish a protocol fixture before a platform SDK. Include an empty catalog, one read-only resource, a missed sequence, an end event and a version mismatch. Test a document tree without task traits before adding another task widget.
