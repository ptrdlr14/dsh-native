import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { pack, bundleFiles } from '../../kits/archive.mjs'

const root = fileURLToPath(new URL('.', import.meta.url))
const [directory, renderer] = process.argv.slice(2)
if (!directory) throw Error('Usage: pnpm robot:pack NEW_DIRECTORY [SIGNED.nshpkg]')
const out = resolve(directory)
mkdirSync(out)
const name = 'dsh-kit-lerobot'
const entry = join(root, 'factory.mjs')
const built = await build({
  configFile: false,
  root,
  logLevel: 'error',
  plugins: [
    {
      name: 'simulation-only',
      enforce: 'pre',
      resolveId(id) {
        if (id === 'serialport') return '\0disabled-port'
      },
      load(id) {
        if (id === '\0disabled-port')
          return 'export class SerialPort {constructor(){throw Error("Simulation only")}}'
      },
    },
  ],
  build: {
    write: false,
    ssr: entry,
    minify: false,
    rolldownOptions: {
      external: id => isBuiltin(id),
      output: { format: 'es', codeSplitting: false },
    },
  },
  ssr: { noExternal: true },
})
const chunks = built.output.filter(o => o.type === 'chunk')
if (
  chunks.length !== 1 ||
  chunks[0].imports.some(spec => !isBuiltin(spec)) ||
  chunks[0].dynamicImports.length
)
  throw Error('Expected a standalone simulation')
function emit(id, spec, filename, body, title) {
  const dir = join(out, id)
  mkdirSync(dir)
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify(
      {
        name: id,
        version: '1.0.0',
        type: 'module',
        description: title,
        engines: { dsh: '>=0.3.0-rc.4 <0.4.0' },
        dsh: { bundle: { patch: './cordis.patch.yml' }, native: { api: 1, ...spec } },
      },
      null,
      2,
    ),
  )
  for (const [path, contents] of Object.entries(bundleFiles({ name: id, dsh: { native: spec } })))
    writeFileSync(join(dir, path), contents)
  if (filename) writeFileSync(join(dir, filename), body)
  const result = pack(dir, join(out, id + '.tgz'))
  console.log(id, result.digest)
}
const requires = { [name]: '^1.0.0' }
const license = readFileSync(
  resolve(root, '../../../../node_modules/typescript/LICENSE.txt'),
  'utf8',
).replaceAll('\r', '')
if (!license.startsWith('Apache License') || !license.includes('END OF TERMS AND CONDITIONS'))
  throw Error('Missing Apache-2.0 license')
const banner =
  '// Bundled simulation using @lerobot/node 0.3.0 by Tim Pietrusky. Modified to exclude serial transport.\n/*\n' +
  license +
  '*/\n'
emit(
  name,
  {
    host: 'host.mjs',
    permissions: [
      'studio.read',
      'studio.write',
      'nsh.read',
      'nsh.write',
      'preview',
      'planner',
      'workflow',
    ],
  },
  'host.mjs',
  banner + chunks[0].code,
  'SO-100 软件模拟器',
)
emit(
  name + '-web',
  { web: 'web.mjs', permissions: ['web'], requires },
  'web.mjs',
  readFileSync(resolve(root, '../../../web-extensions/lerobot.mjs')),
  'Web 立体姿态',
)
emit(
  name + '-monitor',
  {
    workspace: {
      title: '机械臂观察台',
      panels: ['pose', 'frames'].map(id => ({
        source: 'plugin.lerobot.arm',
        view: 'plugin.lerobot.' + id,
      })),
    },
    permissions: ['studio.read', 'nsh.read'],
    requires,
  },
  null,
  null,
  '机械臂观察台',
)
if (renderer)
  emit(
    name + '-nsh',
    { nsh: 'renderer.nshpkg', permissions: ['nsh.renderer'], requires },
    'renderer.nshpkg',
    readFileSync(renderer),
    'NSH 立体姿态',
  )
