/**
 * Host-side catalog, transient references and observations for an existing Peer.
 * The embedding Host supplies approved projections. It retains the transport,
 * authentication, domain scopes and command dispatch.
 * @module @deepseek-ai/dsh-semantic-actions/runtime
 */
import type { Context, Plugin } from '@deepseek-ai/cordis'
import type { SemanticExtension } from './extensions.ts'
export { ControlLease } from './lease.ts'
export { SampleSeries } from './series.ts'
export { OperationSlot, type OperationState, type OperationWorker } from './operations.ts'
export type { SemanticExtension } from './extensions.ts'
import { semanticLimits } from './protocol.ts'
export { negotiateSemantic, semanticLimits, type NegotiatedSession } from './protocol.ts'
export { serviceContract, commandContract, toolContract } from './local.ts'
import { randomUUID } from 'node:crypto'
import type { PeerScope } from '@deepseek-ai/dsh-typert-protocol'
import type SemanticActions from './index.ts'
import type { ActionOffer, ResourceOffer, RemoteTarget } from './index.ts'
import { expandViews, key, viewEntries, type ViewEntry, type ViewReference, type ViewSpec } from './views.ts'
import { ResourceFeed } from './observations.ts'

/** Publish one declaration from a plugin that injects semanticActions.
 * @param ctx - declaring plugin context.
 * @param definition - stable object shared with the Host admission policy.
 * @returns an invalidator. Pass 'snapshot' only for changes to this value. Omit it for visibility or catalog changes.
 */
export function publishSemantic(ctx: Context, definition: SemanticExtension): (scope?: 'snapshot') => void {
  return ctx.semanticActions.extensions.publish(ctx, definition)
}

/** Host utilities supplied to a semantic bundle factory without importing a second runtime. */
export interface SemanticBundleAPI {
  readonly publishSemantic: typeof publishSemantic
  readonly ControlLease: typeof import('./lease.ts').ControlLease
  readonly OperationSlot: typeof import('./operations.ts').OperationSlot
  readonly SampleSeries: typeof import('./series.ts').SampleSeries
}

/** A business plugin and the exact declarations it offers to each authorized audience. */
export interface SemanticBundle {
  readonly plugin: Plugin
  readonly extensions: readonly SemanticExtension[]
  readonly clients: Partial<Record<'studio' | 'nsh' | 'preview' | 'planner' | 'workflow', readonly SemanticExtension[]>>
}

/** A synchronous or asynchronous factory exported as createExtension from the bundle's business module. */
export type SemanticBundleFactory = (api: SemanticBundleAPI) => SemanticBundle | Promise<SemanticBundle>

/** A frame belongs to exactly one connection and observation cursor. */
export type SemanticFrame =
  | { type: 'update'; subscription: string; seq: number; value: unknown }
  | { type: 'end'; subscription: string; reason: string }

/** A detached response or a stable failure code. */
export type SemanticResult = { ok: true; data: unknown } | { ok: false; error: string }

/** Data advertised by one authorized catalog projection. */
export interface SemanticEntry extends ViewEntry {
  readonly sessionId?: string
  readonly access: string
}

/** One invocation's last authorization check. Stage work before entering commit. */
export interface SemanticOperation {
  /** Call exactly once at the irreversible step. Start the write synchronously inside the callback. */
  commit<T>(write: () => T): T
}

/** A synchronous local projection or explicit action. No functions cross the connection. */
export interface SemanticContribution extends ViewReference {
  readonly subject: string
  readonly sessionId?: string
  readonly title: string
  readonly access: string
  readonly relation: string
  readonly owner: string
  readonly fiber: number | null
  readonly contract: { readonly implements: readonly string[]; readonly view?: ViewSpec; readonly resource?: { readonly kind: string } }
  /** Exact provider token and optional effective handler token, compared by identity. */
  readonly identity: object
  readonly handler?: object
  /** Recheck scope, authorization and provider activation synchronously. */
  current(): boolean
  /** Pure JSON snapshot. Invalidate when its value changes. */
  read?(): unknown
  /** Notify only consumers of this activation. Release the callback when the binding ends. */
  onSnapshot?(refresh: () => void, lifetime: AbortSignal): void
  /** Require the provider to cross the guarded commit point before reporting success. */
  readonly guarded?: boolean
  /** Only explicitly approved operations can dispatch. */
  invoke?(
    input: unknown, signal: AbortSignal, resolve: (part: ViewReference) => ViewSpec | undefined,
    operation: SemanticOperation,
  ): Promise<SemanticResult>
}

/** Trusted Host policy. Do not take these callbacks or method IDs from a wire request. */
export interface SemanticOptions {
  readonly published: ReadonlySet<string>
  readonly extensions?: Pick<ReadonlySet<SemanticExtension>, 'has'>
  notify(frame: SemanticFrame): void
  /** Trusted scoped identities. Never accept a client-supplied lookup ID. */
  targets?(): Iterable<RemoteTarget>
  /** Host-defined read compositions over visible global offers. Each composition must recheck its dependencies. */
  composeReads?(offers: readonly ActionOffer[]): Iterable<ActionOffer>
  /** Additional local contributions already filtered for the Peer. */
  contributions?(): Iterable<SemanticContribution>
  /** Enforce a narrower resource policy before dispatch and at the guarded commit. */
  permit?(entry: SemanticEntry, input: unknown): boolean
  /** Optional further narrowing of authorized methods and panels. */
  visible?(kind: 'action' | 'form' | 'collection', method: string): boolean
  /** Return a localized title to expose a standalone form for this read. */
  formTitle?(method: string, title: string, description: string): string | undefined
  /** A planner may discover a collection but never open its stream. */
  observeStreams?(): boolean
  /** Return a role to opt in to the diagnostic projection. */
  inspectRole?(): string | undefined
  /** Release resources owned by the embedding Host. */
  onClose?(): void
}

interface Source extends SemanticContribution {
  readonly offer?: ActionOffer
  readonly resource?: ResourceOffer
  readonly form?: boolean
}
interface Binding {
  readonly source: Source
  readonly entry: SemanticEntry
  readonly streamAllowed: boolean
  readonly serial: number
  readonly lifetime: AbortController
}
/** Preconditions reserved for a trusted in-process approver. Never read these from request data. */
export interface SemanticGuard { readonly refs: readonly string[]; readonly signal: AbortSignal }

/** A borrowed Peer catalog. Only request and its response data belong on a transport. */
export interface SemanticSession {
  /** Discover, describe, observe, unobserve, inspect or invoke an authorized binding. */
  request(request: unknown, guard?: SemanticGuard): Promise<SemanticResult>
  /** Resolve the current presentation of a saved layout leaf. */
  viewSpec(part: ViewReference): ViewSpec | undefined
  /** Reconcile local projections or Host policy after a change. */
  invalidate(): void
  /** Release this session's cursors and subscriptions without disposing the Peer. */
  close(): void
}

interface Cursor { ref: string; seq: number; feed?: ResourceFeed }

const failure = (error: string): SemanticResult => ({ ok: false, error })
const ok = (data: unknown): SemanticResult => ({ ok: true, data })

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function* remoteSources(peer: PeerScope, actions: SemanticActions, options: SemanticOptions, target?: RemoteTarget): Iterable<Source> {
  const offers = actions.list(peer, options.published, target)
  const composed = !target && options.composeReads
    ? new Set(options.composeReads(offers.filter(offer => options.visible?.('action', offer.id) ?? true)))
    : new Set<ActionOffer>()
  for (const offer of [...offers, ...composed]) {
    const derived = composed.has(offer)
    const base = {
      subject: target?.subject ?? 'application', ...(target ? { handler: target.identity } : {}), owner: peer.ctx.fiber.name, fiber: peer.ctx.fiber.uid,
      identity: actions, offer, access: 'read', version: 1,
    }
    const allowed = (kind: 'action' | 'form' | 'collection') => options.visible?.(kind, offer.id) ?? true
    const title = options.formTitle?.(offer.id, offer.title, offer.description)
    for (const panel of target ? [] : actions.panels(offer, title)) {
      const view = panel.contract.view
      if (view && allowed('form')) {
        yield {
          ...base, ...panel, form: true, relation: 'presents', read: () => view,
          current: () => offer.current() && allowed('form') && options.formTitle?.(offer.id, offer.title, offer.description) === title,
        }
      } else if (!view && offer.resource && allowed('collection')) {
        const resource = offer.resource
        yield {
          ...base, ...panel, resource, relation: 'collection',
          current: () => resource.current() && allowed('collection'),
        }
      }
    }
    if (!allowed('action')) continue
    const contract = {
      implements: [...new Set(['action', derived ? 'composed-read.v1' : 'typert-action.v1', ...offer.traits])],
      origin: offer.origin, traits: offer.traits, method: offer.id, description: offer.description,
      input: offer.input, output: offer.output, hints: offer.hints,
    }
    yield {
      ...base, id: (derived ? 'read:' : 'typert:') + offer.id, title: offer.title, access: 'execute', relation: 'invokes', contract,
      current: () => offer.current() && allowed('action'),
      async invoke(input, signal) {
        if (!object(input)) return failure('invalid')
        try {
          return ok(await offer.invoke(input, signal))
        } catch (error) {
          if (object(error)) {
            if (error.name === 'ZodError' || error.code === 'gateway/arguments-invalid') return failure('invalid')
            if (error.code === 'remote-access/denied') return failure('unavailable')
          }
          return failure('failed')
        }
      },
    }
  }
}

class Session {
  private closed = false
  private dirty = true
  private queued = false
  private revision = 0
  private serial = 0
  private actions: SemanticActions | undefined
  private view: SemanticEntry[] = []
  private bindings = new Map<string, Binding>()
  private readonly byRef = new Map<string, Binding>()
  private readonly cursors = new Map<string, Cursor>()
  private readonly feeds = new Map<string, ResourceFeed>()
  private readonly snapshots = new Map<string, string>()
  private failed = new Set<string>()
  private readonly pendingSnapshots = new Set<Binding>()
  private readonly attempts = new Set<string>()
  private readonly disposers: Array<() => Promise<void> | boolean> = []

  constructor(private readonly peer: PeerScope, private readonly options: SemanticOptions) {
    peer.signal.throwIfAborted()
    const access = peer.ctx.get('remoteAccess')
    if (!access) throw new Error('Missing remoteAccess')
    this.disposers.push(access.onInvalidate(peer.principal, () => { this.invalidate() }))
    // Start with the current service synchronously. No per-session plugin
    // activation can race the first catalog baseline.
    let unsubscribe: (() => Promise<void>) | undefined
    const attach = () => {
      void unsubscribe?.()
      this.actions = peer.ctx.get('semanticActions')
      unsubscribe = this.actions?.subscribe(() => { this.invalidate() })
      this.invalidate()
    }
    this.disposers.push(peer.ctx.on('internal/service', (name) => {
      if (name === 'remoteAccess') this.close()
      else if (name === 'semanticActions') attach()
    }))
    this.disposers.push(async () => { await unsubscribe?.() })
    attach()
    peer.signal.addEventListener('abort', this.close, { once: true })
  }

  readonly close = (): void => {
    if (this.closed) return
    this.closed = true
    this.peer.signal.removeEventListener('abort', this.close)
    this.cursors.clear()
    this.attempts.clear()
    this.pendingSnapshots.clear()
    this.snapshots.clear()
    for (const b of this.bindings.values()) b.lifetime.abort()
    this.bindings.clear()
    this.byRef.clear()
    this.view = []
    for (const dispose of this.disposers.splice(0)) void dispose()
    this.options.onClose?.()
  }

  private send(frame: SemanticFrame): void {
    if (this.closed) return
    try { this.options.notify(frame) } catch { this.close() }
  }

  private valid(b: Binding): boolean {
    const source = b.source
    return !this.closed && !this.peer.signal.aborted && !b.lifetime.signal.aborted
      && (!source.offer || this.actions === source.identity) && source.current()
      && (!source.resource || b.streamAllowed === (this.options.observeStreams?.() !== false))
  }

  private lookup(ref: string): Binding | undefined {
    const b = this.byRef.get(ref)
    return b && this.valid(b) ? b : undefined
  }

  private retire(b: Binding): void {
    this.pendingSnapshots.delete(b)
    this.byRef.delete(b.entry.ref)
    this.snapshots.delete(b.entry.ref)
    b.lifetime.abort()
  }

  invalidate(): void {
    if (this.closed) return
    this.dirty = true
    // Withdraw immediately, including a revoke and regrant within one turn.
    try {
      for (const [id, b] of this.bindings) {
        if (!this.valid(b)) {
          this.bindings.delete(id)
          this.retire(b)
        }
      }
    } catch {
      this.close()
      return
    }
    this.schedule()
  }

  private schedule(): void {
    if (this.queued) return
    this.queued = true
    queueMicrotask(() => {
      this.queued = false
      if (!this.closed && (this.dirty || this.pendingSnapshots.size)) {
        try { this.sync() } catch { this.close() }
      }
    })
  }

  private *sources(): Iterable<Source> {
    yield* this.options.contributions?.() ?? []
    if (this.actions) {
      if (this.options.extensions) yield* this.actions.extensions.sources(this.peer, this.options.extensions)
      yield* remoteSources(this.peer, this.actions, this.options)
      for (const target of this.options.targets?.() ?? []) yield* remoteSources(this.peer, this.actions, this.options, target)
    }
  }

  private bind(source: Source): Binding {
    const { id, version, title, subject, access, sessionId, contract } = source
    const entry = {
      id, version, title, subject, access, ref: randomUUID(),
      ...(sessionId ? { sessionId } : {}),
      kind: source.invoke ? 'command' : 'resource',
      implements: [...contract.implements],
    }
    const streamAllowed = !!source.resource && this.options.observeStreams?.() !== false
    const binding = { source, entry, streamAllowed, serial: ++this.serial, lifetime: new AbortController() }
    if (source.read && source.onSnapshot) {
      const key = JSON.stringify([subject, id, version])
      source.onSnapshot(() => {
        if (this.closed || binding.lifetime.signal.aborted) return
        if (this.failed.has(key)) {
          this.invalidate()
          return
        }
        if (!this.snapshots.has(entry.ref)) return
        this.pendingSnapshots.add(binding)
        this.schedule()
      }, binding.lifetime.signal)
    }
    return binding
  }

  private snapshot(b: Binding): string | undefined {
    if (!b.source.read || !this.valid(b)) return
    try {
      const value = b.source.read()
      if (value === undefined || (object(value) && value.then)) return
      const serialized = JSON.stringify(value)
      if (this.valid(b)) return serialized
    } catch {
      // Isolate a temporary projection failure from other active bindings.
    }
    return undefined
  }

  private flushSnapshots(): void {
    const pending = [...this.pendingSnapshots]
    this.pendingSnapshots.clear()
    for (const binding of pending) {
      const { ref } = binding.entry
      if (!this.snapshots.has(ref)) continue
      const next = this.snapshot(binding)
      if (next === undefined) {
        this.invalidate()
        return
      }
      if (next === this.snapshots.get(ref)) continue
      this.snapshots.set(ref, next)
      for (const [subscription, cursor] of [...this.cursors]) {
        if (cursor.ref !== ref || !this.cursors.has(subscription) || !this.valid(binding)) continue
        this.send({ type: 'update', subscription, seq: ++cursor.seq, value: JSON.parse(next) as unknown })
      }
    }
  }

  private sync(): void {
    if (this.closed) return
    if (!this.dirty && this.pendingSnapshots.size) this.flushSnapshots()
    // A synchronous listener may close the session or change the catalog while receiving a snapshot.
    if (this.dirty) this.refreshCatalog()
  }

  private refreshCatalog(): void {
    if (this.closed) return
    this.pendingSnapshots.clear()
    this.dirty = false
    const next = new Map<string, Binding>()
    const failed = new Set<string>()
    const changed = new Set<string>()
    for (const source of this.sources()) {
      const id = JSON.stringify([source.subject, source.id, source.version])
      if (next.has(id)) throw new Error('Duplicate semantic contribution')
      const prior = this.bindings.get(id)
      const reuse = prior && prior.source.identity === source.identity && prior.source.handler === source.handler
        && prior.entry.access === source.access && prior.entry.sessionId === source.sessionId && this.valid(prior)
      let b = reuse ? prior : this.bind(source)
      if (!this.valid(b)) {
        this.retire(b)
        continue
      }
      const ref = b.entry.ref
      // Refresh once per binding. A failed snapshot retires the old reference.
      // Retry only on an explicit invalidation, never in a request loop.
      if (source.read && (this.snapshots.has(ref) || this.failed.has(id))) {
        const value = this.snapshot(b)
        if (value === undefined) {
          failed.add(id)
          this.snapshots.delete(ref)
          next.set(id, b)
          continue
        }
        if (this.failed.has(id)) {
          this.retire(b)
          b = this.bind(source)
        }
        else if (this.snapshots.has(ref) && value !== this.snapshots.get(ref)) {
          this.snapshots.set(ref, value)
          changed.add(ref)
        }
      }
      next.set(id, b)
    }
    this.failed = failed
    for (const [id, b] of this.bindings) if (next.get(id) !== b) this.retire(b)
    this.bindings = next
    for (const b of next.values()) this.byRef.set(b.entry.ref, b)
    const entries = [...next.values()].map(b => b.entry)
    if (entries.length !== this.view.length || entries.some((entry, i) => entry !== this.view[i])) {
      this.view = entries
      this.revision++
      if (this.snapshots.has('catalog')) {
        this.snapshots.set('catalog', JSON.stringify(this.catalog()))
        changed.add('catalog')
      }
    }
    for (const [subscription, cursor] of [...this.cursors]) {
      if (cursor.feed || !this.cursors.has(subscription)) continue
      const ref = cursor.ref
      if (ref !== 'catalog' && (!this.lookup(ref) || !this.snapshots.has(ref))) {
        this.cursors.delete(subscription)
        this.send({ type: 'end', subscription, reason: 'retired' })
      } else if (changed.has(ref)) {
        const snapshot = this.snapshots.get(ref)
        if (snapshot !== undefined) this.send({ type: 'update', subscription, seq: ++cursor.seq, value: JSON.parse(snapshot) as unknown })
      }
    }
  }

  private catalog() {
    return { revision: this.revision, entries: structuredClone(this.view) }
  }

  viewSpec(part: ViewReference): ViewSpec | undefined {
    this.sync()
    const id = part.id.startsWith('record:') ? 'resource:' + part.id.slice(7) : part.id
    const entry = viewEntries(this.view).find(e => e.id === id && e.version === part.version)
    const b = entry && this.lookup(entry.ref)
    if (!entry || !b) return
    return structuredClone(expandViews(entry, b.source.contract).find(v => key(v.entry) === key(part))?.spec)
  }

  private describe(b: Binding): SemanticResult {
    const { source } = b
    const contract: Record<string, unknown> = { ...source.contract }
    if (source.resource) {
      const relations = []
      for (const target of this.bindings.values()) {
        if (!target.source.invoke || !target.source.offer || !this.valid(target)) continue
        const edge = source.resource.relation(target.source.offer)
        if (edge) relations.push({ ...edge, ref: target.entry.ref, title: target.entry.title })
      }
      contract.relations = relations
    }
    if (source.form) {
      for (const target of this.bindings.values()) {
        if (target.source.invoke && target.source.offer?.id === source.offer?.id && this.valid(target)) {
          contract.target = target.entry.ref
          break
        }
      }
    }
    return ok(structuredClone({ ...b.entry, relation: source.relation, contract }))
  }

  private inspect(): SemanticResult {
    const role = this.options.inspectRole?.()
    if (!role) return failure('unavailable')
    const entries = []
    for (const b of this.bindings.values()) {
      if (!this.valid(b)) continue
      const { ref, sessionId: _sessionId, ...entry } = b.entry
      const { owner, fiber, relation } = b.source
      entries.push({
        ...entry, binding: b.serial, owner, fiber, relation, guarded: !!b.source.guarded, scope: entry.subject === 'application' ? 'application' : 'session',
        subscriptions: [...this.cursors.values()].filter(s => s.ref === ref).length,
      })
    }
    return ok(structuredClone({ revision: this.revision, role, entries }))
  }

  private observe(ref: string): SemanticResult | Promise<SemanticResult> {
    if (this.cursors.size >= semanticLimits.observations) return failure('limit')
    const b = this.lookup(ref)
    if (!b && ref !== 'catalog') return failure('unavailable')
    const subscription = randomUUID()
    if (b?.source.resource) {
      if (!b.streamAllowed) return failure('unavailable')
      const resource = b.source.resource
      let feed = this.feeds.get(ref)
      if (!feed) {
        feed = new ResourceFeed(
          b.lifetime.signal, signal => resource.observe(signal), () => this.valid(b),
          (frame) => { this.send(frame) }, (id) => { this.cursors.delete(id) }, () => { this.feeds.delete(ref) },
        )
        this.feeds.set(ref, feed)
      }
      this.cursors.set(subscription, { ref, seq: 0, feed })
      return feed.subscribe(subscription)
    }
    if (b && this.failed.has(JSON.stringify([b.entry.subject, b.entry.id, b.entry.version]))) return failure('unavailable')
    const value = this.snapshots.get(ref) ?? (b ? this.snapshot(b) : JSON.stringify(this.catalog()))
    if (value === undefined) {
      if (b?.source.read) this.failed.add(JSON.stringify([b.entry.subject, b.entry.id, b.entry.version]))
      return failure('unavailable')
    }
    this.snapshots.set(ref, value)
    this.cursors.set(subscription, { ref, seq: 0 })
    return ok({ subscription, seq: 0, value: JSON.parse(value) as unknown })
  }

  private release(id: string): SemanticResult {
    const cursor = this.cursors.get(id)
    if (!cursor) return failure('unavailable')
    this.cursors.delete(id)
    if (cursor.feed) cursor.feed.release(id)
    else if (![...this.cursors.values()].some(c => c.ref === cursor.ref)) this.snapshots.delete(cursor.ref)
    return ok(null)
  }

  private async invoke(b: Binding, input: unknown, guard?: SemanticGuard, attempt?: string): Promise<SemanticResult> {
    if (!b.source.invoke) return failure('invalid')
    const dependencies: Binding[] = []
    const signals = [b.lifetime.signal]
    if (guard) {
      signals.push(guard.signal)
      for (const ref of guard.refs) {
        const dependency = this.lookup(ref)
        if (!dependency) return failure('retired')
        dependencies.push(dependency)
        signals.push(dependency.lifetime.signal)
      }
    }
    const signal = guard ? AbortSignal.any(signals) : b.lifetime.signal
    const retired = () => signal.aborted || !this.valid(b) || dependencies.some(dep => !this.valid(dep))
    const allowed = () => {
      try { return !this.options.permit || Object.is(this.options.permit(b.entry, structuredClone(input)), true) }
      catch { return false }
    }
    const state = { entered: false, denied: false }
    let closed = false
    const operation: SemanticOperation = {
      commit: (write) => {
        if (state.entered || closed || state.denied) throw new Error('closed')
        if (!allowed() || retired()) {
          state.denied = true
          throw new Error('retired')
        }
        state.entered = true
        return write()
      },
    }
    try {
      input = structuredClone(input)
      if (retired()) return failure('retired')
      if (!allowed()) return failure('denied')
      if (attempt !== undefined) {
        if (!b.source.guarded) return failure('invalid')
        if (this.attempts.has(attempt)) return failure('duplicate')
        if (this.attempts.size >= 1024) return failure('limit')
        this.attempts.add(attempt)
      }
      const result = await b.source.invoke(structuredClone(input), signal, part => this.viewSpec(part), operation)
      if (retired() || state.denied || !allowed()) return failure(state.entered ? 'outcome-unknown' : 'retired')
      if (state.entered && !result.ok) return failure('outcome-unknown')
      if (b.source.guarded && result.ok && !state.entered) return failure('unconfirmed')
      return result
    } catch {
      return failure(state.entered ? 'outcome-unknown' : state.denied || retired() ? 'retired' : 'failed')
    } finally {
      closed = true
    }
  }

  async request(req: unknown, guard?: SemanticGuard): Promise<SemanticResult> {
    if (this.closed) return failure('closed')
    if (!object(req)) return failure('invalid')
    this.sync()
    const { op, ref, subscription } = req
    const fields = (...names: string[]) => Object.keys(req).every(k => k === 'op' || names.includes(k))
    if (op === 'discover' && fields()) return ok(this.catalog())
    if (op === 'inspect' && fields()) return this.inspect()
    if (op === 'unobserve' && fields('subscription') && typeof subscription === 'string') return this.release(subscription)
    if (typeof ref !== 'string' || !(op === 'invoke' ? fields('ref', 'input', 'attempt') : fields('ref'))) return failure('invalid')
    if (op === 'observe') return this.observe(ref)
    const b = this.lookup(ref)
    if (!b) return failure('unavailable')
    if (op === 'describe') return this.describe(b)
    if (op === 'invoke') {
      const attempt = req.attempt
      if (attempt !== undefined && (typeof attempt !== 'string' || !/^[\w-]{1,80}$/.test(attempt))) return failure('invalid')
      return this.invoke(b, req.input, guard, attempt)
    }
    return failure('invalid')
  }
}

/**
 * Open a semantic catalog for an existing authenticated Host Peer. A session
 * borrows the Peer. Disposing the Peer closes its sessions, never the reverse.
 * @param peer - original DSH peer with authorization and connection lifetime.
 * @param options - trusted publication, disclosure and projection rules.
 * @returns a connection-local catalog with independently sequenced observations.
 */
export function openSemanticSession(
  peer: PeerScope, options: SemanticOptions,
): SemanticSession {
  return new Session(peer, options)
}
