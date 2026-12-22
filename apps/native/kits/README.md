# Independent Native plugins

English | [中文](README.zh.md)

## Run a project outside the checkout

Prepare the [Native host](../README.md) and run these commands from the fork root. Use a new directory. The generated counter has no dependency on the checkout. Review its files before trusting it.

```sh
pnpm run native:kit init /tmp/dsh-kit-count
pnpm run native:kit check /tmp/dsh-kit-count
pnpm run native:kit pack /tmp/dsh-kit-count
pnpm run native:kit inspect /tmp/dsh-kit-count/dsh-kit-count-1.0.0.tgz
pnpm run native:kit install /tmp/dsh-kit-count/dsh-kit-count-1.0.0.tgz --trust-local --profile workshop
pnpm run native:kit enable dsh-kit-count --grant studio.read,studio.write,nsh.read,nsh.write,web --profile workshop
NATIVE_PORT=5180 pnpm native --profile workshop --manage
```

Visit `http://localhost:5180/semantic/studio/` and pair as instructed. Look for the counter and select its optional large readout. Connect NSH to the same port. Both clients derive the increment form from the scalar schema. Incrementing in one updates the other.

Only a trusted operator should use `--manage`. It creates a separate local credential for package operations. Browser, desktop, workspace and Agent credentials cannot install packages. With a stopped profile, replace `--port 5180` with `--profile workshop` and optionally `--home DIR`. Profile commands boot the application and its enabled code. The inspect command reads the archive without starting it.

```sh
pnpm run native:kit list --port 5180
pnpm run native:kit grant dsh-kit-count --grant studio.read,nsh.read --port 5180
pnpm run native:kit disable dsh-kit-count --port 5180
pnpm run native:kit enable dsh-kit-count --port 5180
```

Change the project version to 1.1.0 and edit its host code before rebuilding. An upgrade preserves existing grants unless the operator supplies a replacement list. Rollback restores one previous release and retains only permissions present in both selections. Stop dependent packages first. Uninstall removes the managed artifacts. Back up business data separately.

```sh
pnpm run native:kit pack /tmp/dsh-kit-count
pnpm run native:kit upgrade /tmp/dsh-kit-count/dsh-kit-count-1.1.0.tgz --trust-local --port 5180
pnpm run native:kit rollback dsh-kit-count --port 5180
pnpm run native:kit remove dsh-kit-count --port 5180
```

## Package contract

The archive contains package.json, a generated cordis.patch.yml, the Loader entry entry.mjs and the declared modules. Use a name beginning with `dsh-kit-`, a semantic version, a description, ESM, a compatible `engines.dsh` range and `dsh.native.api` equal to 1. Declare only the entries needed. Publish self-contained modules. The local installer accepts no dependency scripts or package registry inputs. Both the compressed archive and its expanded tar must fit in 16 MiB.

| Declaration under dsh.native | Behavior |
| --- | --- |
| host | `host.mjs` exports createExtension. It receives publishSemantic, ControlLease, OperationSlot and SampleSeries. Return a Cordis plugin, the exact extension objects and client lists. See [the generator](scaffold.mjs). |
| web | `web.mjs` exports a default renderer with id, title, trait, kind and render. Web users select a compatible candidate per placement. |
| nsh | `renderer.nshpkg` carries a signed [NSH extension](../../nsh/README.md). |
| workspace | A title and up to twelve distinct version-one instrument panels, each with a source ID and view ID. Clients can copy this recommendation independently. |
| requires | Map other kit names to semver ranges. Activate compatible providers before dependents. |
| permissions | Maximum grant names. The local operator selects a subset. Use `--grant none` to revoke all. |

Grant studio.read, studio.write, nsh.read and nsh.write separately. Each write requires the corresponding read grant. Preview reads and planner metadata require preview and planner respectively. Workflow templates require workflow and one-time user approval. Web renderer delivery requires web. Desktop inclusion requires nsh.renderer and a separate trusted public root. Granting client code access carries the privileges of that client. Host plugins have process privileges. Use only reviewed code. Prefer `--sha256 DIGEST` from a trusted channel for supplied packages. A locally computed checksum alone cannot tell you who supplied the package.

## Package a simulator and desktop

After preparing [LeRobot.js](../examples/dsh-plugin-lerobot/README.md), run `pnpm run robot:pack NEW_DIRECTORY` to create the simulation, Web renderer and monitor layout archives. Optionally append a signed renderer package path to also package the NSH renderer. No serial transport ships in the simulation. After installing and enabling selected archives, run `pnpm run native:kit build-nsh --profile workshop --root ROOT.pub --out NEW_DIRECTORY` with Cargo and NSH 0.10.1. The build verifies signatures and host compatibility. Restart the new client to use it. Build selection does not modify an already installed app or erase the updater's existing local packages.

## Lifecycle and limits

The DSH profile's `package.json` stores the selection in `dsh.profile.bundles`. The standard Loader inserts the generated row. Cordis controls activation and cleanup, including dependencies on other bundles. The Native host supplies the nativeKits bridge. An unmodified upstream host without this service cannot activate these rows. Installation through the local command selects no rows until enable. A directly installed DSH bundle starts with no client grants. Use grant to authorize it. Host code runs with the privileges of the host even with no client grants.

Use `pnpm native:kit bundles --port 5180` for the official manager's inventory and `pnpm native:kit search counter --port 5180` for the first configured plugin market index. Search can contact that source. These commands use a dedicated Semantic session. Ordinary clients cannot discover its management actions. The compatibility command list reports Native grants and active contributions. Live management uses DSH HMR and requires the Node flag `--expose-internals` provided by the launch scripts.

Version 2 of native-kits.json stores archive digests, grants and one previous release. Native still coordinates replacement and recovery for offline tarballs. On interruption run `pnpm native:kit list --profile workshop` while the host is stopped. A failed activation attempts to restore the previous release. Recovery cannot undo arbitrary plugin side effects, business migrations or loss of in-memory state. See the [upgrade guide](../../../docs/upgrade-guide/v0.3.0-rc.4/native-standard-bundles/guide.md) for older profiles.

Run `pnpm run test:kits` for lifecycle and isolation checks. The installer supports local trusted packages. Public distribution, automatic dependency resolution, sandboxing and remote desktop updates are outside this implementation.
