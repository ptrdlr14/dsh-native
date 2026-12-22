/**
 * Profile-owned declarative compositions. Callers own authentication and supply
 * a live per-caller view resolver. The store never retains a Peer or a view.
 * @module @deepseek-ai/dsh-semantic-compositions
 */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Context, Service } from '@deepseek-ai/cordis'
import { withFileLock, writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import { compileFlow, slot, type ViewReference, type ViewSpec } from '@deepseek-ai/dsh-semantic-actions/views'
import type {} from '@deepseek-ai/dsh-app-boot'
import { materialize } from './copies.ts'
import { documents, layoutError, removeInput, saveInputs, type CompositionDefinition } from './layout.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    semanticCompositions: SemanticCompositions
  }
}

// Preserve the two independent revision histories of existing profiles.
const files = { composition: 'native-compositions.json', 'task-layout': 'native-task-layouts.json' } as const
/** Independent flat and recursive profile collections. */
export type CompositionSpace = 'composition' | 'task-layout'
/** One detached collection version with its ordered definitions. */
export type CompositionSnapshot = { revision: number; layouts: CompositionDefinition[] }
/** Successful publication returns the new revision. Refusals leave the file unchanged. */
export type CompositionResult = { revision: number; id?: string } | { accepted: false; reason: string }
/** Look up a definition in the current grant. Missing providers remain unresolved. */
export type CompositionResolver = (part: ViewReference) => ViewSpec | undefined
type Change = { layouts: CompositionDefinition[]; id?: string; check?: () => boolean } | string

function read(space: CompositionSpace, path: string): CompositionSnapshot {
  let source: string
  try {
    source = readFileSync(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { revision: 0, layouts: [] }
    throw error
  }
  const snapshot = documents[space].parse(JSON.parse(source))
  const problem = layoutError(snapshot.layouts)
  if (problem) throw new Error('Invalid composition graph: ' + problem)
  if (space === 'composition') return snapshot
  const layouts = materialize(snapshot.layouts)
  if (typeof layouts === 'string') throw new Error('Invalid composition ownership: ' + layouts)
  return { revision: snapshot.revision, layouts }
}

function refuse(reason: string): CompositionResult {
  return { accepted: false, reason }
}

/** One store for a trusted Host's flat and recursive definitions. */
export default class SemanticCompositions extends Service {
  static inject = ['profileContext']
  private readonly dir: string
  private readonly cache = new Map<CompositionSpace, CompositionSnapshot>()
  private readonly listeners = new Set<(space: CompositionSpace) => void>()
  private readonly lifetime = new AbortController()

  constructor(ctx: Context) {
    super(ctx, 'semanticCompositions')
    this.dir = ctx.profileContext.dir
    for (const space of Object.keys(files) as CompositionSpace[]) {
      this.cache.set(space, read(space, join(this.dir, files[space])))
    }
    ctx.effect(() => () => {
      this.lifetime.abort()
      this.listeners.clear()
    })
  }

  /**
   * Read a detached snapshot. A missing provider never deletes its definitions.
   * @param space - profile collection.
   * @returns the current file revision and layouts.
   */
  list(space: CompositionSpace): CompositionSnapshot {
    this.lifetime.signal.throwIfAborted()
    const state = this.cache.get(space)
    if (!state) throw new TypeError('Unknown composition collection')
    return structuredClone(state)
  }

  /**
   * Subscribe before reading the baseline. Read again on invalidation.
   * @param listener - receives the changed collection after publication.
   * @returns a disposer owned by the calling Fiber.
   */
  subscribe(listener: (space: CompositionSpace) => void): () => Promise<void> {
    this.lifetime.signal.throwIfAborted()
    return this.ctx.effect(() => {
      const notify = (space: CompositionSpace) => { listener(space) }
      this.listeners.add(notify)
      return () => { this.listeners.delete(notify) }
    })
  }

  /**
   * Create or replace a definition under an optimistic file revision.
   * @param space - target collection.
   * @param input - strict declaration with revision and optional existing ID.
   * @param resolve - synchronous lookup in the caller's current catalog.
   * @param signal - caller authorization and operation lifetime.
   * @returns the new ID and revision or a refusal with no write.
   */
  async save(space: CompositionSpace, input: unknown, resolve: CompositionResolver, signal: AbortSignal): Promise<CompositionResult> {
    if (!Object.hasOwn(files, space)) return refuse('invalid')
    const parsed = saveInputs[space].safeParse(input)
    if (!parsed.success) return refuse('invalid')
    const v = parsed.data
    if (space === 'task-layout') {
      const layout = v as Omit<CompositionDefinition,'id'>
      for (const part of layout.parts) {
        if ('layout' in part) continue
        const edge = layout.links?.find(link => link.to.port === 'record' && link.to.node === slot(part))
        if (part.binding) {
          if (!part.id.startsWith('form:') || part.follow?.record || !edge?.required) return refuse('link')
          const source = layout.parts.find(p => slot(p) === edge.from.node)
          if (!source || ('id' in source && (source.id !== part.binding.source || edge.from.port !== 'record'))) return refuse('link')
        } else if (part.id.startsWith('form:') && (edge || part.follow?.record)) return refuse('link')
      }
    }
    return this.commit(space, v.revision, signal, (layouts) => {
      if (v.id && !layouts.some(item => item.id === v.id)) return 'missing'
      const previous = layouts.find(l => l.id === v.id)
      const owner = previous?.owner
      // A stale editor must not turn a reviewed projection into an editable scalar by omission.
      if (previous && space === 'task-layout') {
        for (const part of previous.parts) {
          if ('layout' in part || !part.binding) continue
          if (v.parts.some(p => 'id' in p && p.id === part.id && slot(p) === slot(part) && !('binding' in p && p.binding))) return 'link'
        }
      }
      if (!v.id && layouts.filter(l => !l.owner).length >= 64) return 'limit'
      const value: CompositionDefinition = {
        id: v.id ?? randomUUID(), title: v.title, parts: v.parts, ...owner ? { owner } : {},
        ...'inputs' in v && v.inputs ? { inputs: v.inputs } : {},
        ...'outputs' in v && v.outputs ? { outputs: v.outputs } : {},
        ...'links' in v && v.links ? { links: v.links } : {},
      }
      const updated = v.id ? layouts.map(l => l.id === v.id ? value : l) : [...layouts, value]
      return {
        id: value.id,
        layouts: updated,
        check: () => {
          if (space === 'composition') return true
          const affected = new Set([value.id])
          for (const id of affected) {
            for (const layout of updated) if (layout.parts.some(p => 'layout' in p && p.layout === id)) affected.add(layout.id)
          }
          return [...affected].every(id => compileFlow(updated, id, resolve).conflicts.size === 0)
        },
      }
    })
  }

  /**
   * Delete an unreferenced definition.
   * @param space - target collection.
   * @param input - existing ID and current revision.
   * @param signal - caller authorization and operation lifetime.
   * @returns the new revision or a refusal.
   */
  async remove(space: CompositionSpace, input: unknown, signal: AbortSignal): Promise<CompositionResult> {
    const parsed = removeInput.safeParse(input)
    if (!Object.hasOwn(files, space) || !parsed.success) return refuse('invalid')
    const { id, revision } = parsed.data
    return this.commit(space, revision, signal, (layouts) => {
      const remaining = layouts.filter(item => item.id !== id)
      if (remaining.length === layouts.length) return 'missing'
      if (remaining.some(l => l.parts.some(p => 'layout' in p && p.layout === id))) return 'in-use'
      return { layouts: remaining }
    })
  }

  private publish(space: CompositionSpace, state: CompositionSnapshot): void {
    this.cache.set(space, state)
    for (const listener of [...this.listeners]) {
      try { listener(space) } catch (error) { this.ctx.logger.warn('composition listener failed', error) }
    }
  }

  private async commit(
    space: CompositionSpace,
    revision: number,
    caller: AbortSignal,
    edit: (layouts: CompositionDefinition[]) => Change,
  ): Promise<CompositionResult> {
    const signal = AbortSignal.any([caller, this.lifetime.signal])
    const path = join(this.dir, files[space])
    return withFileLock<CompositionResult>(path, async () => {
      const current = read(space, path)
      if (current.revision !== this.cache.get(space)?.revision) this.publish(space, current)
      if (revision !== current.revision) return refuse('conflict')
      const next = edit(current.layouts)
      if (typeof next === 'string') return refuse(next)
      const problem = layoutError(next.layouts)
      if (problem) return refuse(problem)
      if (next.check && !next.check()) return refuse('link')
      const layouts = space === 'composition' ? next.layouts : materialize(next.layouts, true)
      if (typeof layouts === 'string') return refuse(layouts)
      const state = documents[space].parse({ revision: revision + 1, layouts })
      const incompatible = new Error('link')
      try {
        await writeFileAtomic(path, JSON.stringify(state, null, 2) + '\n', {
          mode: 0o600,
          beforeRename() {
            signal.throwIfAborted()
            if (next.check && !next.check()) throw incompatible
            signal.throwIfAborted()
          },
        })
      } catch (error) {
        if (error === incompatible) return refuse('link')
        throw error
      }
      this.publish(space, state)
      return next.id ? { revision: state.revision, id: next.id } : { revision: state.revision }
    }, { signal })
  }
}
