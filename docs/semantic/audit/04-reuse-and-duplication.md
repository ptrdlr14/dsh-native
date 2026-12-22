# 04 · Reuse decisions

English | [中文](04-reuse-and-duplication.zh.md)

These are migration recommendations. Source paths below are relative to packages unless prefixed otherwise. The [upstream probe](../evidence/upstream.json) separates descriptor registration, receiver availability and authorization.

| Current responsibility | Decision and source | What must survive |
|---|---|---|
| Ownership and overlay | Reuse Cordis Fiber and core/scope/src/store.ts:153–208 | Exact owner, nearest scope, fallback and stale ref retirement |
| SemanticRegistry | Extend with a thin authorized projection over ScopedLayers | Contracts for a purpose, distinct subjects and generations |
| Discovery | Adapt typert/registry/src/service.ts:508–657 and typert/loader/src/index.ts:307 onward | Explicitly chosen traits and versioned actions, no bulk exposure |
| Wire transport | Pilot a Typert facade over api/gateway/src/index.ts:401,748–815 | Bind before invocation, check grant before resolving receivers, cancel and end streams |
| Pairing and access | Reuse Peer and api/remote-access/src/index.ts:199. Adapt local pairing separately | Principal, grant changes and endpoint-specific projection |
| Observation | Adapt session/session-projection/src/index.ts:540–566 and client/resources/src/client/resources.ts:75–203 | Distinct business watermark and transport sequence, last release stops the stream |
| Actions and review | Reuse interaction/commands/src/index.ts:285,361 and interaction/user-approval/src/index.ts:243–260 | Command and approval audit pairs. Approval does not guarantee persistence |
| Slots | Adapt client/ui-slots/src/client/index.ts:1059,1268,1406 only in clients using slots | Independent order, fact that a slot must be declared, local fallback |
| Layout graph | Keep saved references as a new resource. Merge manual and Agent graph validation | Repeated children, preserved holes, bounded expansion and conflict detection |
| Model setup | Adapt settings/settings and boot/config-editor, keep endpoint checks in the host | Redaction, revision conflicts and no browser secrets |
| Installation | Reuse boot/plugin-manager, boot/plugin-market and Loader | Separate discovery, installation, activation and client compatibility |
| Inspector | Adapt extensions/cordis-host-runner and cordis-client-runner | Keep a per-observer binding trace without executable refs |
| Agent planning | Retain a domain adapter over core/tools and core/agent-loop | Only discovered handles, visible preview and fresh checks at commit |
| Bridge | Remove sibling path imports after a clean build succeeds | One dependency graph and a reversible startup switch |

## Transport decision

Keep the current protocol as a compatibility oracle during the pilot. Compare one read and one cancellable observation from the same subject through both routes. Normalize opaque handles, never normalize away missing end events, revoked operations or extra fields. Retire the custom route only after feature parity and an independent client run. A Gateway descriptor alone cannot express why a command is offered, which view it belongs to or how to recover layout holes.
