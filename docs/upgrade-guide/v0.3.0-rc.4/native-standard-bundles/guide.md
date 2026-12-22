---
kind: upgrade-guide
description: "Native package selection moves from native-kits.json into DSH profile bundles."
---

# Move Native plugins into the DSH profile

English | [中文](guide.zh.md)

## Change

Earlier Native packages shipped an empty patch. Native selected them using the enabled flag in native-kits.json. New packages contain a real Cordis entry. The DSH profile's package.json now owns bundle selection. The older profile can still run its saved plugins, but package changes require migration.

## Migration

1. Stop the old host. Back up the profile directory, including native-kits.json and native-kits.
2. From the fork root, run `pnpm native:kit migrate OLD --profile NEW` with a new profile name. Use the same DSH_NATIVE_HOME for both profiles. This copies the current packages and their grants, not model settings, user layouts, application data or previous releases.
3. Check `pnpm native:kit list --profile NEW` and the `dsh.profile.bundles` list in the new package.json. Run `pnpm native --profile NEW --manage` for live management. Use the provided launch scripts for HMR.
4. To go back, stop the new host and select OLD. Repack older standalone archives from their sources before installing them into a new profile.
