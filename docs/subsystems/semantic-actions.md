# Semantic actions

English | [中文](semantic-actions.zh.md)

An application selects reads by package-qualified method ID. A direct read may use a single resource identity bound by the Host. The [Host service](../../packages/interaction/semantic-actions/README.md) derives the current offer from Typert, the active receiver and the caller's access. A presentation plugin can enrich an offer before or after the business service loads.

## RemoteTarget

The Host supplies an opaque subject, a stable identity token, a resource and a synchronous current check for a single lookup. Use a fresh identity for each replacement. The target must still be live and allowed at dispatch. Clients receive the remaining named input fields. A submitted lookup field is rejected before Gateway invocation.

## ActionOffer

An offer holds one Peer, a strict input and output schema projection, and the current activation. Keep current and invoke on the Host. Send only the data projection plus an opaque connection-local reference. Retire the reference on withdrawal, replacement or a grant change. Gateway evaluates actual arguments at dispatch.

The origin field distinguishes automatic schema projection, author declarations and presentation overlays. Match the traits of a visible offer rather than its title. If no provider or several providers publish the requested trait, do not pick one silently.

## ResourceOffer

An available resource couples a read to a snapshot stream under the same Peer. The initial value comes from the stream. Every later snapshot replaces the collection. Each row needs a unique nonempty string key. An unavailable stream does not disable the original unary action.

A ResourceRelation names a selected key, a target method ID and its input. Only a visible target whose remaining arguments are optional can be reached this way. The client resolves the connection-local target ref and explicitly invokes the operation. A schema match is not authorization.

## ActionPanel

Use panels on a live offer to derive a collection descriptor. Provide a localized title to also include a form. Expand the collection with the views subpath to obtain a list and a selected-record view. Keep the offer on the Host. Clients receive only the permitted metadata and temporary references.

## Semantic sessions

The Host can open a semantic session on a Peer it has already authenticated. A session borrows the existing Cordis scope. It adds no new root or transport. Native and the headless example both use the runtime entry of the semantic-actions package.

```js
import { openSemanticSession } from '@deepseek-ai/dsh-semantic-actions/runtime'

const session = openSemanticSession(peer, { published, notify })
const baseline = await session.request({ op: 'observe', ref: 'catalog' })
```

The Host chooses published method IDs and delivers notifications to this caller only. A catalog change produces a replacement list. Use describe on the current ref to find visible relations and operation targets. The shared runtime listens to RemoteAccess invalidation and drops withdrawn references immediately. Even a regrant in the same turn requires discovery of a new ref.

A collection shares one Gateway stream only within its current session and binding. Each observer starts at sequence zero with a complete snapshot. Synchronous contributions share one read per active binding on invalidation. A failed projection ends its observers. A subsequent successful invalidation publishes a replacement ref. Clients should observe the catalog and release old cursors. Closing one session leaves sibling sessions on the same Peer intact.

## Profile layouts

- CompositionSpace selects the flat composition or recursive task-layout file.
- CompositionSnapshot contains a revision and detached definitions.
- CompositionResolver looks up a stable ID and version in the caller's live view catalog.
- CompositionResult reports the new revision and optional layout ID, or a refusal reason.

The [composition service](../../packages/interaction/semantic-compositions/README.md) stores stable view identities. The trusted Host supplies a resolver for the consuming Peer and cancels the operation on withdrawal. The store validates the structural graph independently of provider availability. Live, incompatible links fail at save time. Recheck links when a provider returns. A missing view cannot authorize a read.

Run `pnpm semantic:headless` after building the Host. Two separate Loader processes use a temporary profile. The first saves the views and the second restores the same ID. Each observes a preset registration and withdrawal and verifies that access revocation disables the old offer.

## ActionHints

A title and field labels change presentation. A selection hint names a source method, an array field, the row's label and value fields, and a destination input. A consumer must check current schemas and require a user choice. A hint cannot invoke a method. An empty collection name denotes an array at the result root.

<!-- BEGIN GENERATED cordis-surface (gen-cordis-catalog.ts) — do not edit between markers -->

<a id="cordis-surface"></a>

## Cordis API

Generated from source by `scripts/gen-cordis-catalog.ts` (verified fresh by `pnpm run verify-cordis-catalog` in doc-sync; regenerate with `pnpm run gen-cordis-catalog`) — the language sides differ only in locale-specific paired document paths. Signature blocks use a `ts cordis-catalog` fence and keep the original source JSDoc; dispatch modes are defined in the [primer](../cordis-primer.md#dispatch-modes), and the framework-inherited `ctx` API lives in [cordis-api/inherited.md](../cordis-api/inherited.md).

<a id="ctxsemanticactions--semanticactions"></a>

### `ctx.semanticActions` — `SemanticActions`

A live view over Typert. No endpoint table or independent operation handlers.

```ts cordis-catalog
/**
 * Add a reversible presentation to a generated method ID. Last registration
 * wins. Removing it reveals the preceding hints or the generated metadata.
 * @param id - package-qualified Typert method ID.
 * @param hints - data only. This cannot publish an endpoint or change its schema.
 * @returns caller-owned disposer.
 */
annotate(id: string, hints: ActionHints): () => Promise<void>

/**
 * Observe catalog dependencies. Re-read with the current grant on every change.
 * @param listener - synchronous notification for the owning composition.
 * @returns caller-owned disposer.
 */
subscribe(listener: () => void): () => Promise<void>

/**
 * Derive declarative panels from one authorized read without executing it.
 * Keep the original offer for observation and invocation. An omitted form
 * title opts out of adding a separate read form.
 * @param offer - a current offer issued for the consuming Peer.
 * @param formTitle - localized label for an explicitly offered form.
 * @returns collection and form descriptions without executable references.
 */
panels(offer: ActionOffer, formTitle?: string): ActionPanel[]

/**
 * Select direct JSON unary methods with lossless input and output projections.
 * @param peer - actual caller with a grant on the target resource.
 * @param published - exact generated method IDs chosen by trusted host policy.
 * @param target - optional live resource for a single Host-bound lookup.
 * @returns live offers with only client-supplied fields in their input schema.
 */
list(peer: PeerScope, published: ReadonlySet<string>, target?: RemoteTarget): ActionOffer[]
```

Source: [`packages/interaction/semantic-actions/src/index.ts`](../../packages/interaction/semantic-actions/src/index.ts)

<a id="ctxsemanticcompositions--semanticcompositions"></a>

### `ctx.semanticCompositions` — `SemanticCompositions`

One store for a trusted Host's flat and recursive definitions.

```ts cordis-catalog
/**
 * Read a detached snapshot. A missing provider never deletes its definitions.
 * @param space - profile collection.
 * @returns the current file revision and layouts.
 */
list(space: CompositionSpace): CompositionSnapshot

/**
 * Subscribe before reading the baseline. Read again on invalidation.
 * @param listener - receives the changed collection after publication.
 * @returns a disposer owned by the calling Fiber.
 */
subscribe(listener: (space: CompositionSpace) => void): () => Promise<void>

/**
 * Create or replace a definition under an optimistic file revision.
 * @param space - target collection.
 * @param input - strict declaration with revision and optional existing ID.
 * @param resolve - synchronous lookup in the caller's current catalog.
 * @param signal - caller authorization and operation lifetime.
 * @returns the new ID and revision or a refusal with no write.
 */
async save(space: CompositionSpace, input: unknown, resolve: CompositionResolver, signal: AbortSignal): Promise<CompositionResult>

/**
 * Delete an unreferenced definition.
 * @param space - target collection.
 * @param input - existing ID and current revision.
 * @param signal - caller authorization and operation lifetime.
 * @returns the new revision or a refusal.
 */
async remove(space: CompositionSpace, input: unknown, signal: AbortSignal): Promise<CompositionResult>
```

Source: [`packages/interaction/semantic-compositions/src/index.ts`](../../packages/interaction/semantic-compositions/src/index.ts)
<!-- END GENERATED cordis-surface -->
