# DSH Native workspace

English | [中文](README.zh.md)

[Generated read panels](examples/shipping/README.md) · Run `pnpm run semantic:shipping` once and `pnpm run semantic:lab` to use ordinary Typert reads in Studio and NSH.

[Independent plugins](kits/README.md) · Create, inspect, install and manage trusted local packages with `pnpm run native:kit`.

[Service actions](semantic/README.md#service-actions) · Start a new Profile. Run `pnpm run test:actions` for Typert discovery and withdrawal.

[Agent composition](semantic/COMPOSER.md) · Use `/compose` in a new conversation to preview and approve a layout. Run `pnpm run test:composer`.

[Selection](semantic/STUDIO.md#同级组件的选择联动) · Visit `/semantic/studio/` and run `pnpm run test:selection`.

[Nested layouts](semantic/STUDIO.md#递归组合与项目上下文) · Insert independent copies of a layout with different bindings. Run `pnpm run test:nested`.

[Task studio](semantic/STUDIO.md) · Combine calendars, summaries and boards at `/semantic/studio/`. Run `pnpm run test:studio` for withdrawal and recovery.

[Cross-source boards](semantic/TASKS.md) · Visit `/semantic/board/`. On the same port, run `pnpm semantic example load projects` and `pnpm semantic example load checks`. Run `pnpm run test:board` to test isolation, withdrawal and bidirectional updates.

[Generic collections](semantic/RECORDS.md) · Pair the client and run `pnpm semantic example load` in the Fork. Set NATIVE_PORT for non-default ports.

**Semantic workspace** · Pair the local browser at `/semantic/workspace/`. It shares Agents with Native UI but owns window state and drafts. See [deployment](semantic/README.md). Run `pnpm run test:workspace` for a local model fixture, concurrent sessions, settings and restart.

[Standalone client](semantic/README.md) · Visit /semantic/ for read-only progress. Run `pnpm run test:semantic` for connection isolation and command replacement.

The `native-ui` branch is for local development. Official `pnpm start:web` and `dsh web` remain available. Use `pnpm native` to launch the experimental Host at http://localhost:5180/ and /inspector.html.

## Native semantic session

The main page uses [a Host-side consumer](semantic/surface.mjs) on the same semantic runtime as the independent workspace. The Host first mounts the domain services and their semantic contributions. The UI then opens one restricted Peer for the shared Native tree. The browser still receives MountBatch updates over /cordis. Semantic references stay inside the Host.

Open /inspector.html#semantic to check active subscriptions, distinct operation names and success counts. Model configuration, session creation, selection, history paging, turn cancellation, task data, goal operations and the installed plugin inventory use the semantic catalog. Changes from the independent workspace propagate through observations. Its window selection cannot switch the shared UI. Only the focused session contributes private timeline, trace and task subscriptions. Reopening an action after provider replacement requires a new binding.

Run `pnpm run test:workspace` for the socket and Native round trip. Run `pnpm run test:native` for model revocation and provider replacement. The market, layout of the Native shell, display preferences and browser behavior are still application-specific. Windows attached to /cordis share a single presentation and principal. Use the paired workspace for independent selection.

## Read-only forms in chat

Run `pnpm run semantic:chat-design` to request a new form, check the field mappings, confirm a trial and revise it in chat. Each eligible method requires both `--design-read` and a matching `--semantic-read`. Saving requires an explicit click. Pass `--keep` to retain the demo profile. See the [chat design example](research/natural/README.md).

From a built fork, run `pnpm run semantic:chat`. The demo uses a temporary profile and selfhost/qwen on the local Magpie gateway, with MAGPIE_API_KEY in the host environment. Use `pnpm run semantic:chat --fixture` for a fixed local reply without model credentials. Both modes install the [combined shipping example](research/natural/README.md) and invoke the four read-only plugins with sample items and local rates. Stopping the demo removes its temporary profile.

Open the printed home page, or run `pnpm run native:nsh` and choose the same port in More → Settings → Connection. Ask the Agent for an interactive shipping form with item, speed and insurance choices. It can also answer in text. If a form appears, choose A, expedited and no insurance. Press 查询 to see 3 kg, 2000 fen and one day. Changing the inputs and submitting again requires no further model call.

On a regular Native host, only methods explicitly listed under both `--semantic-read` and `--chat-read` are candidates for chat. Pass the complete `package#namespace/method` to each flag. Check that inputs and results are safe to retain in the session. The first version accepts up to six required enum, boolean or numeric inputs and up to eight top-level scalar results. The Agent receives form titles, input descriptions and temporary aliases. DSH accepts at most one action card per turn. Proposing a card runs no read. A click still requires valid permissions and provider bindings on the originating connection.

Only the originating client can interact with the current form. Native Web windows share a presentation connection. Switching conversations, starting another turn or disconnecting the last shared window leaves a read-only snapshot of the latest successful inputs and results. Unused cards retain only their title and unused state. Snapshots have no credentials or live subscriptions. Reopening persisted history never replays a request. Run `pnpm run test:semantic-chat` for authorization and recovery and `pnpm run test:semantic-chat:macos` for offscreen AppKit interaction.

Select 添加到工作台 on the current card to save an independent layout. Web saves to Studio in the current profile, with the usual pairing step on open. NSH saves a local copy. Only the stable form ID and placement carry over. Inputs, quotes, temporary references and permissions stay behind. The temporary Web demo profile lasts until shutdown. See the [composition trial](research/natural/README.md) for reviewing, loading and replacing plans.

In the Native Web composer, type `/` to open commands. Type `@` after whitespace or at the beginning to filter visible sidebar titles, then use the arrow keys and Enter to insert a title. Escape dismisses the list. This inserts plain text without attaching messages or files. Searching sessions keeps the chat draft separate from the search input.

## Web comparison

Use /parity.html to compare the home page, account, settings, models, plugins, automation and narrow screens. The slider and magnified differences use equal-sized captures of official Web 0.2.1-rc.5 and a blank Profile. Native renders its own tree with official icons and wordmark and the Cordis Native tab label.

Open More → Settings → Models → Add a custom provider. Reference screenshots use an unconfigured instance. Plugin switches are illustrative. Add opens the local directory, and automation creation opens chat. Login, file access, terminal, automatic execution, permission modes and model protocols are incomplete. Visual checks include the light and dark home and settings pages.

## Development

Use the pinned pnpm and Node ^24.22.3 or >=26.13.1. This repository contains the UI kernel, adapters, web assets and Swift sources. Build from a Git checkout because upstream scripts read Git metadata.

```sh
pnpm --version
pnpm install --frozen-lockfile
pnpm run build:artifacts
pnpm native
pnpm native --build
pnpm run typecheck:native
pnpm run test:native-profile
pnpm run test:flow
pnpm run test:recovery
pnpm run test:stability
pnpm run test:native
pnpm run test:native --live
```

In Settings → Models → Add a custom provider, enter magpie, the OpenAI Chat Completions base URL http://127.0.0.1:3425/v1 and selfhost/qwen for this deployment. ConfigEditor and SettingsForms write llm-pi-ai settings. The first send binds the route. Changes affect new conversations. Each custom route currently adds one model.

The Host reads MAGPIE_API_KEY. Only MAGPIE_TARGET with /v1 appended is accepted, defaulting to the loopback URL above. Keep secrets out of forms and configuration. Saving checks the local catalog. Only generation verifies connectivity. --live makes a real request in a temporary configuration.

## Local recovery and read-only clients

Set `DSH_NATIVE_PERSIST=1` to store DSH events under the profile sessions directory and session identities and routes in native-threads.json. Logs may contain private messages and tool results. Protect the entire directory. Restart with the same option to resume conversations. Recovery cancels pending queued input without resubmitting it. Disabling the option leaves existing logs intact.

Use `/semantic/workspace/?drafts=tab` to recover existing session drafts on reload in a paired tab. Swift with `--keep-drafts` stores private plaintext drafts per port and session under local Application Support. New conversations stay in memory until they have an identity.

Open `/semantic/mobile/` in the Host browser and approve read-only task pairing separately. Run `cargo run --locked --manifest-path apps/native/tui/Cargo.toml` for the independent terminal. Set NATIVE_PORT to select a port. Use Tab to change sources, arrows to select tasks and q to exit. Run `pnpm run test:reader` to verify access for both clients.

## Named profiles and macOS

Run `NATIVE_PORT=5198 pnpm native --profile studio`. The default name is native. DSH_NATIVE_HOME selects the home and DSH_NATIVE_PROFILE sets the default name. Repeat `--patch <path>` for ordered, trusted overlays. A file lock excludes a second Native writer until shutdown.

In another terminal, run these commands. Create the two example layouts once. Reload the projects example after a restart.

```sh
NATIVE_PORT=5198 pnpm semantic example load projects
NATIVE_PORT=5198 node apps/native/examples/linked-layout.mjs
pnpm run native:macos
pnpm run test:macos-demand
open "apps/native/.state/macos/Cordis Studio.app" --args --port 5198
```

Cordis Studio uses SwiftUI, AppKit and URLSession on macOS 14 or newer. The build script signs the app locally for the current architecture. The app uses the local desktop credential and keeps drafts in memory by default. It can create conversations, choose a model, page history, stop a turn and inspect task layouts. Task views are read-only. Editing and unsupported renderers stay in the web studio. The optional test arguments `--verify --ask` require the example and make a real model request.

## Boundaries

- The launcher uses loadProfile, readProfilePatches and boot to mount Native builtins. Startup diagnostics share the same logger and release their slot even on failure. Official Web remains separate.
- profile.mjs selects 19 entries from base and web-app and adds the market and semantic-actions. Fresh profiles allow todo_write, layout_catalog and layout_propose. The latter two require a composition turn. Full workspace, network, execution and permission services are not mounted.
- The Profile lives in apps/native/.state/profiles/native. Use an isolated DSH_NATIVE_HOME. Settings and example data persist, Agents and messages stay in memory by default and the first restored route is selected. Never share a Profile between writers or point it at user configuration.
- Each application shares one Context, Registry and Fiber tree. test.mjs checks root and UiKernel identity, forms, endpoint rejection, secret isolation, restart and optional live generation. Native is a local experiment without a published CLI command.
- Icons come from apps/web/public/favicon*.svg and apps/desktop/resources/icon-macos.png. The browser label remains Cordis Native. See BRAND_GUIDELINES.md. Interface SVG files in web/assets/dsh were extracted from the local Web 0.2.1-rc.5 build. See the MIT notice in src/plugins/dsh/LICENSE.
