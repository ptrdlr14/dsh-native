---
description: "Save versioned layout definitions in a profile and notify consumers after a checked replacement."
kind: "package-reference"
---

# @deepseek-ai/dsh-semantic-compositions

English | [中文](README.zh.md)

## Summary

This Host service owns the flat and recursive layout collections of one profile. A layout stores stable references, instance IDs, optional context keys and sibling links. Two callers can resolve the same definition against different authorized catalogs.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Mount this package in a Loader tree with profileContext. Inject semanticCompositions into the consumer. Subscribe before reading list. Call save with a revision, a live resolver and a signal tied to the caller’s grant. Include the layout ID for an edit. Call remove with the current revision and ID to delete a definition.

<a id="understand-the-implementation"></a>
## Understand the implementation

The composition collection holds flat workspace layouts. The task-layout collection also accepts nested compositions and resource panels. Both keep their existing filenames and independent revision numbers. Use the layout subpath for input schemas and graph validation.

Under the file lock the service rereads the current revision, checks every root, and rejects broken references, cycles and incompatible known links. Missing view providers can return later. A second live link check runs just before each rename attempt. Listeners see the committed revision.

A profile can hold 64 top-level layouts per collection. Each definition has up to 12 direct parts. A root expands to at most 96 occurrences across six levels. Repeated placements count separately.

Inserting an existing layout creates a recursive copy per placement. The service assigns each copy an `owner`. List only definitions without this field at the top level. Each copy keeps its local names so its links remain intact. Editing or deleting the original leaves copies unchanged. Removing a placement also removes the branch it owns. The service expands legacy files in memory and persists the new structure on the first successful edit. See the [upgrade guide](../../../docs/upgrade-guide/v0.3.0-rc.4/native-layout-copies/guide.md).

A recursive definition can expose named inputs and outputs. Each endpoint names a direct child node and a port. Use a distinct instance UUID per direct occurrence, including repeated leaves. Legacy leaves without a UUID use their ID followed by @ and their version. Use the same occurrence address in links and follow references. Contexts narrow inherited data by dimension, source, version and identity. Missing, unsupported or conflicting contexts block that branch. The default dimension is project. Links connect an output to an input. Required links add a condition at that position. The views entry of semantic-actions exports compileFlow and propagate. The compiler expands repeated instances, checks names, cycles and conflicting writers and propagates demand upstream. The evaluator passes available values downstream in dependency order. Only declarations persist.

<a id="further-exploration"></a>
## Further Exploration

See [Semantic actions](../../../docs/subsystems/semantic-actions.md) for authorized view discovery and the Cordis API.

<a id="model-experience"></a>
## Model Experience

None, as the package registers no model tool or system prompt.

#### KV Cache effect

No direct effect.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- The Host authenticates callers and controls access to the profile. Notifications cover this service instance. They do not watch external file edits. An abort after rename has started cannot undo a successful replacement.

<a id="dev-note"></a>
### Dev Note

After building the Host artifacts, run `pnpm semantic:headless` from the workspace root. The example creates a temporary profile and restores the saved layout in a second process. The package tests also cover competing writers, cancellation and subscriber teardown.
