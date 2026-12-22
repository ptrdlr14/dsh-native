import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { createNative } from '../../main.mjs'
import { buildShipping } from './build.mjs'

const name = 'dsh-example-shipping'
const id = 'form:' + name + '#shipping/quote'
const app = await createNative({ name: 'reads-demo', manage: true, semanticReads: [id.slice(5)] })
try {
  const { ctx } = app
  const [current] = await ctx.pluginManager.listBundles({ names: [name] })
  if (!current?.installed) {
    const output = join(ctx.profileContext.dir, 'shipping-archive')
    if (existsSync(output)) throw Error('Existing archive directory. Choose a fresh DSH_NATIVE_HOME.')
    const file = buildShipping(output)
    const added = await ctx.pluginManager.installBundle(file, {
      expected: { name, version: '1.0.0' },
      saveExact: true,
    })
    if (added.application !== 'applied') throw Error(added.error?.code ?? added.application)
  } else if (!current.enabled)
    throw Error('Shipping was disabled. Keeping the existing profile unchanged.')
  const editor = ctx.semantic.connect({ role: 'workspace', studio: true, relations: true }, () => {})
  try {
    const catalog = await editor.request({ op: 'discover' })
    const target = key => catalog.data.entries.find(e => e.id === key)?.ref
    const state = await editor.request({ op: 'observe', ref: target('task-layout.list') })
    const { layouts, revision } = state.data.value
    if (!layouts.length) {
      const result = await editor.request({
        op: 'invoke',
        ref: target('task-layout.save'),
        input: {
          title: '配送方案对比',
          revision,
          parts: [
            { id, version: 1 },
            { id, version: 1, instance: crypto.randomUUID() },
          ],
        },
      })
      if (!result.ok) throw Error(result.error)
      console.log('已保存配送方案对比', result.data.id)
    }
  } finally {
    editor.close()
  }
  console.log('运费试算已就绪。运行 pnpm run semantic:lab 启动。')
} finally {
  await app.stop()
}
