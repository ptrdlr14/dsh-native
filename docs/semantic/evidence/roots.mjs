// Isolated process only. Observe the prototype's root assignment, then restore
// the normal own data property on each new instance. No source patching.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { boot } from '@deepseek-ai/dsh-app-boot'
import { createNative } from '../../../apps/native/main.mjs'
import { createBoard } from '../../../apps/native/semantic/board.mjs'
import { setImmediate as tick } from 'node:timers/promises'

const dir = (process.env.DSH_NATIVE_HOME = mkdtempSync(join(tmpdir(), 'native-roots-')))
const config = join(dir, 'cordis.yml')
const roots = []
// Root disposal restarts the root Fiber. Observe effect teardown, not uid.
const cleaned = new WeakSet()
function mark() {
  for (const root of roots)
    root.effect(() => () => {
      cleaned.add(root)
    })
}
const released = () => roots.map((root) => cleaned.has(root))
const report = {}
let app
assert.equal(Object.hasOwn(Context.prototype, Context.root), false)
Object.defineProperty(Context.prototype, Context.root, {
  configurable: true,
  set(value) {
    Object.defineProperty(this, Context.root, {
      value,
      writable: true,
      enumerable: true,
      configurable: true,
    })
    roots.push(value)
  },
})
try {
  writeFileSync(config, '[]\n')
  const ordinary = await boot('audit', config, [], mark)
  report.emptyBoot = {
    count: roots.length,
    returnedFirst: roots[0] === ordinary,
    disposedAtReturn: released(),
  }
  await ordinary.fiber.dispose()
  roots.length = 0
  await assert.rejects(
    boot('audit', config, [], () => {
      mark()
      throw Error('fixture')
    }),
    /fixture/,
  )
  report.failedBoot = { count: roots.length, disposed: released() }
  roots.length = 0
  app = await createNative()
  mark()
  report.native = { count: roots.length, returnedFirst: roots[0] === app.ctx }
  let throwing = false,
    observer,
    rows
  const definition = {
    name: 'transient-reader',
    inject: ['semantic'],
    apply(ctx) {
      ctx.semantic.define({
        id: 'audit.transient',
        title: 'Fixture',
        workspace: true,
        global: true,
        version: 1,
        contract: { read: { implements: ['tasks.v1'], tasks: { titleField: 'title' } } },
        read: () => {
          if (throwing) throw Error('fixture')
          return { items: [{ title: 'ok', status: 'pending' }] }
        },
      })
    },
  }
  const owner = await app.ctx.plugin(definition)
  const frames = []
  const peer = app.ctx.semantic.connect({ role: 'workspace', taskOnly: true }, (f) => {
    frames.push(f.type)
    observer.event(f)
  })
  const request = (op, data) => peer.request({ op, ...data })
  observer = createBoard(request, (view) => {
    rows = view.sources[0]
  })
  await observer.start()
  await tick()
  const before = rows.state
  const ref = rows.entry.ref
  throwing = true
  app.ctx.semantic.invalidate()
  await tick()
  const during = rows.state
  throwing = false
  app.ctx.semantic.invalidate()
  await tick()
  const after = rows.state
  const manual = await request('observe', { ref })
  report.transientRead = { before, during, after, frames, sameRefReadable: manual.ok }
  observer.stop()
  peer.close()
  await owner.dispose()
  await app.stop()
  app = undefined
  report.native.disposed = released()
  console.log(JSON.stringify(report, null, 2))
} finally {
  Reflect.deleteProperty(Context.prototype, Context.root)
  await app?.stop()
  rmSync(dir, { recursive: true, force: true })
}
