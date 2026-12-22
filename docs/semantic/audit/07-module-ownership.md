# 07 · Ownership and releaseability

English | [中文](07-module-ownership.zh.md)

## F8 · The worktree is not self-contained

The [inventory](../evidence/modules.json) covers 54 non-ignored files and 10,306 lines in apps/native including tests, documents and HTML. It records direct imports and literal bridge calls, not transitive reachability. Nine calls use seven distinct sibling paths, including a test-only plugin import. Vite also serves the sibling web directory.

With CORDIS_NATIVE_ROOT pointing to an absent temporary directory, importing main.mjs failed with ERR_MODULE_NOT_FOUND for server/dsh/adapters.ts before any application started. A working local build therefore says little about deployment. The root package script changes are tracked modifications, while the 54 files were untracked at capture. A tracked-only diff omits the implementation.

## Responsibility split

Place the Profile, host plugins and domain projections in the Fork before deciding package granularity. Keep domain stores, renderer implementations and protocol data separate. Prioritize the import closure in [dependencies](../architecture/dependencies.md) and the [file map](../migration/module-map.md). A second application cannot rely on importing a Vite entrypoint just to register views.

On a clean checkout, test startup with no sibling path or absolute import, one Cordis module identity, working settings, a model-free session, view discovery and orderly shutdown. Preserve the existing experimental launcher only as a comparison path until then.
