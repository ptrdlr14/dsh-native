/**
 * A read and a separately granted stream form one live collection. Both
 * endpoints must refer to the same Service and named result contract.
 * @module @deepseek-ai/dsh-semantic-actions/resource
 */
import type { Context } from '@deepseek-ai/cordis'
import { isTypertRemoteMethod, type InvocationDescriptor, type PeerScope, type RemoteResource } from '@deepseek-ai/dsh-typert-protocol'
import type { ActionOffer } from './index.ts'

/** A relation carries identities and field names only. A client still has to invoke the target. */
export interface ResourceRelation {
  readonly name: string
  readonly target: string
  readonly field: string
  readonly input: string
}

/** A per-peer live collection derived from a Typert read. */
export interface ResourceOffer {
  readonly spec: RemoteResource
  /** True while both method identities and grants are current. */
  current(): boolean
  /** Check a visible target's selection hint against this resource's key. */
  relation(target: ActionOffer): ResourceRelation | undefined
  /** First value is the baseline. Every later value replaces that snapshot. */
  observe(signal: AbortSignal): AsyncIterable<unknown>
}

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function stringField(schema: unknown, field: string): boolean {
  if (!object(schema) || !object(schema.properties) || !Object.hasOwn(schema.properties, field)) return false
  const property = schema.properties[field]
  return object(property) && property.type === 'string'
}

function checkRows(snapshot: unknown, spec: RemoteResource): void {
  const rows = !spec.collection ? snapshot : object(snapshot) ? snapshot[spec.collection] : undefined
  if (!Array.isArray(rows)) throw new TypeError('Missing resource collection')
  const seen = new Set<string>()
  for (const row of rows) {
    const id = object(row) && Object.hasOwn(row, spec.key) ? row[spec.key] : undefined
    if (typeof id !== 'string' || !id.trim() || seen.has(id)) throw new TypeError('Invalid resource identity')
    seen.add(id)
  }
}

/**
 * Resolve a stream lazily without starting a business call at discovery time.
 * @param ctx - service owner.
 * @param peer - observer identity shared by both methods.
 * @param published - host-approved generated IDs.
 * @param read - descriptor for the unary read.
 * @param active - current read receiver, grant and presentation check.
 * @param retain - obtain a registration generation guard for the stream.
 * @returns a live offer or undefined when the stream contract is not available.
 */
export function projectResource(
  ctx: Context, peer: PeerScope, published: ReadonlySet<string>, read: InvocationDescriptor,
  active: () => boolean, retain: (descriptor: InvocationDescriptor) => () => boolean,
): ResourceOffer | undefined {
  const spec = read.semantic?.resource
  if (!spec || read.parameters.length || read.result.mode !== 'strict') return
  const endpoint = `${read.namespace}/${spec.observe}` as const
  const stream = ctx.typert.local.get(endpoint)
  if (!stream || !isTypertRemoteMethod(stream) || stream.mode !== 'stream' || stream.uplink || !stream.cancellation
    || stream.parameters.length || stream.service !== read.service || stream.scope
    || stream.id !== read.id.slice(0, read.id.lastIndexOf('#') + 1) + endpoint
    || stream.result.typeSymbol !== read.result.typeSymbol) return
  const schema = read.result.jsonSchema
  const array = spec.collection ? (object(schema?.properties) ? schema.properties[spec.collection] : undefined) : schema
  if (!object(array) || array.type !== 'array' || !stringField(array.items, spec.key) || !stringField(array.items, spec.label)) return
  const allowed = () => published.has(stream.id) && ctx.remoteAccess.decide({
    principal: peer.principal, action: endpoint, resources: [{ kind: 'global' }],
  }).kind === 'allow'
  if (!allowed()) return
  const registered = retain(stream)
  const current = () => active() && registered() && allowed()
  const output = read.result
  return {
    spec,
    current,
    relation(target) {
      const link = target.hints?.selection
      if (!link?.relation || link.from !== read.id || link.collection !== spec.collection || link.value !== spec.key
        || !stringField(target.input, link.input) || !target.current() || !current()) return
      const required = target.input.required
      if (Array.isArray(required) && required.some(name => name !== link.input)) return
      return { name: link.relation, target: target.id, field: spec.key, input: link.input }
    },
    async *observe(signal) {
      signal.throwIfAborted()
      if (!current()) throw new Error('retired')
      const updates = await ctx.typertGateway.stream({ peer, namespace: read.namespace, method: spec.observe, args: {}, signal })
      for await (const value of updates) {
        signal.throwIfAborted()
        if (!current()) throw new Error('retired')
        const snapshot = output.create().parse(stream.result.create().parse(value))
        checkRows(snapshot, spec)
        yield snapshot
      }
    },
  }
}
