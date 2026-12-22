// A packaged macOS app with a disposable id and test-only signing keys.
// Development mode does not load OTA packages, so run the app hidden via Launch Services.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:http'
import { homedir, tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'

const home = mkdtempSync(join(tmpdir(), 'cordis-ota-test-'))
const id = 'local.cordis.otatest.x' + randomUUID().replaceAll('-', '')
const data = join(homedir(), 'Library/Application Support', id)
assert.ok(!existsSync(data))
const app = join(home, 'app')
const name = 'Cordis OTA Test'
const feed = join(home, 'feed')
const runtime = join(home, 'runtime')
const release = join(home, 'package', name + '.app')
const key = name => join(home, name)
let mode = 'signature'
const server = createServer((req, res) => {
  const file = req.url?.slice(1)
  if (!['next.nshpkg', 'latest.json', 'latest.json.sig'].includes(file)) {
    res.writeHead(404).end()
    return
  }
  let bytes = readFileSync(join(feed, file))
  if (mode === 'signature' && file === 'latest.json') bytes = Buffer.concat([bytes, Buffer.from(' ')])
  if (mode === 'package' && file === 'next.nshpkg') bytes[bytes.length - 1] ^= 1
  res.writeHead(200, { 'Content-Length': bytes.length, 'Cache-Control': 'no-store' })
  res.end(bytes)
})
async function launch() {
  const file = join(data, 'result.json')
  rmSync(file, { force: true })
  const child = spawn('open', ['-gjW', release], { timeout: 35000, stdio: 'inherit' })
  const [status] = await once(child, 'exit')
  assert.equal(status, 0)
  const state = JSON.parse(readFileSync(file, 'utf8'))
  console.log(mode, state)
  return state
}
try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  mkdirSync(app)
  mkdirSync(feed)
  mkdirSync(join(runtime, 'macos'), { recursive: true })
  const bin = execFileSync('which', ['nsh'], { encoding: 'utf8' }).trim()
  const host = resolve(dirname(bin), '../runtime/macos/nsh-macos-app')
  cpSync(host, join(runtime, 'macos/nsh-macos-app'))
  const nsh = (...args) =>
    execFileSync(bin, args, {
      cwd: app,
      env: { ...process.env, NSH_RUNTIME: runtime },
      stdio: ['ignore', 'ignore', 'inherit'],
    })
  for (const label of ['root', 'release', 'manifest']) nsh('keygen', key(label))
  nsh(
    'certify',
    '--root',
    key('root.secret'),
    '--key',
    key('release.pub'),
    '--apps',
    id,
    '-o',
    key('release.cert'),
  )
  for (const file of ['src', 'assets'])
    cpSync(join(import.meta.dirname, file), join(app, file), { recursive: true })
  const config = JSON.parse(readFileSync(join(import.meta.dirname, 'nsh.json'), 'utf8'))
  const pub = name => readFileSync(key(name + '.pub'), 'utf8').trim()
  const origin = 'http://127.0.0.1:' + server.address().port
  config.updater = {
    url: origin + '/latest.json',
    publicKey: pub('manifest'),
    packages: { roots: [pub('root')] },
  }
  function prepare(build) {
    writeFileSync(
      join(app, 'nsh.json'),
      JSON.stringify({ ...config, id, name, version: '1.0.' + build, build }),
    )
    writeFileSync(
      join(app, 'App.tsx'),
      `
      import {mount,View} from 'nsh'
      import {Application} from 'nsh/desktop'
      import {shellInfo,runningPackage} from 'nsh/updater'
      import {writeFile} from 'fs/promises'
      import process from 'process'
      import {createUpdates} from './src/Updates'
      mount(()=>{
        const updates=createUpdates()
        setTimeout(async()=>{
          const state={code:${build},shell:shellInfo().build,current:runningPackage()?.build??null}
          try{
            await updates.check()
            if(updates.state().phase==='available')await updates.download()
            Object.assign(state,updates.state())
          }finally{
            await writeFile(process.dataDir+'/result.json',JSON.stringify(state))
            setTimeout(()=>Application.quit(),250)
          }
        },200)
        return <View/>
      })
    `,
    )
  }
  prepare(1)
  nsh('package', '--target', 'macos', '--arch', 'arm64', '--sign', '-', '--out', join(home, 'package'))
  function publish(build) {
    prepare(build)
    nsh(
      'publish',
      '--key',
      key('release.secret'),
      '--cert',
      key('release.cert'),
      '-o',
      join(feed, 'next.nshpkg'),
    )
    nsh(
      'update-manifest',
      '--package',
      join(feed, 'next.nshpkg'),
      '--key',
      key('manifest.secret'),
      '-o',
      feed,
    )
  }
  publish(2)
  const invalid = await launch()
  assert.equal(invalid.phase, 'idle')
  assert.match(invalid.message, /无法验证/)
  mode = 'package'
  const tampered = await launch()
  assert.equal(tampered.phase, 'idle')
  assert.match(tampered.message, /下载或签名验证失败/)
  mode = 'valid'
  const good = await launch()
  assert.equal(good.phase, 'ready')
  assert.equal(good.current, null)
  assert.equal(good.update.build, 2)
  mode = 'restart'
  const restored = await launch()
  assert.deepEqual([restored.shell, restored.current, restored.code, restored.phase], [1, 2, 2, 'idle'])
  // Recreate the on-disk state of an interrupted trial using a real, verified build 3.
  mode = 'newer'
  publish(3)
  const newer = await launch()
  assert.deepEqual([newer.current, newer.phase, newer.update.build], [2, 'ready', 3])
  const dir = join(data, 'updates')
  assert.ok(existsSync(join(dir, 'current.nshpkg')))
  renameSync(join(dir, 'next.nshpkg'), join(dir, 'trying.nshpkg'))
  mode = 'recovery'
  publish(2)
  const recovered = await launch()
  assert.deepEqual([recovered.current, recovered.code, recovered.phase], [2, 2, 'idle'])
  assert.ok(!existsSync(join(dir, 'trying.nshpkg')))
  console.log(
    'OK signed OTA, altered metadata and package rejected, next launch, same-build suppression and interrupted trial recovery',
  )
} finally {
  server.close()
  rmSync(data, { force: true, recursive: true })
  rmSync(home, { force: true, recursive: true })
}
