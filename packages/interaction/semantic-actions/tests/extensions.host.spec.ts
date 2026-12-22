import { Context } from '@deepseek-ai/cordis'
import { Peer } from '@deepseek-ai/dsh-client-connection'
import Registry from '@deepseek-ai/dsh-typert-registry'
import Gateway from '@deepseek-ai/dsh-api-gateway'
import Access from '@deepseek-ai/dsh-api-remote-access'
import { expect, it } from 'vitest'
import Actions from '../src/index.ts'
import { openSemanticSession, publishSemantic, type SemanticExtension, type SemanticFrame } from '../src/runtime.ts'
import { compileFlow, diagnoseViews } from '../src/views.ts'

it('admits exact declarations, withdraws overlays and isolates unsupported renderers', async () => {
  const ctx = new Context()
  try {
    for (const plugin of [Registry, Access, Gateway, Actions]) await ctx.plugin(plugin)
    const peer = new Peer(ctx, { principal: { kind: 'owner' } })
    let count = 0
    const base: SemanticExtension = {
      id: 'plugin.count', version: 1, protocol: 1, title: 'Count',
      contract: { implements: ['measure.v1'] }, visible: () => true, read: () => count,
    }
    const overlay = { ...base, read: () => 10 }
    let update = () => {}
    const install = (definition: SemanticExtension) => ctx.plugin({
      name: 'measure', inject: ['semanticActions'],
      apply(owner: Context) { update = publishSemantic(owner, definition) },
    })
    const grants = new Set([base])
    const frames: SemanticFrame[] = []
    const session = openSemanticSession(peer, {
      published: new Set(), extensions: grants, notify(frame) { frames.push(frame) },
    })
    const ref = async () => {
      const result = await session.request({ op: 'discover' })
      if (!result.ok) throw new Error(result.error)
      return (result.data as { entries: { ref: string }[] }).entries[0]?.ref
    }
    const first = await install(base)
    const original = await ref()
    expect(original).toBeDefined()
    await session.request({ op: 'observe', ref: original })
    count++
    update()
    await ref()
    expect(frames[0]).toMatchObject({ type: 'update', value: 1 })
    const next = await install(overlay)
    expect(await ref()).toBe(original)
    grants.add(overlay)
    session.invalidate()
    const replacement = await ref()
    expect(replacement).not.toBe(original)
    expect(frames[1]).toMatchObject({ type: 'end' })
    await next.dispose()
    expect([original, replacement]).not.toContain(await ref())
    await first.dispose()
    expect(await ref()).toBeUndefined()
    await peer.dispose()
    const graph = compileFlow([{ id: 'd', parts: [{ id: 'panel', version: 1 }] }], 'd',
      () => ({ renderer: 'test', order: 1, requires: ['measure.v1'] }))
    expect(diagnoseViews(graph, new Set(), new Set())[0]?.status).toBe('unsupported-renderer')
    expect(diagnoseViews(graph, new Set(['test']), new Set())[0]?.missing).toEqual(['measure.v1'])
  } finally {
    await ctx.fiber.dispose()
  }
})
