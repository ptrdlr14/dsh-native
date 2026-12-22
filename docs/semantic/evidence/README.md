# Reproduction record

English | [中文](README.zh.md)

This local audit covers branch native-ui against the same upstream checkout at the revision in [upstream.json](upstream.json). Tavern uses the sibling checkout of paper/main.typ at the local source tree recorded in [baseline.json](baseline.json). The application sources include untracked files. Reproduction needs the full working directory, the sibling UI source with its dependencies and the built Typert artifacts. Use an isolated workspace. No user Profile or model is required.

## Commands from the Fork root

```sh
node docs/semantic/evidence/inventory.mjs
node --import tsx/esm docs/semantic/evidence/probe.mjs
node --import tsx/esm docs/semantic/evidence/interop.mjs
node --import tsx/esm docs/semantic/evidence/roots.mjs
bash ../cordis-survey/cordis-ui-native/audit/semantic/verify.sh "$PWD"
for suite in composer selection nested studio board records semantic workspace native
do
  pnpm run "test:$suite" || exit 1
done
pnpm native --build
pnpm run verify-application-entrypoints
```

The first command uses the TypeScript syntax tree for direct named imports, dynamic import expressions, calls to source in bridge consumers and HTML module scripts. [modules.json](modules.json) records line anchors and file digests. It does not resolve runtime string construction. The second command measures [observed.json](observed.json). The third spawns an independent client. The fourth temporarily observes Context.root assignment in a separate process and restores the prototype. Root Fiber disposal triggers a restart, so teardown uses effect markers instead of a null uid. The fifth keeps detailed results in a temporary directory. [upstream.json](upstream.json) retains aggregate data and individual package test counts, excluding credential files and business payloads.

## Negative control

```sh
CORDIS_NATIVE_ROOT="$(mktemp -d)/absent" node --import tsx/esm --input-type=module -e "await import('./apps/native/main.mjs')"
```

Expected result at this snapshot: ERR_MODULE_NOT_FOUND. The original probe received server/dsh/adapters.ts as the first missing path. Parallel import order is not part of the contract. The verifier for application entrypoints passed in the same tree.

## Limits

The upstream run covered 47 packages across three groups. All 28 skipped cases came from the upstream Cordis catalog contract suite. The nine Native suites and build passed. Node 26.10.0 is below the declared floor for Node 26. No live model turn, installation, user data change or external publication was performed for this audit.
