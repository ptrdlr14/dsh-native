// Build a separate host directory. Private material never enters the app or its assets.
import { execFileSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const host = fileURLToPath(new URL('.', import.meta.url))
export const spatial = resolve(host, '../nsh-extensions/lerobot')
export const nsh = (...args) => execFileSync('nsh', args, { stdio: 'inherit' })
export function prepare(directory, rootKey) {
  const stage = join(directory, 'host')
  mkdirSync(stage)
  for (const file of ['App.tsx', 'src', 'assets', 'tsconfig.json'])
    cpSync(join(host, file), join(stage, file), { recursive: true })
  const config = JSON.parse(readFileSync(join(host, 'nsh.json'), 'utf8'))
  config.extensions = { api: '1.0', roots: [readFileSync(rootKey, 'utf8').trim()] }
  writeFileSync(join(stage, 'nsh.json'), JSON.stringify(config))
  return { stage, config }
}
export function sign(stage, source, key, cert, out, build) {
  nsh(
    'publish',
    source,
    '--extension',
    '--app',
    stage,
    '--key',
    key,
    '--cert',
    cert,
    '--build',
    String(build),
    '-o',
    out,
  )
}
export function devRoot(directory) {
  const root = join(directory, 'root')
  nsh('keygen', root)
  return root
}
if (import.meta.main) {
  const [source, key, cert, root, output, build] = process.argv.slice(2)
  if (!source || !key || !cert || !root || !output || !build || existsSync(output))
    throw Error(
      'Expected extension, signing key, certificate, trusted public key, new output directory, build',
    )
  const work = mkdtempSync(join(tmpdir(), 'nsh-bundle-'))
  try {
    const { stage } = prepare(work, root)
    const cache = join(host, 'target')
    mkdirSync(cache, { recursive: true })
    symlinkSync(cache, join(stage, 'target'), 'dir')
    const packages = join(stage, 'extensions')
    mkdirSync(packages)
    const out = join(packages, 'renderer.nshpkg')
    sign(stage, source, key, cert, out, build)
    nsh('verify', out, '--root', root)
    nsh(
      'package',
      stage,
      '--target',
      'macos',
      '--sign',
      '-',
      '--icon',
      resolve(host, '../desktop/resources/icon-macos.png'),
      '--out',
      output,
    )
    cpSync(out, join(output, 'renderer.nshpkg'))
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}
