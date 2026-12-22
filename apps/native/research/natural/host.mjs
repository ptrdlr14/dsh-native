import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { createNative } from '../../main.mjs'
import { buildShipping } from '../../examples/shipping/build.mjs'

export async function experiment(run, shipping = true) {
  const home = mkdtempSync(join(tmpdir(), 'native-description-'))
  const name = 'dsh-example-shipping',
    method = name + '#shipping/quote'
  let app, peer
  try {
    if (!shipping) {
      app = await createNative({ home, name: 'planning' })
      return await run({ ctx: app.ctx })
    }
    const file = buildShipping(home)
    app = await createNative({ home, name: 'descriptions', manage: true, semanticReads: [method] })
    const { ctx } = app
    const result = await ctx.pluginManager.installBundle(file, {
      expected: { name, version: '1.0.0' },
      saveExact: true,
    })
    if (result.application !== 'applied') throw Error('Shipping sample installation failed')
    peer = ctx.semantic.connect({ role: 'workspace', studio: true, relations: true }, () => {})
    let entry
    for (let i = 0; i < 100 && !entry; i++) {
      const reply = await peer.request({ op: 'discover' })
      entry = reply.data.entries.find(e => e.id === 'typert:' + method)
      if (!entry) await delay(20)
    }
    if (!entry) throw Error('No authorized offer')
    const { data } = await peer.request({ op: 'describe', ref: entry.ref })
    return await run({
      ctx,
      contract: data.contract,
      quote: async input => {
        const result = await peer.request({ op: 'invoke', ref: entry.ref, input })
        if (!result.ok) throw Error('Quote refused')
        return result.data
      },
    })
  } finally {
    peer?.close()
    await app?.stop()
    rmSync(home, { recursive: true, force: true })
  }
}
