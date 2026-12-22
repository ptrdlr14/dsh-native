# 03 · Contract boundaries

English | [中文](03-semantic-model.zh.md)

## F3 · Two validators disagree

The isolated fixture linked the task input of detail to statistics, which publishes no task. Manual task-layout.save returned success. resolveLinks reported linked=false. The same edge fails planProposal because the producer cannot publish that type. Both views were installed. This differs from retaining a reference to a temporarily absent plugin.

Trace from apps/native/semantic through workspace.mjs:139–201, layout-tree.mjs:3–48, composer.mjs:120–155 and selection.mjs:24–70. The graph checks existence, duplication, cycles and expansion. Only the Agent planner also compares accept and publish before writing. The current fixture checks save and resolution directly. test-composer exercises the planner with a separate mismatched pair.

Candidate rule: resolve every known edge against the same authorized contracts for manual and Agent saves. Reject a proven mismatch without advancing revision. Keep unavailable references already present in the base, visibly unresolved. The [first decision](../decisions/open-questions.md) permits structurally valid new unresolved references. Revalidate before activation.

## Vocabulary and identity

| Term | Identity and lifetime | Owner |
|---|---|---|
| Contribution | Actual registration and owner Fiber | Cordis plugin |
| Contract / trait | ID and version, e.g. tasks.v1 | Domain or standard library |
| Effective resource | Subject plus definition, filtered by grant and scope | Host |
| Live binding | Connection-specific ref for this activation | Observer |
| Composition | Layout ID, references, follow edges and order | Profile store |
| Occurrence | Ancestor path plus position ID, leaf by versioned key | Client |
| Selection / focus | Selected resource versus current input target | Client occurrence / platform |

## F4 · Domain assumptions

studio-model.mjs:29–40 requires tasks.v1. task-views.mjs always prepends that trait. selection.mjs distinguishes context and task. composer.mjs:64–107 admits only task views and skips nested definitions. A document tree, media timeline or ledger cannot enter this editor on records.v1 alone. records.mjs projects scalar fields, links and choices, not recursive data or arbitrary editors.

Keep the minimum common layer at definition, authorized binding, observation and action. Retain records and tasks as optional vocabularies. Require two independent domains to demonstrate a common selection or relation rule before promoting it. A generic Intent bus has no demonstrated consumer yet.
