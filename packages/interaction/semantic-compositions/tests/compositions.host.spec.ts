import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { Context } from '@deepseek-ai/cordis'
import { withFileLock } from '@deepseek-ai/dsh-atomic-write'
import { describe, expect, it } from 'vitest'
import SemanticCompositions from '../src/index.ts'

const space = 'task-layout'
const signal = new AbortController().signal
const unknownView = () => undefined
const first = { id: 'sample.one', version: 1 }
const second = { id: 'sample.two', version: 1 }
const pending = { revision: 0, title: 'One', parts: [first, { ...second, follow: { task: first } }] }

async function fixture(run: (ctx: Context, path: string) => Promise<void>) {
  const ctx = new Context()
  const dir = await mkdtemp(join(tmpdir(), 'dsh-compositions-'))
  try {
    ctx.provide('profileContext', {
      dir, name: 'test', home: dir, cwd: dir, patchPath: join(dir, 'cordis.patch.yml'),
      installAnchor: join(dir, 'package.json'), startedBundles: [], overlayPaths: [], telemetryDisabledEnv: '1',
    })
    await ctx.plugin(SemanticCompositions)
    await run(ctx, join(dir, 'native-task-layouts.json'))
  } finally {
    await ctx.fiber.dispose()
    await rm(dir, { recursive: true, force: true })
  }
}

describe('profile-owned compositions', () => {
  it('keeps duplicate leaf positions independently addressable and rejects forged follow references', async () => {
    await fixture(async (ctx) => {
      const store = ctx.semanticCompositions
      const left = { ...first, instance: randomUUID() }
      const right = { ...first, instance: randomUUID() }
      const draft = { ...pending, parts: [left, right, { ...second, follow: { task: right } }] }
      for (const bad of [{ ...right, id: 'wrong' }, { ...first, instance: randomUUID() }, first]) {
        expect(await store.save(space, { ...draft, parts: [left, right, { ...second, follow: { task: bad } }] }, unknownView, signal))
          .toMatchObject({ accepted: false, reason: 'link' })
      }
      expect(await store.save(space, draft, unknownView, signal)).toMatchObject({ revision: 1 })
      expect(store.list(space).layouts[0]?.parts).toEqual(draft.parts)
    })
  })
  it('serializes contenders, publishes only committed versions and detaches snapshots', async () => {
    await fixture(async (ctx, path) => {
      const store = ctx.semanticCompositions
      const revisions: number[] = []
      const listener = ctx.plugin({
        name: 'observer',
        inject: ['semanticCompositions'],
        apply(c: Context) {
          c.semanticCompositions.subscribe((name) => { revisions.push(c.semanticCompositions.list(name).revision) })
        },
      })
      await listener
      const writes = await Promise.all(['One', 'Two'].map(title => store.save(space, { ...pending, title }, unknownView, signal)))
      expect(writes).toContainEqual({ accepted: false, reason: 'conflict' })
      expect(revisions).toEqual([1])
      const snapshot = store.list(space)
      expect(JSON.parse(await readFile(path, 'utf8'))).toEqual(snapshot)
      const ref = snapshot.layouts.pop()!
      expect(store.list(space).layouts).toHaveLength(1)
      expect(store.list('composition').revision).toBe(0)
      await listener.dispose()
      expect(await store.remove(space, { revision: 1, id: ref.id }, signal)).toEqual({ revision: 2 })
      expect(revisions).toEqual([1])
    })
  })

  it('checks live links again before rename, rejects transient refs and leaves no partial revision', async () => {
    await fixture(async (ctx, path) => {
      const store = ctx.semanticCompositions
      let pass = 0
      const resolve = (ref: { id: string }) => {
        if (ref.id === second.id) pass++
        return pass < 2 ? undefined : { order: 1, renderer: 'sample', requires: [] }
      }
      expect(await store.save(space, pending, resolve, signal)).toEqual({ accepted: false, reason: 'link' })
      expect(pass).toBe(2)
      const invalid = { ...pending, parts: [{ ...first, ref: 'transient' }] }
      expect(await store.save(space, invalid, unknownView, signal)).toEqual({ accepted: false, reason: 'invalid' })
      await expect(readFile(path)).rejects.toMatchObject({ code: 'ENOENT' })
      expect(store.list(space)).toEqual({ revision: 0, layouts: [] })
      expect(await store.save(space, pending, unknownView, signal)).toMatchObject({ revision: 1 })
    })
  })

  it('keeps both placements and cloned descendants independent of the source', async () => {
    await fixture(async (ctx) => {
      const store = ctx.semanticCompositions
      await store.save(space, pending, unknownView, signal)
      const child = store.list(space).layouts[0]!
      const parts = [1, 2].map(() => ({ layout: child.id, instance: randomUUID() }))
      expect(await store.save(space, { ...child, parts, revision: 1 }, unknownView, signal)).toMatchObject({ reason: 'cycle' })
      expect(await store.save(space, { title: 'Pair', parts, revision: 1 }, unknownView, signal)).toMatchObject({ revision: 2 })
      const [source, parent, left, right] = store.list(space).layouts
      if (!source || !parent || !left || !right) throw Error('expected two copies')
      expect(left.owner).toBe(parent.id)
      expect(right.owner).toBe(parent.id)
      expect(new Set([source.id, left.id, right.id]).size).toBe(3)
      expect(await store.save(space, { ...parent, id: undefined, revision: 2 }, unknownView, signal)).toMatchObject({ revision: 3 })
      expect(await store.remove(space, { id: source.id, revision: 3 }, signal)).toEqual({ revision: 4 })
      expect(await store.save(space, { ...pending, id: left.id, title: 'Edited', revision: 4 }, unknownView, signal))
        .toMatchObject({ revision: 5 })
      expect(store.list(space).layouts.filter(l => l.title === 'Edited').map(l => l.id)).toEqual([left.id])
      expect(await store.remove(space, { id: parent.id, revision: 5 }, signal)).toEqual({ revision: 6 })
      const rest = store.list(space).layouts
      expect(rest).toHaveLength(3)
      expect(rest.filter(l => l.owner)).toHaveLength(2)
      expect(rest.every(l => l.id !== left.id && l.id !== right.id)).toBe(true)
    })
  })

  it('expands legacy links deterministically and upgrades only on successful commit', async () => {
    await fixture(async (ctx, path) => {
      const store = ctx.semanticCompositions
      const id = randomUUID()
      const raw = JSON.stringify({ revision: 4, layouts: [
        { id, title: 'source', parts: [first] },
        { id: randomUUID(), title: 'parent', parts: [{ instance: randomUUID(), layout: id }] },
      ] })
      await writeFile(path, raw)
      expect(await store.remove(space, { id, revision: 0 }, signal)).toMatchObject({ reason: 'conflict' })
      const copy = store.list(space).layouts.find(l => l.owner)
      expect(copy?.id).toBeDefined()
      expect(await readFile(path, 'utf8')).toBe(raw)
      expect(await store.remove(space, { id, revision: 4 }, signal)).toEqual({ revision: 5 })
      expect(store.list(space).layouts.find(l => l.owner)).toEqual(copy)
      expect(JSON.parse(await readFile(path, 'utf8'))).toEqual(store.list(space))
    })
  })

  it('cancels a queued write on revocation and on service teardown', async () => {
    await fixture(async (ctx, path) => {
      const store = ctx.semanticCompositions
      await withFileLock(path, async () => {
        const access = new AbortController()
        const waiting = store.save(space, pending, unknownView, access.signal)
        access.abort()
        await expect(waiting).rejects.toMatchObject({ name: 'AbortError' })
        const retiring = store.save(space, pending, unknownView, signal)
        const failure = expect(retiring).rejects.toMatchObject({ name: 'AbortError' })
        await ctx.fiber.dispose()
        await failure
        expect(() => store.list(space)).toThrow()
      })
      await expect(readFile(path)).rejects.toMatchObject({ code: 'ENOENT' })
    })
  })
})
