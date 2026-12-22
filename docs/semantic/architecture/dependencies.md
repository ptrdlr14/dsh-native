# Dependency closure

English | [中文](dependencies.zh.md)

[The import inventory](../evidence/modules.json) counts 9 direct calls through bridge.mjs to 7 distinct sibling paths. The Vite root is a separate directory dependency. Paths in the second column are relative to cordis-survey/cordis-ui-native.

| Fork caller | Sibling dependency | Required boundary test |
|---|---|---|
| main.mjs:16 | server/dsh/entry.ts | Headless plugin install without a UI kernel |
| main.mjs:30 | server/host.ts | Document HTTP ownership and shutdown before removing Vite |
| main.mjs:53 | web/ | Build locally with no sibling assets |
| profile.mjs:14 | server/dsh/adapters.ts | Re-evaluate versions when a provider returns |
| profile.mjs:15 | server/dsh/local-package.ts | Isolate the trusted installation demonstration |
| profile.mjs:16 | server/dsh/session.ts | Retain thread ownership, cancellation and history filtering |
| models.mjs, plugins.mjs, workbench.mjs | src/sdk.ts | Only the reference presenter requires the component SDK |
| test.mjs | src/plugin.ts | Retain an identity test against Fork Cordis |

entry.ts imports the Inspector, Native entry, backend, Todo dock, adapters, panels, sample library, settings, workspace and market. Copying seven files would leave a transitive closure and package metadata unresolved. Inventory computed imports and asset reads separately. Check installed package identity at runtime as well as TypeScript resolution.
