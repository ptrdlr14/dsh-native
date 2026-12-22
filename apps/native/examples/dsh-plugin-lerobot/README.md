# LeRobot.js simulation plugin

English | [中文](README.zh.md)

Run from the Fork root after installing the [Native Host](../../README.md) and [NSH](../../../nsh/README.md) prerequisites. Install the isolated npm dependencies once.

```sh
npm --prefix apps/native/examples/dsh-plugin-lerobot ci --ignore-scripts --workspaces=false
pnpm run robot:lab
```

The launcher opens an NSH window connected to a disposable local port. It keeps poses under `apps/native/.state/robot-lab/profiles/robot-sim/lerobot-simulation.json`. Change a joint or use a preset, record two or more poses, then play the sequence. Click a thumbnail to restore a pose or its close button to remove it. At most 24 poses persist. The current pose, playback position and connection references are transient. Closing the launcher releases the session. To run the separate Web Host with the plugin, use `pnpm run robot:sim` and connect an updated NSH app to that port. These two launch modes use distinct profiles.

To use Web and NSH with one simulator, open the Studio URL printed by the launcher and pair as instructed. Select the recommended robot lab and save the readings, controls, timeline and playback panels as a composition. Web layouts and NSH copies are independent. Run `pnpm run robot:lab --read-only` for read-only access to the simulator on both clients. Closing the lab window stops the temporary host owned by the launcher. Use the separate `robot:sim` command above to keep Web running after closing NSH.

## Two devices and separate clients

Use `pnpm run robot:lab --dual` to start two independent simulators in one host. Add `--plain` to omit both spatial renderers. Choose the panel renderer to insert a copy of the other device's panel group. The second simulator has its own action, revision, operation and pose file. A 30-second exclusive lease blocks other writers while preserving read access. Disconnect, release or expiry ends the lease. The sampling resource keeps 64 samples with monotonic elapsed times and coalesces updates over 200 ms. It can omit older measurements.

The Web launcher accepts repeated `--renderer` paths to trusted, self-contained browser modules. [The example](../../../web-extensions/lerobot.mjs) uses the pose trait and measurement panel kind. Choose it explicitly in the Web panel. The client remembers the selection per placement in local storage. A renderer runs with page privileges.

For a one-time Agent proposal, use the paired workspace with a tool-capable model and enter `/compose 工作流 先伸展再抓取`. This mode exposes only fixed preset templates the plugin offers to the workflow role. Review each target, argument and stage before approval. Steps in a stage may run in parallel on distinct targets. On failure or withdrawal the host stops subsequent stages. Completed writes persist. Inspect the current state before retrying. The host does not resume interrupted runs.

## Integration

The local operator can load trusted modules with repeated `--extension` arguments. Each module exports `createExtension`, which returns a plugin, declarations and sets of objects visible to each client. Grants use object identity. NSH and interactive Studio can read and write. Preview can read. The planner can discover only view declarations. Observe `plugin.lerobot.arm` and use the current revision with `plugin.lerobot.control`. Describe the action for its allowed fields. Sessions can observe the same simulator. Only the initiating connection may stop playback. Disconnecting it, withdrawing the grant or disposing the Fiber cancels playback. Starting playback returns an operation ID. Snapshots expose progress in `operation`, a sample counter in `sequence` and a write conflict check in `revision`. Reconnection never repeats a write.

The [LeRobot.js Node package](https://www.npmjs.com/package/@lerobot/node/v/0.3.0) supplies the SO-100 joint mapping, direct teleoperator and individual register reads. The in-memory bus accepts simulated position reads and goal position writes only. No physical device, serial port enumeration, camera, model or Python installation is required. Missing samples are invalid. The SDK bulk read can substitute a midpoint on failure. Joint limits and lengths are illustrative. Do not use these values to operate real hardware. The saved keyframes are not a LeRobot training dataset.

## Verification

Run `pnpm run test:robot:dual` for the nested editor and `pnpm run test:workflow` for the Agent approval path with a local model fixture. Run `pnpm run test:robot` for the in-memory bus and Semantic host tests. On macOS run `pnpm run test:robot:macos` for an isolated AppKit interaction test. Set NSH_EVIDENCE to a directory to capture the simulation at each checkpoint.
