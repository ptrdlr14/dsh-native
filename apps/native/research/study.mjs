import { cpSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { spawnSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import assert from 'node:assert/strict'

export async function runStudy(home, here, interactive, { name, local, files, desktop = false }, steps) {
  const ticket = local.ticket ?? '__none__'
  const base = resolve(here, '../../../nsh')
  const dir = join(home, 'app')
  mkdirSync(dir)
  for (const file of ['nsh.json', desktop ? 'src' : 'src/ui', 'tsconfig.json', 'assets'])
    cpSync(join(base, file), join(dir, file), { recursive: true })
  const config = JSON.parse(readFileSync(join(dir, 'nsh.json'), 'utf8'))
  config.id = 'local.cordis.' + name
  config.name = 'Cordis ' + name
  if (!desktop) {
    delete config.capabilities.homeDir
    delete config.capabilities.fs
  } else delete config.capabilities.fs.write
  delete config.capabilities.clipboard
  writeFileSync(join(dir, 'nsh.json'), JSON.stringify(config))
  const copy = (source, to) => cpSync(source, join(dir, to))
  for (const file of ['numeric', 'board', 'studio-model', 'layout-tree', 'selection', 'flow'])
    copy(resolve(here, '../../semantic/' + file + '.mjs'), 'semantic/' + file + '.mjs')
  const lib = resolve(here, '../../../../packages/interaction/semantic-actions/lib/types')
  copy(join(lib, 'views.js'), 'semantic/views.mjs')
  for (const file of ['ports.js', 'read-values.js']) copy(join(lib, file), 'semantic/' + file)
  for (const [file, to] of Object.entries(files)) copy(join(here, file), to)
  copy(join(here, 'App.tsx'), 'App.tsx')
  writeFileSync(join(dir, 'local.mjs'), 'export default ' + JSON.stringify(local), {
    mode: 0o600,
  })
  writeFileSync(
    join(dir, 'tsconfig.json'),
    JSON.stringify({
      extends: './.nsh/tsconfig.json',
      compilerOptions: { allowJs: true, checkJs: false },
      include: ['**/*.ts', '**/*.tsx'],
    }),
  )
  const check = spawnSync('nsh', ['check'], { cwd: dir, encoding: 'utf8' })
  if (check.status !== 0)
    throw Error((check.stdout + check.stderr).replaceAll(ticket, '[local]').slice(0, 1400))
  if (interactive) {
    const child = spawn('nsh', ['run', 'App.tsx', '--target', 'macos', '--release'], {
      cwd: dir,
      stdio: 'inherit',
    })
    const stop = () => child.kill('SIGTERM')
    for (const name of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(name, stop)
    try {
      const [code, signal] = await once(child, 'exit')
      if (code !== 0 && !signal) throw Error('Native preview failed')
    } finally {
      for (const name of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.off(name, stop)
    }
    return
  }
  const out = process.env.NSH_EVIDENCE
  if (out) mkdirSync(out, { recursive: true })
  const child = spawn('nsh', ['test', 'App.tsx', '--target', 'macos', '--headless'], {
    cwd: dir,
    timeout: 55000,
  })
  let output = ''
  for (const stream of [child.stdout, child.stderr])
    stream.on('data', bytes => {
      output += bytes
    })
  const exited = once(child, 'exit')
  child.stdin.end(`
const out=${JSON.stringify(out)}
async function shot(key){if(out){await app.wait(330);await app.screenshot(out+'/${name}-'+key+'.png')}}
${steps}
`)
  const [status] = await exited
  console.log(output.replaceAll(ticket, '[local]').slice(-1200))
  assert.equal(status, 0)
}
