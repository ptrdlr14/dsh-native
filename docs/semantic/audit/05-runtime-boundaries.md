# 05 · Runtime boundaries

English | [中文](05-runtime-boundaries.zh.md)

## F5 · Profile and identity boundaries

A Native application owns one root and one registry. The official Web launcher is a separate control application. A process, a signed-in principal, a Peer, a socket, a session, a display surface and an occurrence have independent lifetimes. A socket reconnect replaces every ref. It must not reissue pending writes. A project filter never grants or revokes project access.

| Boundary | Authoritative owner | Derived consumer state |
|---|---|---|
| Plugin and service | Host Cordis Fiber | Visible contract and current activation ref |
| Session | DSH Agent plus session projection | Authorized timeline and progress |
| Layout | Profile writer with shared revision | Resolved occurrences and unresolved slots |
| Selection | Client instance | A follower gets a narrowed view of already delivered data |
| Approval | DSH policy and audited turn | Explicit full workspace decision for a specific proposal |
| Rendering | Platform toolkit | Local focus, scroll, input and accessibility |

## Boundaries that still leak responsibilities

apps/native/semantic/transport.mjs:109–194 handles pairing, framing, limits, example lifecycle and dispatch. registry.mjs:234–258 knows board, preview, composer and layout IDs. A new client policy currently changes the shared disclosure function. Extract policies into explicit host contributions while keeping denial and execution checks at the host.

pairing.mjs associates approved local browser sessions with the workspace. A preview socket sees fewer resources. Treat the surrounding browser as a trusted workspace, not a restricted multi-tenant viewer. studio.mjs:77–105 transfers a user-selected draft to a matching window. The draft is a one-time snapshot. No ongoing observation by the Agent follows.

The legacy /cordis transport serves the UI tree, while /semantic/v1 serves contracts. A fix verified on one path does not cover the other. Keep separate acceptance suites until the legacy application consumes the same semantic actions.
