# Cordis Desktop

English | [中文](README.zh.md)

This experimental macOS client uses Native Shell 0.10.1, TSX and AppKit. It has its own window and connection. The [Native Host](../native/README.md) owns the Cordis root, the Agent sessions, model configuration and plugin lifetimes. The app receives JSON through [Semantic v1](../native/semantic/README.md). It does not embed the Web UI or start an additional Host.

## Run

Use a Git checkout of the Fork with its prerequisites built. Make nsh 0.10.1 available on PATH or in the local mise installation. From the repository root, run `pnpm native` for the Host and `pnpm native:nsh` for the client in separate terminals. The app also runs from the local package built with `pnpm run build:nsh`. That command produces `apps/nsh/dist/Cordis Desktop.app` signed ad hoc on the current Mac. It is not notarized. Run `pnpm run test:nsh` for compilation and headless interaction tests and `pnpm run test:nsh:macos` for offscreen AppKit tests and a disposable Host with a local model fixture.

Open More → Settings → Connection to change the local port. The first launch prefers an existing Studio credential on 5198 and otherwise tries 5180. With a current Host, add a provider in Settings → Models using the URL it supplies. The Host reads MAGPIE_API_KEY. Do not put a credential in an input or URL. The local settings page stores display preferences and the port. Unsent drafts stay in process memory.

On first connection to a configurable host without models, choose Add model or defer setup. Dismissing the prompt saves a local preference. The sidebar supports session groups, grouping views, archiving and filters. Groups, archive flags and per-group new chat drafts live in the current window and reset on a host port change. A group grants no file access.

## Download and update

The [Cordis Desktop build](../../.github/workflows/nsh-macos.yml) targets Apple Silicon Macs running macOS 14 or later. Download the DMG from a [release](https://github.com/ptrdlr14/dsh-native/releases) or extract the `Cordis-Desktop-DMG` artifact of a successful [CI run](https://github.com/ptrdlr14/dsh-native/actions/workflows/nsh-macos.yml). Open the disk image and drag Cordis Desktop to Applications. The image contains just the NSH client, signed ad hoc without Apple notarization. macOS may block downloaded apps. Use only builds you trust. Start the DSH Native host separately.

From the repository root with an authenticated GitHub CLI, run `pnpm run update:nsh --ci --check` to download the latest successful development build from `ptrdlr14/dsh-native`, verify its SHA-256, signature, version and architecture, and remove the temporary files. The checksum comes from the same channel and cannot independently identify the publisher. Quit Cordis Desktop and run `pnpm run update:nsh --ci` to install in `~/Applications/Cordis Desktop.app`. Run `pnpm run update:nsh` for the latest public stable version. The updater keeps the previous app in a hidden sibling directory and prints its path. The app does not check for updates automatically.

### Signed interface updates

Install an OTA-enabled DMG once. In Settings → Software Update, choose Check for updates. This is a manual request to GitHub Releases for the signed manifest of `ptrdlr14/dsh-native`. A compatible newer build can update TSX and imported assets. Downloading stages it in the app's data directory under `updates/`. NSH verifies the signature before activation at the next start. Resolve unsent drafts and active operations before restarting. An interrupted first startup returns to the previous working code. The DSH host stays running. Install a new DMG for runtime, native permission or trust configuration changes. A CI artifact or draft alone provides no live update feed.

## Build and release

Run `pnpm run release:nsh` to produce the primary DMG, a versioned ZIP for the command-line updater and SHA-256 checksums under `apps/nsh/dist/release/`. Optionally supply a version and positive build number, for example `pnpm run release:nsh 0.1.1 2`. The script stages build inputs in a temporary directory, runs type checks, component and offscreen AppKit tests, then verifies the extracted app before delivery.

Pushing client or packaging changes to `native-dev` creates a workflow artifact retained for 14 days. To release, manually run Cordis Desktop for macOS from `native-dev` in GitHub Actions. The default `build` produces an artifact only. Choose `draft` to prepare a draft or `publish` to publish after upload. Both require an unused three-part version such as `0.1.1`, which maps to tag `nsh-v0.1.1`. Review and publish an existing draft from Releases instead of recreating it.

### Attach a signed package to a draft

Select `draft` to ship the DMG and OTA together. The maintainer checks out the exact draft commit, then runs `pnpm run ota:nsh VERSION BUILD --attach-draft` from a clean tree with the version and build from the draft ZIP. The command signs locally, verifies the package and attaches only the `.nshpkg`, `latest.json` and `latest.json.sig`. Without `--attach-draft`, it writes local files only. Review these assets before publishing the draft. A direct `publish` run ships the full client alone. GitHub serves the latest public stable release, so publishing without OTA assets interrupts the feed. Keep build numbers increasing across packages and installers.

The signer reads `root.pub`, `release.secret`, `release.cert`, `update.pub` and `update.secret` from `DSH_NSH_SIGNING_DIR` or `~/.local/share/dsh-native/nsh-signing`. Keep the root secret offline. The root certifies the release key for this application ID. Renew its certificate before expiry. The update key signs the manifest. Independent distributors must use their own keys and repository in `nsh.json`. Run `pnpm run test:nsh:ota` on an Apple Silicon Mac for a temporary signed loopback test, including rejection and recovery. See [NSH OTA](https://nsh.dev/docs/ota-updates).

## Robot simulation

Run `pnpm run robot:lab` to launch the [LeRobot.js simulation plugin](../native/examples/dsh-plugin-lerobot/README.md) and NSH workspace. Its sidebar item appears only when the Host publishes and grants simulation access. Type `/` and select the robot lab or paste `/robot`. If the simulator is unavailable the client shows the launch command. Start `/compose` layout planning in a paired semantic workspace.

In the lab, use the layout menu to copy the current layout, switch copies or delete one. Each copy remembers its panel visibility and renderer. The lab stores these preferences in `cordis-lab.json` in the app data directory, separately from the desktop settings and Web layouts. It never saves live references. Switch to the panel renderer to add, reorder, copy and remove panels or nested groups. Each inserted group is an independent copy. An instrument workspace allows six levels, twelve direct children per group and 96 placements overall.

## Renderer extensions

The [spatial renderer](../nsh-extensions/lerobot/RobotLab.tsx) runs separately from the desktop bundle. Only the lab launcher loads it by default. `pnpm run robot:lab --plain --dual` opens two simulated resources with the built-in panel renderer. The business contract can name a preferred renderer. A user selection takes precedence. Installing an additional compatible renderer adds a choice.

The [1.0 API](src/extension-api.ts) supplies UI components and a registration function. Import the API type only. The host passes a presentation context for the current resource. Extensions run with application privileges. Use trusted local code and signing roots only.

For local distribution, run `pnpm run build:nsh:extension apps/nsh-extensions/lerobot KEY CERT ROOT OUTPUT 1` from the repository root. Replace KEY with the NSH signing key path, CERT with its certificate, ROOT with the trusted public key path and OUTPUT with a new directory. The command creates a signed extension and an ad hoc signed macOS app containing it. It never uploads artifacts. The regular desktop build carries no extension roots. See the [NSH signing guide](https://nsh.dev/docs/extensions/).

Run `pnpm run test:nsh:extensions` with Cargo and NSH 0.10.1 to verify local signing, installation, upgrade, rollback on activation failure and rejection of old builds and mismatched hosts. The test runs the published module in NSH's headless engine. The AppKit tests exercise the same renderer from source.

## Access and limits

The dedicated credential under `~/.cache/cordis-ui-native/nsh/` is created by the new Host with mode 0600. It allows managed conversations, model settings, plugin metadata, goal operations and task and trace reads. It cannot change another surface's current session, install plugins, approve proposals or write layouts. Host configuration changes affect other clients. Treat local profiles and plugins as trusted.

Only for a pre-existing 5198 demo, `node apps/nsh/legacy.mjs` links its existing desktop credential into the dedicated directory without copying the secret. Old desktop access cannot configure providers, inspect the plugin directory or operate on goals. Remove the legacy link when retiring that demo. Never link workspace credentials.

The local slash palette offers client commands and @ inserts a session title. File access, a terminal, scheduled execution, arbitrary Agent presets and the complete Web plugin market are not implemented. See [design and motion](DESIGN.md). The SVGs in assets come from the Fork's Web reference assets, including a dark wordmark variant. Their [license](assets/LICENSE) and the upstream [brand guidelines](../../BRAND_GUIDELINES.md) apply. This is an independent client.
