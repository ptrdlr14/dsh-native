import { execFileSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { devRoot, prepare, nsh, sign, spatial } from '../../extension-build.mjs'
const work = mkdtempSync(join(tmpdir(), 'cordis-packages-'))
const here = fileURLToPath(new URL('.', import.meta.url))
try {
  const root = devRoot(work)
  const { stage, config } = prepare(work, root + '.pub')
  const key = join(work, 'signing')
  const cert = key + '.cert'
  nsh('keygen', key)
  const id = config.id + '.lerobot'
  nsh('certify', '--root', root + '.secret', '--key', key + '.pub', '--apps', id, '-o', cert)
  const { extensions } = config
  writeFileSync(
    join(work, 'updater.json'),
    JSON.stringify({ id: config.id, version: '1.0.0', build: 1, extensions }),
  )
  const bad = join(work, 'bad')
  mkdirSync(bad)
  writeFileSync(
    join(bad, 'nsh.json'),
    JSON.stringify({ id, name: 'Failure', version: '1.0.0', build: 3 }),
  )
  writeFileSync(
    join(bad, 'App.tsx'),
    "export default function activate(){throw Error('intentional trial failure')}",
  )
  for (const [name, version] of [
    ['v1', 1],
    ['v2', 2],
    ['bad', 3],
    ['wrong', 4],
  ]) {
    const file = join(work, name + '.nshpkg')
    if (name === 'wrong')
      nsh(
        'publish',
        spatial,
        '--extension',
        '--host',
        'local.unrelated.desktop',
        '--api',
        '1.0',
        '--key',
        key + '.secret',
        '--cert',
        cert,
        '--build',
        '4',
        '-o',
        file,
      )
    else sign(stage, name === 'bad' ? bad : spatial, key + '.secret', cert, file, version)
    nsh('verify', file, '--root', root + '.pub')
  }
  execFileSync(
    'cargo',
    [
      'run',
      '--locked',
      '--manifest-path',
      join(here, 'Cargo.toml'),
      '--target-dir',
      resolve(here, '../../target/probes'),
      '--',
      work,
    ],
    { stdio: 'inherit', env: { ...process.env, CARGO_PROFILE_DEV_DEBUG: '0', CARGO_BUILD_JOBS: '3' } },
  )
} finally {
  rmSync(work, { recursive: true, force: true })
}
