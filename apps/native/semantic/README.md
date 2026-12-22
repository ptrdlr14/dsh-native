# DSH Semantic v1 · Local development protocol

English | [中文](README.zh.md)

A live Agent is an addressable session in the same Cordis root as the Native app. The Host uses `ctx.agents.list()`, sessionProjections, ScopedLayers and CommandRuntime. No separate SDK server is launched. Typert publication is selective. This protocol is currently served by the Native entry.

## Run

From the Fork root, follow [Native setup](../README.md). The default port is 5180, overridable with NATIVE_PORT. Give each instance its own DSH_NATIVE_HOME.

```sh
pnpm native
# 另一个终端
pnpm semantic list
pnpm semantic watch
pnpm semantic describe 1
pnpm semantic progress 1
pnpm run test:semantic
```

Create a session in the workspace. Opening an empty page does not create an Agent. Use /todo for tasks. Session numbers follow connection-local discovery order. Never store them as business IDs. The progress command logs command lifecycle events without model calls or task modifications.

- `GET /semantic/` serves the standalone browser observer, also built as dist/semantic/index.html. It needs a same-origin WebSocket Host.
- `/semantic/v1/progress` accepts same-origin browser connections with progress privileges. Send `{"op":"hello"}` first. Same-origin checks do not authenticate local processes.
- `/semantic/v1` accepts a local CLI without Origin and expects hello and token. The Host writes role credentials to `~/.cache/cordis-ui-native/semantic-<port>-progress` and `semantic-<port>-operator` with mode 0600. Never print credentials or put them in URLs or the browser. Normal shutdown removes only credentials issued by this instance. Development assumes one OS user.

The Swift app uses a separate local desktop credential. It can read the current model list and managed conversations, create a conversation, send, stop, fetch earlier messages, observe task sources and request the authorized task-layout.plan for a stored revision. The plan lists per-occurrence dependencies and context limits. This role has no pairing, installation, layout save, profile write or approval access.
- Both roles can enumerate live session references. Progress sees status and counts. Operator can also read Todo content and status and call dsh.command.progress. Neither can access conversation text, model credentials or arbitrary services. Legacy /cordis assumes a trusted local device.
- Each connection owns a DSH Peer. Trusted hosts use connect({role,sessions,commands},notify) and setGrant. Omitting sessions covers all active sessions. An empty list grants none. Only dsh.command.progress is enabled by default. Clients cannot grant themselves roles or permissions. Multi-user deployments need authentication and separate authorization.

## Workspace and pairing

`/semantic/workspace/` is an HTML client without React, DSH sources, the Native SDK or npm dependencies. A local HttpOnly session cookie accompanies `/semantic/v1/workspace`. Send hello. Approve only a page you opened with the command for its 120-second code. The local CLI uses a private mode-0600 workspace credential. Pairing lasts until browser session end or Host restart. Static assets require the corresponding session issuer and WebSocket service.

Workspace access includes potentially billable model calls, active conversation text, approved settings fields, layouts and binding inspection. Grant it only to a trusted local operator. Progress and operator cannot pair or run workspace commands. This is unsuitable for public or multi-tenant use or untrusted same-origin scripts.

| Semantic ID | Scope and behavior |
|---|---|
| conversation.list / create | Enumerate active workspace sessions or create an Agent with the selected model. Returns missing-model when unconfigured |
| conversation.detail / history / older | Agent state, turn and text history. Up to 20 user and assistant messages per page. Pass from as the next before |
| conversation.send / stop | Send to the bound Agent. One turn per Agent. Stop requires the current turn. Disconnect does not automatically replay or cancel accepted work |
| settings.models / provider / select | Redacted llm-pi-ai Schemastery projections. Writes require revision and the approved endpoint. Credentials stay on the Host. Selection applies to new sessions |
| composition.list / save / remove | Ordered resource references with revision checks. Omit id to clone. profiles/native/native-compositions.json uses atomic replacement by one writer |

Workspace commands expose JSON Schema via `describe` and validate with the same Zod definition. Slash commands use CommandRuntime. Both paths check bindings and permissions. The protocol does not expose arbitrary code execution.

```sh
pnpm run test:workspace
pnpm semantic inspect
```

CLI inspect shows **its own** bindings and subscriptions. The browser inspector only sees its own WebSocket. Numeric binding IDs cannot be invoked.

## Requests and replies

The [core frame JSON Schema](protocol-v1.schema.json) and [conformance vectors](protocol-v1.json) cover negotiation and observations. Hello accepts optional versions and features. Omitting both selects legacy v1. Ready returns the supported intersection and limits. No common version closes the connection. Features do not grant access. The Node watch helper returns a baseline and a disposer and ends a cursor on sequence gaps.

The local reader credential and browser /semantic/v1/reader expose tasks.v1 data only, potentially including task text. Reader pairing does not grant workspace access. A workspace composition request can explicitly bind a selected project. The Host observes its source and cancels the grant on withdrawal or composer.revoke. The model sees only the restriction. Existing child layouts and ports use temporary labels. The approval preview includes only referenced child definitions.

The ready frame contains protocol 1 and role. Each requestId is a strictly increasing positive integer. Replies are `{type:"result",requestId,ok:true,data}` or `{type:"result",requestId,ok:false,error}`. Unknown or retired refs return unavailable. Disconnect invalidates references and subscriptions. Never replay an unconfirmed operation automatically.

| Operation | Arguments | Result |
|---|---|---|
| discover | None | revision and entries with subject, ref, id, version, title, kind and access |
| describe | ref | Visible contract, relations, fields or input constraints |
| observe | ref or catalog | subscription, seq=0 and initial value |
| unobserve | subscription | Cancel one subscription on this connection |
| invoke | ref and contract input, optional attempt key for guarded writes | Domain result. /progress accepts an empty object and returns commandId and text |
| inspect | No arguments, workspace role | Current connection metadata, owners, scope and subscription counts |

Every subscription counts independently. `{type:"update",subscription,seq,value}` carries a replacement. Changes may coalesce. Catalog revision differs from subscription sequence. Unchanged state emits nothing. `{type:"end",subscription,reason:"retired"}` ends observation. On sequence gaps obtain a fresh authorized snapshot. Each connection permits 64 subscriptions, 32 requests in flight, 64 KiB input and 1 MiB buffered output. No cross-connection replay or persistent deduplication.

## Independent client

`semantic-client.mjs` requires only Node with built-in WebSocket. Copy it independently without Cordis, DSH or Native UI. Attach the event handler before subscribing.

```js
import { openSemantic } from './apps/native/semantic-client.mjs'

const client = await openSemantic({ port: 5180, onEvent: console.log })
try {
  const result = await client.request('discover')
  const tasks = result.data.entries.find(entry => entry.id === 'dsh.session.tasks')
  if (tasks) {
    const initial = await client.request('observe', { ref: tasks.ref })
    console.log(initial.data.value)
    await client.request('unobserve', { subscription: initial.data.subscription })
  }
} finally {
  client.close()
}
```

<a id="service-actions"></a>
## Service actions

Open Service actions in a paired workspace on a fresh Profile. Profiles created before this change keep their own configuration. Use a separate DSH_NATIVE_HOME for testing. Run the following commands in another terminal using the Host port.

```sh
pnpm semantic example load presets
pnpm semantic example load labels
pnpm semantic example unload labels
pnpm semantic example unload presets
pnpm run test:actions
```

The [semantic actions package](../../../packages/interaction/semantic-actions/README.md) derives strict input and output descriptions from active Typert methods. The Native Profile offers three reviewed reads to unrestricted workspace Peers. Never publish agentPresets/read for a Profile whose YAML may contain private configuration. The examples use two local synthetic persona declarations.

After loading presets, execute the list operation. The author suggests presets.id as the source for agentPreset. Choose a row and review the filled field before executing. Loading labels changes selected titles and labels while retaining the original mapping. The browser stores only user field mappings. Registration changes retire old refs. Run `pnpm semantic actions agent-preset.read.v1` to discover by trait independently of the displayed name. The CLI uses the full workspace credential and does not invoke the action.

## Live resources

Open `/semantic/workspace/#resources` after pairing. Keep the same port in both terminals. Load presets before reviewer. Unload reviewer before unloading presets. The examples use local fixture data only.

```sh
pnpm semantic example load presets
pnpm semantic example load reviewer
pnpm semantic example unload reviewer
pnpm run test:resources
```

Discover the resource by typert-resource.v1. Describe returns its row key, label and currently authorized relations. Observe returns the first full snapshot at sequence zero. Concurrent subscribers to one binding share one Gateway stream, with separate sequences. The last release, disconnection or revocation stops the stream. On interruption, re-subscribe for a fresh baseline. A selection reveals fields, and clicking a relation separately requests the document. Replacements clear fetched detail and retain only selections whose keys still exist. Opening the page never performs a detail read.

The [composition studio](STUDIO.md) can combine live collections, selected records, explicit read forms and task panels. The Host limits studioReads and studioRelations to designated local examples. The planner sees available views and their requirements. It cannot observe the projected collections or execute their actions. Preview can observe permitted collections but has no executable method refs. Run `pnpm run test:mixed` for subscription and permission tests.

## Plugin extensions

[The board](TASKS.md) discovers tasks.v1 through authorized implements entries. It supports read-only views and revision-checked status changes. The board channel excludes other workspace resources.


[The records.v1 contract](RECORDS.md) declares fields, references and commands that drive lists, details, forms, progress and layout cards.

This trusted plugin contributes status for every active session. Only return public progress-safe JSON from summary. Call ctx.semantic.invalidate() when custom state changes. The runtime tracks Agent lifetime, Todo updates and command changes. Reads are synchronous and free of side effects. Missing readers expose no corresponding value.

```js
export const name = 'example-meter'
export const inject = ['semantic']
export function apply(ctx) {
  ctx.semantic.define({
    id: 'example.meter', version: 1, title: '状态',
    relation: 'hasStatus',
    contract: { summary: { implements: ['status'], fields: { status: 'string' } } },
    summary: agent => ({ status: agent.status }),
  })
}
```

Use ctx.semantic.service with an injected service name and an explicit synchronous select function. Publish commands by definition with acceptsText enabled only for commands accepting a single text argument. A scoped tool needs an explicit tool definition and a trusted grant whose tools list contains its semantic ID. The default tools list is empty. The Host resolves the exact definition for the Agent and uses tools.execute so normal guards remain in effect.

For guarded actions, set guarded on the action and use the fifth argument of run to call operation.commit at the write. The optional grant callback permit can narrow access by entry and input. A repeated attempt key in this session returns duplicate. Reconcile outcome-unknown with the current resource before deciding on another write.

The caller Fiber owns contributions. ScopedLayers resolves scoped overrides, rejects duplicate IDs and versions in one scope and restores ancestors on withdrawal. A command must match the exact registered handler. Matching metadata does not preserve a binding. The Host rechecks identity, Agent and definition immediately before commands.execute. Revocation aborts the binding signal. Async providers must cooperate. Existing effects do not roll back automatically.

Native supplies local Agent projections, command dispatch and role-specific filters to the [shared Host runtime](../../../packages/interaction/semantic-actions/README.md). A synchronous read is shared within a binding until invalidation or the last release. After a transient read failure, notify the Host again when data recovers. Consumers of the old ref must follow the new catalog entry.

## Current limits

Trusted local plugins run in process. Messages are in memory by default and finalized by turn. The resource workspace supports ordered flat layouts. The task studio also supports independently editable nested copies. Missing definitions keep their positions. Typert exposure is selective. There is no third-party code sandbox. Catalog recomputation has not been tested at production scale.
