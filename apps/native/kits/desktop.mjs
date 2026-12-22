import {
  readFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { resolveProfileDir } from '@deepseek-ai/dsh-app-boot'
import { schema, selection } from './manager.mjs'
import { inspect, readFile } from './archive.mjs'
import { nsh, prepare } from '../../nsh/extension-build.mjs'

const host = fileURLToPath(new URL('../../nsh/', import.meta.url))
export function buildDesktop(profile, home, root, output) {
  const dir = resolveProfileDir(profile, resolve(home ?? join(host, '../native/.state')))
  if (existsSync(output)) throw Error('Choose a new build directory')
  if (existsSync(join(dir, 'native-kits/pending.json'))) throw Error('Unfinished kit transaction')
  const state = readFileSync(join(dir, 'native-kits.json'), 'utf8')
  const saved = schema.parse(JSON.parse(state))
  const enabled = selection(dir)
  const { packages } = saved
  const work = mkdtempSync(join(tmpdir(), 'nsh-installed-'))
  try {
    try {
      const bin = execFileSync('mise', ['where', 'github:longbridge/nsh@0.10.1'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim()
      process.env.PATH = join(bin, 'bin') + ':' + process.env.PATH
    } catch {
      /* Use an installed CLI from PATH. */
    }
    const { stage } = prepare(work, root)
    const dest = join(stage, 'extensions')
    mkdirSync(dest)
    const included = []
    for (const [name, row] of Object.entries(packages)) {
      if (
        !(saved.version === 1 ? row.enabled : enabled.has(name)) ||
        !row.grants.includes('nsh.renderer')
      )
        continue
      const item = inspect(readFile(join(dir, 'native-kits', row.digest + '.tgz')))
      if (item.meta.name !== name || item.digest !== row.digest || !item.meta.dsh.native.nsh)
        throw Error('Invalid extension ' + name)
      const file = join(dest, name + '.nshpkg')
      writeFileSync(file, item.files.get('renderer.nshpkg'))
      nsh('verify', file, '--root', root)
      included.push(name)
    }
    if (!included.length) {
      const config = JSON.parse(readFileSync(join(stage, 'nsh.json')))
      delete config.extensions
      writeFileSync(join(stage, 'nsh.json'), JSON.stringify(config))
    }
    if (
      readFileSync(join(dir, 'native-kits.json'), 'utf8') !== state ||
      JSON.stringify([...enabled]) !== JSON.stringify([...selection(dir)])
    )
      throw Error('Selection changed, rebuild')
    const cache = join(host, 'target')
    mkdirSync(cache, { recursive: true })
    symlinkSync(cache, join(stage, 'target'), 'dir')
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
    return { output, included }
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}
