import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { Peer } from '@deepseek-ai/dsh-client-connection'
import Access from '@deepseek-ai/dsh-api-remote-access'
import { openSemanticSession, type SemanticContribution, type SemanticFrame, type SemanticSession } from '../src/runtime.ts'

const roots: Context[] = []
afterEach(async () => { await Promise.all(roots.splice(0).map(ctx => ctx.fiber.dispose())) })

async function setup() {
  const ctx = new Context()
  roots.push(ctx)
  await ctx.plugin(Access)
  const peer = new Peer(ctx, { principal: { kind: 'owner' } })
  const state = { reads: 0, fail: false, value: 1, present: true }
  const source: SemanticContribution = {
    identity: {}, subject: 'application', id: 'example.rows', version: 1,
    owner: 'example', fiber: 0, title: 'Rows', relation: 'collection', access: 'read',
    contract: { implements: ['rows.v1'] },
    current: () => state.present,
    read() {
      state.reads++
      if (state.fail) throw new Error('read failed')
      return { value: state.value }
    },
  }
  const open = () => {
    const frames: SemanticFrame[] = []
    const runtime = openSemanticSession(peer, {
      published: new Set(), notify: (frame) => { frames.push(frame) }, contributions: () => [source],
    })
    return { runtime, frames }
  }
  return { ctx, state, peer, open, ...open() }
}

async function discover(runtime: SemanticSession) {
  const result = await runtime.request({ op: 'discover' })
  if (!result.ok) throw new Error(result.error)
  return (result.data as { entries: { ref: string }[] }).entries[0]?.ref
}

async function observe(runtime: SemanticSession, ref: string | undefined) {
  const result = await runtime.request({ op: 'observe', ref })
  if (!result.ok) throw new Error(result.error)
  return result.data as { subscription: string; seq: number; value: { value: number } }
}

describe('Peer semantic runtime', () => {
  it('guards the last write, blocks replay and redacts uncertain results after revocation', async () => {
    const { peer } = await setup()
    let allowed = true
    let writes = 0
    let late: (() => void) | undefined
    const contribution: SemanticContribution = {
      identity: {}, subject: 'application', id: 'ledger.save', version: 1,
      owner: 'ledger', fiber: 1, title: 'Save', relation: 'write', access: 'execute',
      contract: { implements: ['action'] }, current: () => true, guarded: true,
      async invoke(input, _signal, _resolve, operation) {
        const write = () => { operation.commit(() => { writes++ }) }
        late = write
        if (input === 'before') allowed = false
        if (input !== 'skip') write()
        if (input === 'after') allowed = false
        return { ok: true, data: 'private' }
      },
    }
    const session = openSemanticSession(peer, {
      published: new Set(), notify() {}, contributions: () => [contribution],
      permit: (_, input) => allowed && input !== 'denied',
    })
    const ref = await discover(session)
    const call = (input: string) => session.request({ op: 'invoke', ref, input, attempt: input })
    expect(await call('denied')).toEqual({ ok: false, error: 'denied' })
    expect(await call('before')).toEqual({ ok: false, error: 'retired' })
    allowed = true
    expect(await call('skip')).toEqual({ ok: false, error: 'unconfirmed' })
    expect(() => late?.()).toThrow('closed')
    expect(writes).toBe(0)
    expect(await call('after')).toEqual({ ok: false, error: 'outcome-unknown' })
    allowed = true
    expect(await call('after')).toEqual({ ok: false, error: 'duplicate' })
    expect(writes).toBe(1)
    const attempts = await Promise.all([call('save'), call('save')])
    expect(attempts.map(r => r.ok).sort()).toEqual([false, true])
    expect(writes).toBe(2)
  })
  it('reads once per observed binding, isolates cursors, and releases the last cached value', async () => {
    const { runtime, frames, state } = await setup()
    const ref = await discover(runtime)
    const first = await observe(runtime, ref)
    first.value.value = 99
    const rest = await Promise.all(Array.from({ length: 63 }, () => observe(runtime, ref)))
    expect(rest.every(item => item.seq === 0 && item.value.value === 1)).toBe(true)
    expect(await runtime.request({ op: 'observe', ref })).toEqual({ ok: false, error: 'limit' })
    expect(await discover(runtime)).toBe(ref)
    expect(state.reads).toBe(1)
    state.value++
    runtime.invalidate()
    runtime.invalidate()
    await discover(runtime)
    expect(state.reads).toBe(2)
    expect(frames).toHaveLength(64)
    expect(frames[0]).toMatchObject({ subscription: first.subscription, seq: 1, value: { value: 2 } })
    for (const { subscription } of [first, ...rest]) await runtime.request({ op: 'unobserve', subscription })
    state.value++
    runtime.invalidate()
    await discover(runtime)
    expect(state.reads).toBe(2)
    expect((await observe(runtime, ref)).value.value).toBe(3)
    expect(state.reads).toBe(3)
  })

  it('signals a transient read failure, then advertises a fresh binding on recovery without a retry loop', async () => {
    const { runtime, frames, state } = await setup()
    await observe(runtime, 'catalog')
    const ref = await discover(runtime)
    const { subscription } = await observe(runtime, ref)
    state.fail = true
    runtime.invalidate()
    await discover(runtime)
    expect(frames).toEqual([{ type: 'end', subscription, reason: 'retired' }])
    await expect(runtime.request({ op: 'observe', ref })).resolves.toEqual({ ok: false, error: 'unavailable' })
    expect(state.reads).toBe(2)
    state.fail = false
    runtime.invalidate()
    const replacement = await discover(runtime)
    expect(replacement).not.toBe(ref)
    expect(frames[1]).toMatchObject({ type: 'update', seq: 1 })
    expect((await observe(runtime, replacement)).value.value).toBe(1)
    expect(await runtime.request({ op: 'observe', ref })).toEqual({ ok: false, error: 'unavailable' })
  })

  it('never transfers references between sessions and closes them with the borrowed Peer', async () => {
    const { runtime, peer, state, open } = await setup()
    const second = open().runtime
    const ref = await discover(runtime)
    expect(await second.request({ op: 'describe', ref })).toMatchObject({ error: 'unavailable' })
    await observe(runtime, ref)
    await observe(second, await discover(second))
    expect(state.reads).toBe(2)
    runtime.close()
    expect(peer.signal.aborted).toBe(false)
    expect(await runtime.request({ op: 'discover' })).toMatchObject({ error: 'closed' })
    expect(await discover(second)).toBeDefined()
    await peer.dispose()
    expect(await second.request({ op: 'discover' })).toMatchObject({ error: 'closed' })
  })
})
