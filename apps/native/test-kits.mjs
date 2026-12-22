import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
  symlinkSync,
  renameSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { create } from 'tar'
import { migrate } from './kits/migrate.mjs'
import { init } from './kits/scaffold.mjs'
import { hash, inspect, pack, readFile } from './kits/archive.mjs'
import { createNative } from './main.mjs'
import { connectSemantic, openSemantic } from './semantic-client.mjs'
import { semanticTransport } from './semantic/transport.mjs'

const home = mkdtempSync(join(tmpdir(), 'dsh-kits-')),
  name = 'dsh-kit-count',
  dir = join(home, name)
const options = { home, name: 'demo', manage: true, kitModules: new Map() }
const profile = join(home, 'profiles', 'demo')
const manifest = join(dir, 'package.json')
const host = join(dir, 'host.mjs')
const server = createServer()
const clients = []
let app
const kits = () => app.ctx.get('nativeKits')
const change = (operation, params = {}) => kits().change({ operation, ...params })
const admin = port =>
  connectSemantic({
    port,
    token: readFileSync(join(home, 'semantic-' + port + '-kits'), 'utf8').trim(),
    expectedRole: 'kits',
  })
const catalog = async peer => (await peer.request({ op: 'discover' })).data.entries
const find = async (peer, id) =>
  (await catalog(peer)).find(item => item.id === 'plugin.count.' + id)?.ref
const grants = ['nsh.read', 'studio.read', 'studio.write', 'web']
const workspace = { role: 'workspace', studio: true }
const setup = async () => {
  app = await createNative(options)
  const peer = app.ctx.semantic.connect(workspace, () => {})
  clients.push(peer)
  return peer
}
try {
  init(dir)
  const original = JSON.parse(readFile(manifest))
  const module = readFileSync(host, 'utf8')
  const prepare = (version, text = module, patch = {}) => {
    writeFileSync(manifest, JSON.stringify({ ...original, version, ...patch }))
    writeFileSync(host, text)
    const file = join(home, version + '.tgz')
    return { file, digest: pack(dir, file).digest }
  }
  const first = prepare('1.0.0')
  const npmFile = join(
    home,
    execFileSync(
      'npm',
      ['pack', '--offline', '--ignore-scripts', '--silent', '--pack-destination', home],
      { cwd: dir, encoding: 'utf8' },
    ).trim(),
  )
  assert.equal(pack(dir, join(home, 'copy.tgz')).digest, first.digest)
  assert.throws(
    () => prepare('0.0.1', module, { scripts: { postinstall: 'invalid' } }),
    /Invalid manifest/,
  )
  assert.throws(
    () => prepare('0.0.2', module, { dsh: { native: { ...original.dsh.native, api: 2 } } }),
    /Invalid manifest/,
  )
  writeFileSync(manifest, JSON.stringify(original))
  renameSync(host, host + '.original')
  symlinkSync(host + '.original', host)
  assert.throws(() => pack(dir, join(home, 'bad.tgz')), /regular file/)
  rmSync(host)
  const unsupported = prepare('1.0.1', module, { engines: { dsh: '>=999.0.0' } })
  const newer = prepare('1.1.0', module.replace('let count = 0', 'let count = 20'))
  const broken = prepare(
    '1.2.0',
    module.replace('apply(ctx) {', "apply(ctx) { throw Error('failed on purpose')"),
  )
  const extra = 'dsh-kit-extra',
    extraDir = join(home, extra)
  init(extraDir)
  writeFileSync(
    join(extraDir, 'package.json'),
    JSON.stringify({
      ...original,
      name: extra,
      dsh: { native: { api: 1, web: 'web.mjs', permissions: ['web'], requires: { [name]: '^1.0.0' } } },
    }),
  )
  const companion = pack(extraDir, join(home, 'extra.tgz'))
  assert.deepEqual(inspect(readFile(first.file)).meta.name, name)
  // Never rely on an author checkout during installation or restoration.
  rmSync(dir, { recursive: true })
  rmSync(extraDir, { recursive: true })
  const editor = await setup()
  const root = app.ctx
  const reader = root.semantic.connect(
    { role: 'workspace', surface: true, nsh: true, actionIds: [], resourceIds: [] },
    () => {},
  )
  clients.push(reader)
  await root.plugin(semanticTransport(server, { directory: home, manage: true }))
  server.listen(0, 'localhost')
  await once(server, 'listening')
  const port = server.address().port
  const local = await admin(port)
  clients.push(local)
  const ordinary = await openSemantic({ role: 'workspace', port, directory: home })
  clients.push(ordinary)
  assert.equal((await ordinary.request('kit', { change: { operation: 'install', ...first } })).ok, false)
  const adminCatalog = (await local.request('discover')).data.entries
  assert.deepEqual(adminCatalog.map(e => e.id).sort(), [
    'management.bundles',
    'management.change',
    'management.installed',
    'management.search',
  ])
  assert.ok(!(await ordinary.request('discover')).data.entries.some(e => e.id.startsWith('management.')))
  const bundlesRef = adminCatalog.find(e => e.id === 'management.bundles').ref
  assert.equal((await ordinary.request('invoke', { ref: bundlesRef, input: {} })).ok, false)
  assert.ok((await local.request('invoke', { ref: bundlesRef, input: {} })).ok)
  const search = adminCatalog.find(e => e.id === 'management.search')
  const get = globalThis.fetch
  try {
    const [index] = root.pluginMarket.listIndexes()
    globalThis.fetch = async url => {
      assert.equal(String(url), index.url)
      return Response.json({
        format: 1,
        title: 'Test market',
        plugins: [
          {
            name: 'dsh-example',
            versions: [
              {
                version: '1.0.0',
                publishTimestamp: 1,
                source: {
                  type: 'git',
                  url: 'https://github.com/example/sample',
                  commit: 'a'.repeat(40),
                  path: 'pkg',
                },
                engines: { dsh: '*' },
              },
            ],
          },
        ],
      })
    }
    const found = await local.request('invoke', { ref: search.ref, input: { query: 'example' } })
    assert.equal(found.data?.entries[0]?.name, 'dsh-example', JSON.stringify(found))
    assert.equal(
      (await local.request('invoke', { ref: search.ref, input: { url: 'https://invalid.example' } })).ok,
      false,
    )
  } finally {
    globalThis.fetch = get
  }
  console.log(
    'OK management-only Semantic catalog and stock pluginMarket search against a fixture index',
  )
  assert.deepEqual(await change('list'), [])
  await assert.rejects(change('install', { ...first, digest: '0'.repeat(64) }), /digest/)
  await assert.rejects(change('install', unsupported), /Incompatible/)
  const result = await local.request('kit', { change: { operation: 'install', ...first } })
  assert.ok(result.ok, result.error)
  assert.equal(result.data[0].active, false)
  assert.equal(await find(editor, 'count'), undefined)
  await assert.rejects(change('enable', { name, grants: ['workflow'] }), /Undeclared/)
  const file = join(profile, 'native-kits.json')
  const delivered = []
  const before = root.semantic.connect(workspace, frame => delivered.push(frame))
  await before.request({ op: 'observe', ref: 'catalog' })
  renameSync(file, file + '.backup')
  // A failed durable edit must never expose a new renderer or bind a command, even transiently.
  mkdirSync(file)
  await assert.rejects(change('enable', { name, grants }))
  assert.ok(!JSON.stringify(delivered).includes('plugin.count.add'))
  assert.equal(options.kitModules.size, 0)
  before.close()
  rmSync(file, { recursive: true })
  renameSync(file + '.backup', file)
  await change('enable', { name, grants })
  assert.equal(options.kitModules.size, 1)
  const profileManifest = () => JSON.parse(readFileSync(join(profile, 'package.json'), 'utf8'))
  assert.ok(root.get('hmr'))
  assert.ok(root.get('pluginPackages').resolution)
  assert.equal(Object.hasOwn(JSON.parse(readFile(file)).packages[name], 'enabled'), false)
  assert.deepEqual(profileManifest().dsh.profile.bundles, [name])
  const commandRef = await find(editor, 'add')
  assert.equal((await root.pluginManager.setBundleEnabled(name, false)).application, 'applied')
  assert.equal(await find(editor, 'add'), undefined)
  assert.equal((await change('list'))[0].enabled, false)
  assert.equal(options.kitModules.size, 0)
  assert.equal((await root.pluginManager.setBundleEnabled(name, true)).application, 'applied')
  assert.notEqual(await find(editor, 'add'), commandRef)
  assert.equal(options.kitModules.size, 1)
  assert.equal([...root.loader.entries()].filter(row => row.options.id === name && row.fiber).length, 1)
  console.log('OK official PluginManager alone toggles a real Loader row, HMR and one profile selection')
  const base = await find(reader, 'count')
  assert.ok(base)
  assert.equal(await find(reader, 'add'), undefined)
  const read = await find(editor, 'count'),
    add = await find(editor, 'add')
  assert.ok(read && add)
  const input = { amount: 7, revision: 0 }
  assert.ok((await editor.request({ op: 'invoke', ref: add, input })).ok)
  await change('grant', { name, grants: ['studio.read', 'nsh.read'] })
  assert.equal(await find(reader, 'count'), base)
  assert.equal(await find(editor, 'count'), read)
  assert.equal(options.kitModules.size, 0)
  assert.equal((await editor.request({ op: 'invoke', ref: add, input })).error, 'unavailable')
  assert.equal((await editor.request({ op: 'observe', ref: read })).data.value.count, 7)
  console.log(
    'OK external tarball, offline manager, opt-in credential, unchanged read bindings and stale write rejection',
  )
  await change('install', { file: companion.output, digest: companion.digest })
  await change('enable', { name: extra, grants: ['web'] })
  await assert.rejects(change('disable', { name }), /Required by/)
  await assert.rejects(change('upgrade', newer), /Required by/)
  assert.equal((await root.pluginManager.setBundleEnabled(name, false)).application, 'applied')
  assert.equal(options.kitModules.size, 0)
  assert.equal((await change('list')).find(item => item.name === extra).active, false)
  assert.equal((await root.pluginManager.setBundleEnabled(name, true)).application, 'applied')
  assert.equal(options.kitModules.size, 1)
  console.log('OK dependent web release suspended and restored through Cordis injection')
  await change('remove', { name: extra })
  await change('upgrade', { ...newer, grants })
  assert.notEqual(await find(editor, 'count'), read)
  await assert.rejects(change('upgrade', broken), /failed on purpose/)
  assert.equal((await change('list'))[0].version, '1.1.0')
  assert.equal(
    (await editor.request({ op: 'observe', ref: await find(editor, 'count') })).data.value.count,
    20,
  )
  assert.equal(root, app.ctx)
  assert.equal(existsSync(join(profile, 'native-kits', broken.digest + '.tgz')), false)
  await change('grant', { name, grants: ['studio.read'] })
  await change('rollback', { name })
  assert.deepEqual((await change('list'))[0].grants, ['studio.read'])
  assert.equal(await find(reader, 'count'), undefined)
  assert.equal(
    (await editor.request({ op: 'observe', ref: await find(editor, 'count') })).data.value.count,
    0,
  )
  console.log(
    'OK dependency gate, upgrade, rejected activation, automatic recovery and rollback without grant escalation',
  )
  for (const c of clients.splice(0)) c.close()
  server.close()
  await app.stop()
  app = undefined
  assert.equal(existsSync(join(home, 'semantic-' + port + '-kits')), false)
  // Simulate a crash before the durable catalog swap. Recover the committed release.
  writeFileSync(join(profile, 'native-kits/pending.json'), JSON.stringify({ name }))
  const output = execFileSync(
    process.execPath,
    [
      '--expose-internals',
      '--import',
      'tsx/esm',
      'apps/native/kits/cli.mjs',
      'list',
      '--profile',
      'demo',
      '--home',
      home,
    ],
    { encoding: 'utf8' },
  )
  const rows = JSON.parse(output)
  assert.equal(rows[0].active, true)
  assert.equal(rows[0].version, '1.0.0')
  assert.equal(existsSync(join(profile, 'native-kits/pending.json')), false)
  const installed = join(profile, 'node_modules', name, 'host.mjs')
  rmSync(installed)
  writeFileSync(installed, "throw Error('must not run')")
  const restored = await setup()
  assert.match((await change('list'))[0].problem, /Installed file changed/)
  assert.equal(await find(restored, 'count'), undefined)
  await change('remove', { name })
  assert.deepEqual(await change('list'), [])
  assert.equal(existsSync(join(profile, 'node_modules', name)), false)
  assert.equal(existsSync(join(profile, 'native-kits', first.digest + '.tgz')), false)
  assert.equal(hash(readFile(first.file)), first.digest)
  // Use only the stock DSH installer and Loader to start the unchanged package.
  const official = app.ctx.pluginManager
  const added = await official.installBundle(npmFile, {
    expected: { name, version: '1.0.0' },
    saveExact: true,
  })
  assert.equal(added.application, 'applied', JSON.stringify(added.error))
  assert.equal(await find(restored, 'count'), undefined)
  await change('grant', { name, grants: ['studio.read'] })
  assert.ok(await find(restored, 'count'))
  assert.equal(await find(restored, 'add'), undefined)
  assert.equal((await official.removeBundle(name)).application, 'applied')
  assert.equal(await find(restored, 'count'), undefined)
  await kits().settled()
  assert.deepEqual(await change('list'), [])
  assert.equal(
    (await official.installBundle(npmFile, { expected: { name, version: '1.0.0' }, saveExact: true }))
      .application,
    'applied',
  )
  assert.equal(await find(restored, 'count'), undefined)
  assert.equal((await official.removeBundle(name)).application, 'applied')
  console.log('OK unmodified npm pack, direct DSH install, explicit read grant and official removal')
  for (const c of clients.splice(0)) c.close()
  await app.stop()
  app = undefined
  // Recreate the previous distribution without importing any code from the user's profiles.
  const old = join(home, 'profiles', 'legacy')
  const cache = join(old, 'native-kits')
  const cwd = join(home, 'legacy-files')
  mkdirSync(cache, { recursive: true })
  mkdirSync(cwd)
  const files = inspect(readFile(first.file)).files
  files.delete('entry.mjs')
  files.set('cordis.patch.yml', Buffer.from('[]\n'))
  for (const [file, content] of files) writeFileSync(join(cwd, file), content)
  const archive = join(home, 'legacy.tgz')
  create({ sync: true, gzip: true, prefix: 'package', cwd, file: archive }, [...files.keys()])
  const bytes = readFile(archive)
  const digest = hash(bytes)
  writeFileSync(join(cache, digest + '.tgz'), bytes)
  const legacy = JSON.stringify({
    version: 1,
    packages: { [name]: { digest, grants: ['studio.read'], enabled: true } },
  })
  writeFileSync(join(old, 'native-kits.json'), legacy)
  const migrated = await migrate('legacy', 'next', home)
  assert.ok(migrated[0].active)
  assert.equal(readFileSync(join(old, 'native-kits.json'), 'utf8'), legacy)
  await assert.rejects(migrate('legacy', 'next', home), /new destination/)
  app = await createNative({ name: 'next', home })
  const user = app.ctx.semantic.connect(workspace, () => {})
  clients.push(user)
  assert.ok(await find(user, 'count'))
  assert.equal(await find(user, 'add'), undefined)
  assert.ok(!(await catalog(user)).some(item => item.id.startsWith('management.')))
  console.log(
    'OK legacy archive migration without source changes, read-only grant restored on a normal boot',
  )
  console.log(
    'OK subprocess restart, interrupted transaction recovery, tamper isolation and cold removal',
  )
} finally {
  for (const c of clients) c.close()
  server.close()
  await app?.stop()
  rmSync(home, { recursive: true, force: true })
}
