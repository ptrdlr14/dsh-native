import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir, homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { out: { type: 'string' }, notes: { type: 'string' }, 'attach-draft': { type: 'boolean' } },
})
const [version, number] = positionals
if (
  positionals.length !== 2 ||
  !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version) ||
  !/^[1-9]\d*$/.test(number) ||
  !Number.isSafeInteger(Number(number))
) {
  throw Error('Expected VERSION BUILD [--out DIRECTORY] [--notes FILE] [--attach-draft]')
}
if (!execFileSync('nsh', ['--version'], { encoding: 'utf8' }).startsWith('nsh 0.10.1 '))
  throw Error('Use NSH 0.10.1 for the installed client runtime')
const here = import.meta.dirname
const keys = resolve(
  process.env.DSH_NSH_SIGNING_DIR || join(homedir(), '.local/share/dsh-native/nsh-signing'),
)
const config = JSON.parse(readFileSync(join(here, 'nsh.json'), 'utf8'))
const { github: repo, publicKey, packages } = config.updater
const tag = 'nsh-v' + version
const readKey = key => readFileSync(join(keys, key + '.pub'), 'utf8').trim()
if (!packages.roots.includes(readKey('root')) || publicKey !== readKey('update'))
  throw Error('Signing keys do not match the installed app')
const build = Number(number)
if (build < config.build) throw Error('Build is older than the bundled app')
const destination = resolve(values.out || join(here, 'dist', 'ota', version + '-' + number))
if (existsSync(destination)) throw Error('Use an unused output directory')
const filename = 'Cordis-Desktop-' + version + '-' + number + '.nshpkg'
const payload = [filename, 'latest.json', 'latest.json.sig']
function verifyDraft() {
  const git = (...args) => execFileSync('git', args, { cwd: here, encoding: 'utf8' }).trim()
  const draft = JSON.parse(
    execFileSync(
      'gh',
      ['release', 'view', tag, '--repo', repo, '--json', 'isDraft,targetCommitish,assets'],
      { encoding: 'utf8' },
    ),
  )
  const names = draft.assets.map(a => a.name)
  if (
    !draft.isDraft ||
    git('status', '--porcelain') ||
    draft.targetCommitish !== git('rev-parse', 'HEAD') ||
    !names.includes('Cordis-Desktop-' + version + '-' + number + '-macos-arm64.zip') ||
    !names.includes('Cordis-Desktop-macos-arm64.dmg') ||
    names.some(n => n.startsWith('latest.json') || n.endsWith('.nshpkg'))
  )
    throw Error('Expected a clean checkout of the matching DMG draft without an OTA package')
}
if (values['attach-draft']) verifyDraft()
const temp = mkdtempSync(join(tmpdir(), 'cordis-sign-'))
try {
  const app = join(temp, 'app'),
    out = join(temp, 'signed')
  mkdirSync(app)
  mkdirSync(out)
  for (const item of ['App.tsx', 'src', 'assets', 'tsconfig.json'])
    cpSync(join(here, item), join(app, item), { recursive: true })
  cpSync(
    join(here, '../../packages/interaction/semantic-actions/src/read-values.ts'),
    join(app, 'src/read-values.ts'),
  )
  writeFileSync(join(app, 'nsh.json'), JSON.stringify({ ...config, version, build }))
  const nsh = (...args) => execFileSync('nsh', args, { cwd: app, stdio: 'inherit' })
  const file = join(out, filename)
  nsh('check')
  nsh(
    'publish',
    '--source-map',
    'none',
    '--key',
    join(keys, 'release.secret'),
    '--cert',
    join(keys, 'release.cert'),
    '-o',
    file,
  )
  nsh('verify', file, '--root', join(keys, 'root.pub'))
  nsh(
    'update-manifest',
    '--package',
    file,
    '--key',
    join(keys, 'update.secret'),
    '--base-url',
    'https://github.com/' + repo + '/releases/download/' + tag,
    ...(values.notes ? ['--notes', resolve(values.notes)] : []),
    '-o',
    out,
  )
  const feed = JSON.parse(readFileSync(join(out, 'latest.json'), 'utf8'))
  if (
    feed.id !== config.id ||
    feed.version !== version ||
    feed.package.build !== build ||
    feed.package.url !== 'https://github.com/' + repo + '/releases/download/' + tag + '/' + filename
  )
    throw Error('Unexpected OTA manifest')
  mkdirSync(destination, { recursive: true })
  for (const name of payload) cpSync(join(out, name), join(destination, name))
  console.log('Signed package and manifest:', destination)
  if (values['attach-draft']) {
    verifyDraft()
    execFileSync(
      'gh',
      ['release', 'upload', tag, '--repo', repo, ...payload.map(name => join(destination, name))],
      { stdio: 'inherit' },
    )
  }
} finally {
  rmSync(temp, { recursive: true, force: true })
}
