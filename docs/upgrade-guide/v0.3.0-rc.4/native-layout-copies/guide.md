---
kind: upgrade-guide
description: "Nested Native layouts become independent copies and no longer follow source edits."
---

# Native workspaces own nested layout copies

English | [中文](guide.zh.md)

## Change

The Native Studio used to link each nested layout to a shared definition. Each placement now owns a copy of that definition and its descendants. Changes to the original no longer propagate. Copies can still observe the same authorized business resources. The flat composition collection is unchanged.

Studio can also save a collection-to-form conversion on a placement. Older editors may omit the required `binding` or fail to open the file. Updates that drop a binding on the same form position are refused.

## Migration

1. Stop the Native host and back up the profile's `native-task-layouts.json` before upgrading.
2. Upgrade the host and clients together. The host expands legacy links in memory and persists the copies on the next successful layout change. Clients should list only layouts without an `owner` as workspaces and resolve children by their stored IDs.
3. Open a workspace, edit its source layout and confirm that the nested copy stays unchanged. Use the edit button on the nested copy to change that placement.
4. For a form populated from a list, confirm the formula and trigger in the current Studio. To return to manual entry, remove the conversion in Studio. This replaces the placement. Older clients should leave these layouts unchanged.
5. To downgrade, stop the host and restore the backup. Keep a separate copy of any newer work first.
