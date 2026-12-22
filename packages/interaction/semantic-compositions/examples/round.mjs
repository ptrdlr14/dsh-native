import assert from 'node:assert/strict'
import { EventEmitter, on } from 'node:events'
import { join } from 'node:path'
import { writeFileSync, realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import { boot, initProfile, loadProfile, readProfilePatches } from '@deepseek-ai/dsh-app-boot'
import { Peer } from '@deepseek-ai/dsh-client-connection'
import { openSemanticSession, publishSemantic } from '@deepseek-ai/dsh-semantic-actions/runtime'
import { expandViews, viewEntries, part } from '@deepseek-ai/dsh-semantic-actions/views'

const home = process.cwd()
const phase = process.argv[2]
assert.equal(realpathSync(process.env.DSH_HOME), home)
assert.ok(['create', 'restore', 'edit'].includes(phase))
const dir = join(home, 'profiles', 'semantic')
const patchPath = join(dir, 'cordis.patch.yml')
const config = fileURLToPath(new URL('./cordis.yml', import.meta.url))
const anchor = new URL('../package.json', import.meta.url)
const profile = {
  dir,
  name: 'semantic',
  home,
  patchPath,
  installAnchor: fileURLToPath(anchor),
  cwd: home,
  startedBundles: [],
  overlayPaths: [],
  telemetryDisabledEnv: '1',
}
if (phase !== 'restore') {
  initProfile(dir, [])
  const rows = [
    {
      id: 'reader',
      name: '@deepseek-ai/dsh-agent-preset',
      config: { id: 'reader', name: 'Reader', plugins: [] },
    },
  ]
  writeFileSync(patchPath, JSON.stringify([{ insert: rows }]))
}

const loaded = loadProfile('semantic', profile.name, profile.installAnchor, home)
const patches = readProfilePatches('semantic', profile, loaded)
const ctx = await boot(
  'semantic',
  config,
  patches,
  (host) => {
    host.provide('profileContext', profile)
  },
  anchor.href,
)
try {
  for (const name of ['agentPresets', 'semanticActions', 'semanticCompositions', 'typertGateway']) {
    assert.ok(ctx.get(name), 'missing ' + name)
  }
  for (const entry of ctx.loader.entries()) {
    if (entry.fiber) assert.equal(entry.fiber.ctx[Context.root], ctx)
  }
  const peer = new Peer(ctx, { principal: { kind: 'example-reader' }, interactions: 'none' })
  const counter = {
    id: 'plugin.counter',
    version: 1,
    protocol: 1,
    title: 'Counter',
    contract: { implements: ['counter.v1'] },
    visible: (caller) => caller.principal.kind === 'example-reader',
    read: () => ({ count: 1 }),
  }
  const extension = await ctx.plugin({
    name: 'counter-extension',
    inject: ['semanticActions'],
    apply(owner) {
      publishSemantic(owner, counter)
    },
  })
  const sandbox = openSemanticSession(peer, {
    published: new Set(),
    extensions: new Set([counter]),
    notify() {},
  })
  const [offer] = (await sandbox.request({ op: 'discover' })).data.entries
  assert.equal((await sandbox.request({ op: 'observe', ref: offer.ref })).data.value.count, 1)
  await extension.dispose()
  assert.equal((await sandbox.request({ op: 'describe', ref: offer.ref })).error, 'unavailable')
  sandbox.close()
  const actions = ['agentPresets/list', 'agentPresets/watch']
  const published = new Set(
    actions.map((endpoint) => '@deepseek-ai/dsh-agent-preset-registry#' + endpoint),
  )
  const frames = new EventEmitter()
  const session = openSemanticSession(peer, {
    published,
    formTitle: (_, title) => title,
    notify: (frame) => frames.emit(frame.subscription, frame),
  })
  const call = async (op, args = {}) => {
    const response = await session.request({ op, ...args })
    assert.ok(response.ok, op + ': ' + response.error)
    return response.data
  }
  const catalog = await call('observe', { ref: 'catalog' })
  assert.equal(catalog.value.entries.length, 0)
  const signal = AbortSignal.timeout(5000)
  const watch = (baseline) => {
    const events = on(frames, baseline.subscription, { signal })
    return async () => (await events.next()).value[0]
  }
  const nextCatalog = watch(catalog)
  const grant = () =>
    ctx.remoteAccess.registerPolicy('example-reader', {
      bindings: () => [
        { resource: { kind: 'global' }, role: { name: 'reader', resource: 'global', actions } },
      ],
    })
  const revoke = grant()
  const { entries } = (await nextCatalog()).value
  let preview
  if (phase === 'edit') {
    // Compare the granted read-only catalog with the consuming app. No row,
    // connection ref, hidden target or localized display title is exchanged.
    const limited = openSemanticSession(peer, {
      published,
      visible: (kind) => kind !== 'action',
      formTitle: (_, title) => title,
      notify() {},
    })
    try {
      const catalog = await limited.request({ op: 'discover' })
      assert.ok(catalog.ok)
      preview = []
      for (const entry of catalog.data.entries) {
        assert.equal(entry.kind, 'resource')
        assert.equal(
          (await limited.request({ op: 'describe', ref: entries.find((e) => e.kind === 'command').ref }))
            .error,
          'unavailable',
        )
        const result = await limited.request({ op: 'describe', ref: entry.ref })
        assert.ok(result.ok)
        const { id, version, relation, contract } = result.data
        assert.equal(contract.target, undefined)
        assert.ok(!contract.relations?.length)
        preview.push({ id, version, relation, contract })
      }
    } finally {
      limited.close()
    }
  }
  const choices = []
  for (const entry of viewEntries(entries)) {
    const { contract } = await call('describe', { ref: entry.ref })
    choices.push(...expandViews(entry, contract))
  }
  const ref = choices.find((v) => v.spec.renderer === 'collection.v1').entry.ref
  const action = entries.find((e) => e.implements.includes('agent-preset.list.v1')).ref
  const byRenderer = (renderer) => part(choices.find((v) => v.spec.renderer === renderer).entry)
  const list = byRenderer('collection.v1')
  const detail = byRenderer('record.v1')
  const parts = [list, { ...detail, follow: { record: list } }, byRenderer('form.v1')]
  const resolve = (part) => session.viewSpec(part)
  const store = ctx.semanticCompositions
  const space = 'task-layout'
  const changes = []
  const dispose = store.subscribe((name) => changes.push(store.list(name).revision))
  let expected
  if (phase === 'edit') {
    // Edit a copy of a Native layout in a profile without task plugins. Keep
    // the unresolved position and all unrelated nested definitions intact.
    const before = store.list(space)
    const target = before.layouts.find((l) => l.id === process.argv[3])
    assert.ok(target)
    assert.deepEqual(
      target.parts.map((p) => resolve(p)?.renderer),
      ['collection.v1', 'record.v1', undefined, 'form.v1'],
    )
    const result = await store.save(
      space,
      { ...target, title: 'Edited offline', revision: before.revision },
      resolve,
      peer.signal,
    )
    assert.equal(result.revision, before.revision + 1)
    assert.deepEqual(changes, [result.revision])
    target.title = 'Edited offline'
    expected = { ...before, revision: result.revision }
  } else if (phase === 'create') {
    const result = await store.save(space, { title: 'Reader', revision: 0, parts }, resolve, peer.signal)
    assert.equal(result.revision, 1)
    assert.deepEqual(changes, [1])
  }
  const saved = store.list(space)
  if (expected) assert.deepEqual(saved, expected)
  else {
    assert.equal(saved.revision, 1)
    assert.deepEqual(saved.layouts[0].parts, parts)
    assert.ok(saved.layouts[0].parts.every(resolve))
  }
  await dispose()

  const [one, two] = await Promise.all([call('observe', { ref }), call('observe', { ref })])
  assert.deepEqual(one.value, two.value)
  const nextOne = watch(one),
    nextTwo = watch(two)
  const sizes = [one.value.presets.length]
  const id = await ctx.loader.create({
    id: 'editor',
    name: '@deepseek-ai/dsh-agent-preset',
    config: { id: 'editor', name: 'Editor', plugins: [] },
  })
  await ctx.loader.await()
  const added = await nextOne()
  assert.equal(added.seq, 1)
  assert.deepEqual((await nextTwo()).value, added.value)
  sizes.push(added.value.presets.length)
  await call('unobserve', { subscription: one.subscription })
  await ctx.loader.remove(id)
  const removed = await nextTwo()
  assert.equal(removed.seq, 2)
  sizes.push(removed.value.presets.length)
  assert.deepEqual(sizes, [1, 2, 1])
  assert.equal((await call('invoke', { ref: action, input: {} })).presets.length, 1)
  revoke()
  assert.equal((await nextTwo()).type, 'end')
  const afterRevoke = (await nextCatalog()).value.entries.length
  assert.equal(afterRevoke, 0)
  assert.deepEqual(store.list(space), saved)
  const release = grant()
  const replacements = (await nextCatalog()).value.entries
  assert.equal(replacements.length, entries.length)
  assert.ok(replacements.every((e) => !entries.some((old) => old.ref === e.ref)))
  assert.equal((await session.request({ op: 'invoke', ref: action, input: {} })).error, 'unavailable')
  assert.equal((await session.request({ op: 'observe', ref })).error, 'unavailable')
  release()
  await peer.dispose()
  assert.equal((await session.request({ op: 'discover' })).error, 'closed')
  frames.removeAllListeners()
  console.log(
    JSON.stringify({
      phase,
      revision: saved.revision,
      id: phase === 'edit' ? process.argv[3] : saved.layouts[0].id,
      views: choices.map((v) => v.spec.renderer),
      sizes,
      afterRevoke,
      preview,
    }),
  )
} finally {
  await ctx.fiber.dispose()
}
