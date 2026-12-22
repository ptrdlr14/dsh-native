import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { schemaOf } from './session.mjs'
import { createNative } from '../../main.mjs'
import { buildExample } from '../../examples/shipping/build.mjs'
import { inventory, resolveReview, reads, catalog } from './plan.mjs'
export { reads, catalog, watch, quote } from './plan.mjs'
export const grant = { role: 'workspace', studio: true, relations: true }
export async function validate(ctx, review) {
  const peer = ctx.semantic.connect(grant, () => {})
  try {
    const inv = await inventory(peer)
    const expected = resolveReview(review, inv)
    return {
      plan: expected,
      schema: schemaOf(inv.views.get(review.answer.left), inv.views.get(review.answer.bottom)),
    }
  } finally {
    peer.close()
  }
}
export async function host(run) {
  const home = mkdtempSync(join(tmpdir(), 'native-hybrid-'))
  let app
  try {
    const boot = () =>
      createNative({
        home,
        name: 'mixed',
        manage: true,
        semanticReads: reads,
        semanticCollections: [catalog],
        designReads: reads,
      })
    app = await boot()
    const { ctx } = app
    for (const [name, dir] of [
      ['dsh-example-parcels', 'catalog'],
      ['dsh-example-shipping', '../../examples/shipping'],
    ]) {
      const file = buildExample(home, join(import.meta.dirname, dir))
      const result = await ctx.pluginManager.installBundle(file, {
        expected: { name, version: '1.0.0' },
        saveExact: true,
      })
      if (result.application !== 'applied') throw Error('Unable to activate ' + name)
    }
    return await run({
      ctx,
      home,
      async restart() {
        await app.stop()
        app = await boot()
        return app.ctx
      },
    })
  } finally {
    await app?.stop()
    rmSync(home, { recursive: true, force: true })
  }
}
