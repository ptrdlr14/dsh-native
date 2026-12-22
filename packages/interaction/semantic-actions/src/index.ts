/**
 * Project an application's published Typert reads into action contracts.
 * The Gateway owns codecs, receiver resolution and authorization at invocation.
 * @module @deepseek-ai/dsh-semantic-actions
 */
import { Context, Service, symbols } from '@deepseek-ai/cordis'
import { isTypertRemoteMethod, type InvocationDescriptor, type PeerScope, type RemoteAccessResource, type RemoteSelection, type RemoteSemantic } from '@deepseek-ai/dsh-typert-protocol'
import { Extensions, scalarFields } from './extensions.ts'
import { projectResource, type ResourceOffer } from './resource.ts'
export type { ResourceOffer, ResourceRelation } from './resource.ts'
import type {} from '@deepseek-ai/dsh-typert-registry'
import type {} from '@deepseek-ai/dsh-api-remote-access'
import type {} from '@deepseek-ai/dsh-api-gateway'

declare module '@deepseek-ai/cordis' {
  interface Context {
    semanticActions: SemanticActions
  }
}

/** Presentation hints. Only a deliberate user selection can fill another action's input. */
export interface ActionHints {
  readonly title: string
  readonly fields?: Readonly<Record<string, string>>
  readonly selection?: RemoteSelection
}

/** Host-selected subject for one generated lookup. The wire identity stays on the Host. */
export interface RemoteTarget {
  readonly subject: string
  readonly resource: Exclude<RemoteAccessResource, { kind: 'global' }>
  readonly identity: object
  current(): boolean
}

/** Per-peer projection of one live, named-input Typert declaration. */
export interface ActionOffer {
  readonly id: string
  readonly endpoint: string
  readonly title: string
  readonly description: string
  readonly input: Readonly<Record<string, unknown>>
  readonly output: Readonly<Record<string, unknown>>
  readonly hints?: ActionHints
  readonly traits: readonly string[]
  readonly resource?: ResourceOffer
  readonly origin: 'generated' | 'authored' | 'overlay'
  /** Test this exact registration, presentation and receiver against current access. */
  current(): boolean
  /** Invoke through the Gateway using the original Peer, rejecting late results. */
  invoke(args: Readonly<Record<string, unknown>>, signal: AbortSignal): Promise<unknown>
}

/** Data-only presentation for a single approved offer. Presentation carries no executable binding. */
export interface ActionPanel {
  readonly id: string
  readonly title: string
  readonly version: number
  readonly contract: {
    readonly implements: readonly string[]
    readonly view?: {
      readonly renderer: string
      readonly order: number
      readonly requires: readonly string[]
      readonly method: string
      readonly input: ActionOffer['input']
      readonly controls?: ReturnType<typeof scalarFields>
      readonly output: ActionOffer['output']
      readonly fields: Readonly<Record<string, string>>
    }
    readonly resource?: ResourceOffer['spec']
    readonly origin?: ActionOffer['origin']
    readonly method?: string
    readonly output?: ActionOffer['output']
    readonly fields?: Readonly<Record<string, string>>
  }
}

interface Decoration {
  readonly id: string
  readonly hints: ActionHints
}

function presentation(endpoint: string, authored?: RemoteSemantic, overlay?: ActionHints): ActionHints | undefined {
  if (!authored && !overlay) return undefined
  const selection = overlay?.selection ?? authored?.selection
  return {
    title: overlay?.title ?? authored?.title ?? endpoint,
    ...(authored?.fields || overlay?.fields ? { fields: { ...authored?.fields, ...overlay?.fields } } : {}),
    ...(selection ? { selection: { ...selection } } : {}),
  }
}

function identity(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return undefined
  const original: unknown = Reflect.get(value, symbols.original)
  return original ?? value
}

/** A live view over Typert. No endpoint table or independent operation handlers. */
export default class SemanticActions extends Service {
  static inject = ['typert', 'typertGateway', 'remoteAccess']

  /** Caller-owned definitions, projected only for sessions that explicitly admit them. */
  readonly extensions: Extensions = new Extensions(() => { this.changed() })

  private readonly decorations = new Set<Decoration>()
  private readonly listeners = new Set<() => void>()
  private readonly owner: Context
  private readonly lifetimes = new Map<string, { service: string; id: string }>()

  constructor(ctx: Context) {
    super(ctx, 'semanticActions')
    this.owner = ctx
    ctx.typert.local.subscribe(({ key }) => {
      this.lifetimes.delete(key)
      this.changed()
    })
    ctx.typert.lookups.subscribe(({ key }) => {
      for (const [endpoint] of this.lifetimes) {
        const entry = ctx.typert.local.get(endpoint)
        if (entry?.parameters.some(p => p.lookup === key)) this.lifetimes.delete(endpoint)
      }
      this.changed()
    })
    ctx.on('internal/service', (name) => {
      for (const [key, token] of this.lifetimes) if (token.service === name) this.lifetimes.delete(key)
      this.changed()
    })
    ctx.on('internal/status', () => { this.changed() })
  }

  /**
   * Add a reversible presentation to a generated method ID. Last registration
   * wins. Removing it reveals the preceding hints or the generated metadata.
   * @param id - package-qualified Typert method ID.
   * @param hints - data only. This cannot publish an endpoint or change its schema.
   * @returns caller-owned disposer.
   */
  annotate(id: string, hints: ActionHints): () => Promise<void> {
    const entry = { id, hints: structuredClone(hints) }
    return this.ctx.effect(() => {
      this.decorations.add(entry)
      this.revise(id)
      return () => {
        const visible = this.latest(id) === entry
        this.decorations.delete(entry)
        if (visible) this.revise(id)
      }
    })
  }

  /**
   * Observe catalog dependencies. Re-read with the current grant on every change.
   * @param listener - synchronous notification for the owning composition.
   * @returns caller-owned disposer.
   */
  subscribe(listener: () => void): () => Promise<void> {
    return this.ctx.effect(() => {
      this.listeners.add(listener)
      return () => { this.listeners.delete(listener) }
    })
  }

  /**
   * Derive declarative panels from one authorized read without executing it.
   * Keep the original offer for observation and invocation. An omitted form
   * title opts out of adding a separate read form.
   * @param offer - a current offer issued for the consuming Peer.
   * @param formTitle - localized label for an explicitly offered form.
   * @returns collection and form descriptions without executable references.
   */
  panels(offer: ActionOffer, formTitle?: string): ActionPanel[] {
    if (!offer.current()) return []
    const { id, title, resource, hints, input, output, origin } = offer
    const fields = hints?.fields ?? {}
    const controls = scalarFields(input, fields)
    const form = {
      id: 'form:' + id, title: formTitle ?? title, version: 1,
      contract: {
        implements: ['view.v1', 'form.v1'],
        origin, method: id,
        view: { renderer: 'form.v1', order: 50, requires: [] as string[], method: id, input, fields, controls, output },
      },
    }
    const forms = formTitle === undefined ? [] : [form]
    if (!resource?.current()) return forms
    return [...forms, {
      id: 'resource:' + id, title, version: 1,
      contract: {
        implements: ['typert-resource.v1', resource.spec.kind],
        origin, method: id, resource: resource.spec, output, fields,
      },
    }]
  }

  /**
   * Select direct JSON unary methods with lossless input and output projections.
   * @param peer - actual caller with a grant on the target resource.
   * @param published - exact generated method IDs chosen by trusted host policy.
   * @param target - optional live resource for a single Host-bound lookup.
   * @returns live offers with only client-supplied fields in their input schema.
   */
  list(peer: PeerScope, published: ReadonlySet<string>, target?: RemoteTarget): ActionOffer[] {
    const ctx = this.owner
    const offers: ActionOffer[] = []
    for (const descriptor of ctx.typert.local.list()) {
      if (!published.has(descriptor.id) || !isTypertRemoteMethod(descriptor) || descriptor.mode === 'stream'
        || (descriptor.scope !== undefined && !target)) continue
      const lookups = descriptor.parameters.filter(p => p.source === 'lookup')
      const field = lookups[0]
      const resourceId = target?.resource as { kind: string; id: string } | undefined
      if (target) {
        if (!target.subject || target.subject === 'application' || !target.current() || lookups.length !== 1 ||
          !field?.lookup || !resourceId?.id || (descriptor.scope && descriptor.scope.wire !== field.wire)) continue
        const provider = ctx.typert.lookups.get(field.lookup)
        const kind: unknown = provider?.resource
        if (!provider || kind !== resourceId.kind || provider.wire !== field.wire ||
          field.codec.mode !== 'strict' || provider.wireTypeSymbol !== field.codec.typeSymbol) continue
      } else if (field) continue
      const { id, namespace, method, service } = descriptor
      const endpoint = `${namespace}/${method}` as const
      const allowed = () => !peer.signal.aborted && published.has(id) && (!target || target.current()) && ctx.remoteAccess.decide({
        principal: peer.principal, action: endpoint, resources: target ? [target.resource] : [{ kind: 'global' }],
      }).kind === 'allow'
      if (!allowed()) continue
      const receiver = identity(ctx.get(service))
      if (receiver === undefined) continue
      const input = descriptor.input({ strict: true })
      const output = descriptor.result
      if (!input.jsonSchema || !output.jsonSchema) continue
      const decoration = this.latest(id)
      const registered = this.retain(descriptor)
      const current = () => ctx.fiber.uid !== null && registered() && allowed()
        && identity(ctx.get(service)) === receiver && this.latest(id) === decoration
      const hints = presentation(endpoint, descriptor.semantic, decoration?.hints)
      const schema: Record<string, unknown> = structuredClone(input.jsonSchema)
      if (field) {
        const fields = Object.entries(schema.properties as Record<string, unknown>)
        schema.properties = Object.fromEntries(fields.filter(([k]) => k !== field.wire))
        schema.required = (schema.required as string[]).filter(k => k !== field.wire)
      }
      const resource = target ? undefined : projectResource(ctx, peer, published, descriptor, current, item => this.retain(item))
      offers.push({
        ...(resource ? { resource } : {}),
        id, endpoint, title: hints?.title ?? endpoint,
        origin: decoration ? 'overlay' : descriptor.semantic ? 'authored' : 'generated',
        traits: [...descriptor.semantic?.implements ?? []],
        description: descriptor.description ?? '',
        input: schema, output: structuredClone(output.jsonSchema),
        ...(hints ? { hints } : {}),
        current,
        async invoke(args, signal) {
          signal.throwIfAborted()
          if (!current()) throw new Error('retired')
          if (field && Object.hasOwn(args, field.wire)) throw new Error('reserved lookup')
          const bound = field ? { ...args, [field.wire]: resourceId?.id } : args
          input.create().parse(bound)
          const value = await ctx.typertGateway.invoke({ peer, namespace, method, args: bound, signal })
          signal.throwIfAborted()
          if (!current()) throw new Error('retired')
          return output.create().parse(value)
        },
      })
    }
    return offers
  }

  private retain(descriptor: InvocationDescriptor): () => boolean {
    const { namespace, method, service, id } = descriptor
    const endpoint = namespace + '/' + method
    const lifetime = this.lifetimes.get(endpoint) ?? { service, id }
    this.lifetimes.set(endpoint, lifetime)
    return () => this.lifetimes.get(endpoint) === lifetime && this.owner.typert.local.get(endpoint) === descriptor
  }

  private latest(id: string): Decoration | undefined {
    return [...this.decorations].reverse().find(entry => entry.id === id)
  }

  private revise(id: string): void {
    for (const [key, token] of this.lifetimes) if (token.id === id) this.lifetimes.delete(key)
    this.changed()
  }

  private changed(): void {
    for (const listener of [...this.listeners]) {
      try { listener() } catch (error) { this.owner.logger.warn('action catalog listener failed', error) }
    }
  }
}
