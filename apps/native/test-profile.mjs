import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { registerHooks } from 'node:module'
import { Context } from '@deepseek-ai/cordis'
import { boot } from '@deepseek-ai/dsh-app-boot'

const home = mkdtempSync(join(tmpdir(), 'native-profile-'))
const hook = registerHooks({
  resolve(specifier, context, next) {
    const result = next(specifier, context)
    assert.doesNotMatch(result.url, /\/(?:cordis-survey|cordis-ui-native|apps\/web)\//)
    return result
  },
})
const roots = []
const released = new Set()
assert.ok(!Object.hasOwn(Context.prototype, Context.root))
Object.defineProperty(Context.prototype, Context.root, {
  configurable: true,
  set(value) {
    roots.push(value)
    Object.defineProperty(this, Context.root, {
      value,
      configurable: true,
      writable: true,
      enumerable: true,
    })
  },
})
let app
try {
  const { createNative } = await import('./main.mjs')
  const { UiKernel } = await import('./src/plugin.ts')
  const empty = join(home, 'empty.yml')
  writeFileSync(empty, '[]\n')
  await assert.rejects(
    boot('test', empty, [], (ctx) => {
      ctx.effect(() => () => {
        released.add(ctx)
      })
      throw Error('prepare failure')
    }),
    /prepare failure/,
  )
  assert.equal(roots.length, 1)
  assert.ok(released.has(roots.pop()))
  await assert.rejects(createNative({ home, name: '../escape' }))
  assert.equal(roots.length, 0)
  const patch = join(home, 'overlay.yml')
  writeFileSync(patch, '- id: tool-todo\n  config:\n    allowParallelInProgress: true\n')
  for (const name of ['primary', 'separate', 'primary']) {
    app = await createNative({ home, name, overlayPaths: name === 'primary' ? [patch] : [] })
    const ctx = app.ctx
    assert.equal(roots.length, 1)
    assert.equal(roots[0], ctx)
    await assert.rejects(createNative({ home, name }), { code: 'FILE_LOCK_TIMEOUT' })
    assert.equal(roots.length, 1)
    assert.equal(ctx.profileContext.dir, join(home, 'profiles', name))
    assert.equal(ctx.profileContext.name, name)
    assert.equal(ctx.dshHomePath('check'), join(home, 'check'))
    assert.equal(ctx.dshPath('state', 'check'), join(home, 'state', 'check'))
    const row = ctx.configEditor.entries().find((e) => e.options.id === 'tool-todo')
    assert.equal(row.options.config.allowParallelInProgress, name === 'primary')
    for (const registration of ctx.registry.values())
      for (const fiber of registration.fibers) {
        assert.equal(fiber.ctx[Context.root], ctx)
        assert.ok(fiber.ctx.registry.get(UiKernel) === ctx.registry.get(UiKernel))
      }
    ctx.effect(() => () => {
      released.add(ctx)
    })
    await app.stop()
    assert.ok(released.has(roots.pop()))
    app = undefined
  }
  writeFileSync(patch, '- id: llm\n  disabled: true\n')
  await assert.rejects(createNative({ home, name: 'broken', overlayPaths: [patch] }))
  assert.equal(roots.length, 1)
  assert.equal(roots[0].get('loader'), undefined)
  console.log(
    'OK one root during prepare failure, named profile startup, overlays, teardown, restart and activation failure',
  )
} finally {
  await app?.stop()
  delete Context.prototype[Context.root]
  hook.deregister()
  rmSync(home, { recursive: true, force: true })
}
