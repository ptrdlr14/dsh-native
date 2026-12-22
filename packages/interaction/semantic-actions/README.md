---
description: "Project selected Typert reads into per-peer forms and attach reversible presentation hints without duplicating business methods."
kind: "package-reference"
---

# @deepseek-ai/dsh-semantic-actions

English | [中文](README.zh.md)

## Summary

This Host plugin derives input forms and result descriptions from generated Typert contracts. An application chooses which global reads to offer. The service checks the active receiver and caller, while the Gateway validates the concrete request. An independent plugin can add labels and suggest how a selected result fills another operation.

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

Mount alongside typert, remoteAccess and typertGateway. Inject semanticActions in the consumer. Call ctx.semanticActions.list(peer, published) with a trusted set of generated method IDs and the actual caller. Subscribe to changes and also re-evaluate when your authorization policy changes. Use ctx.semanticActions.annotate(id, hints) from a separately owned plugin for optional labels.

For a connection-local catalog, import openSemanticSession from `@deepseek-ai/dsh-semantic-actions/runtime`. Pass an authenticated Peer, a set of published read IDs and a notification callback. Use request to discover entries, describe one by ref, observe or unobserve a resource, and invoke an approved operation. Call invalidate after local policy or data changes. Close the session to release its cursors. The Host retains ownership of the Peer.

The runtime helpers serviceContract, commandContract and toolContract describe selected data, a fixed command name and a registered tool. Only the Host may publish them. Delegate execution to the original scoped command or tool registry. For a direct Typert read with one lookup, supply a live target with an opaque subject, identity token, resource and current check. The Host binds the wire field. The client cannot supply or override it.

For guarded writes, check permit against the original request and call operation.commit once where the irreversible write starts. Finish asynchronous preparation first. A failure after entry returns outcome-unknown, so reconcile state before retrying. An optional attempt key is single-use for the session, including refused attempts after admission. At 1024 keys the session refuses further keyed calls. Keys do not survive reconnects. A provider that ignores the guard cannot be rolled back.

Use demandFor to select visible occurrences and exported values. Mark pure, invisible computations as derived. In propagate, supply the live context resolver and any domain validators. Primitive representations and source-qualified resource references are checked on ingress and egress. Strict mode rejects unknown types without validators. The compatibility default admits JSON values for otherwise unknown domain names.

A Cordis plugin injects semanticActions and calls publishSemantic. The Host admits the same declaration object in the extensions set of openSemanticSession. The visible predicate may further narrow access. Call the returned function to report changed snapshots. Unloading withdraws the contribution. Use diagnoseViews to explain unavailable renderers, traits and inputs.

```ts
import { publishSemantic, type SemanticExtension } from '@deepseek-ai/dsh-semantic-actions/runtime'

export const counter: SemanticExtension = {
  id: 'plugin.counter', version: 1, protocol: 1, title: 'Counter',
  contract: { implements: ['counter.v1'] },
  visible: peer => peer.principal.kind === 'owner',
  read: () => ({ count: 0 }),
}
export const inject = ['semanticActions']
export function apply(ctx: import('@deepseek-ai/cordis').Context) {
  publishSemantic(ctx, counter)
}
```

Pass `'snapshot'` to the function returned by `publishSemantic` to refresh only subscribed snapshots of this publication. Updates in one turn can coalesce. Call it without arguments when visibility, bindings or permissions change. Snapshot delivery can skip intermediate samples.

An authorized Typert read can supply a form.v1 view with scalar controls, parameter documentation and the result schema. Its executable target is bound to the current peer. Discovering the form makes no business call. See the [ordinary shipping service](../../../apps/native/examples/shipping/README.md).

For a published command with a target resource, a guarded write and a closed scalar input schema, the host derives basic form fields. Clients still check both grants. Complex schemas require a dedicated declaration. Providers must validate every input at execution.

Use `ControlLease` to limit exclusive writes to the owning binding until expiry or withdrawal. Use `SampleSeries` to batch sampling notifications and bound memory. A reader can detect overwritten data using the missed count. The series does not retain reliable events.

The runtime also exports the `SemanticBundleFactory`, `SemanticBundleAPI` and `SemanticBundle` types for the business factory, host utilities and client declarations of an [independent bundle](../../../apps/native/kits/README.md). The host limits grants by declaration identity.

The runtime exports `OperationSlot`. Keep one instance per resource and pass the initiating binding signal to `start`. Other callers can read progress. The provider checks `owns` before cancellation. Grant withdrawal ends the operation. State lives in memory only.

<a id="understand-the-implementation"></a>
## Understand the implementation

Typert owns identity and codecs. The service reports generated, authored or overlay as the presentation origin. The most recent active annotation overrides the author's title and individual field labels. A supplied selection replaces the entire suggestion. Omitted labels and suggestions fall back to the author. Removing a contribution exposes the previous annotation or the author's defaults. Traits come only from the descriptor. Never persist a live offer or treat discovery as authorization.

An offer can include a live collection. Publish and grant both the parameterless read and the companion stream. The Host checks the Service, generated identity, cancellation support and output type. A reader must stop on withdrawal and verify the current relation target again before invoking it.

The standalone `@deepseek-ai/dsh-semantic-actions/views` entry has no runtime imports. Pass an authorized discovery result to viewEntries and each matching description to expandViews. A live collection yields a list and a separately placeable selected-record panel. Their IDs differ, but the live subscription is shared. Use part to discard temporary refs. Use accepts and validateLinks to check sibling relationships in both editors and planners.

<a id="further-exploration"></a>
## Further Exploration

See [Semantic actions](../../../docs/subsystems/semantic-actions.md) for types and the Cordis surface.

<a id="model-experience"></a>
## Model Experience

None, as the package registers no model tool or system prompt.

#### KV Cache effect

No direct effect.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- Publish only reviewed reads with strict JSON schemas. Global reads, direct methods with a single bound lookup, and companion parameterless cancellable snapshot streams are supported. Arbitrary streams, Context receivers and multiple lookups are excluded. Review results and side effects before granting access.
- One session accepts 64 observations. Only pure, invalidation-driven synchronous projections may share the snapshot cache. Publish changes before the next read. The Host must enforce access to local contributions and keep the approval guard out of wire data.

<a id="dev-note"></a>
### Dev Note

Run the package tests for activation, revocation, strict argument handling and teardown.
