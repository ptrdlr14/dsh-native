# 01 · Upstream launch and discovery

English | [中文](01-upstream-architecture.zh.md)

Scope covers the local source revision in [the upstream snapshot](../evidence/upstream.json). “Supported” refers to the [application launch contract](../../architecture.md#application-launch), not to whether the script exits successfully.

## F1 · Two launch paths

The CLI selects a profile, stacks bundles and profile patches, then mounts entries through Loader. In packages/boot/app-boot/src/index.ts:1353–1418, boot creates a business Context and a separate diagnostics Context, which it disposes. packages/client/web/src/boot.ts:84 creates a browser Context. None of these is a child Fiber of the Native host.

[An isolated startup experiment](../evidence/roots.json) counted two roots for an empty configuration. Only the second cleanup marker fired before return. Both fired on a deliberate preparation failure. createNative produced one root whose marker fired on stop. Counts begin after imports and cover this process’s resolved Cordis constructor, excluding a separate browser process.

The Fork script calls apps/native/main.mjs:15–30 and the sibling createHarnessApp. profile.mjs selects 16 entries from two bundles, adds the market and writes a patch only when initializing. It loads cordis: aliases and waits on Loader. installSemantic then directly mounts a list of plugins. Only the Vite path mounts task views and the transport. The [probe](../evidence/probe.mjs) observed 0 then 5 view definitions on the same root. A headless consumer of createNative alone has no default views.

The application entrypoint check passed. scripts/verify-application-entrypoints.ts:55–63,148–164 pins specific scripts and classifies demo names. Passing does not establish that the new native script uses the CLI. Before adoption, test a named profile with a root counter that includes temporary roots. Replacing the launcher with boot directly would violate the strict count.

## F2 · What the catalog proves

The scan covered 438 two-level package manifests. 55 export Typert hosts with 338 endpoints across 60 namespaces, including 289 unary and 49 streams. Only 223 expose strict schema projections on both sides. The selected remote facade covers 171. Generated descriptions, exported API, active receivers and authorized calls are four distinct counts.

The initial Native profile had RemoteAccess but neither Typert nor Gateway. Adding the default Typert loader found zero endpoints. The explicit Plugin Manager package produced 15. Matching service names for Goal, LLM, Plugin Manager and Market covered 29 descriptors, without publishing them. Session Controller registered 20 descriptors but its receiver was missing. Even after adding Gateway and Typert, agentDefaultModel, attachments, fileUploads, sessionQuery and workspaceRegistry were absent.

Use a real package identity for a read-only pilot. Verify descriptor arrival, owner access, denied guest, revoke, remove and reinstall. Do not block on the full Session Controller.
