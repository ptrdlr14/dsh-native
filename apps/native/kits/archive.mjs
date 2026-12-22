import { createHash } from 'node:crypto'
import { lstatSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { create, list } from 'tar'
import semver from 'semver'
import { z } from 'zod'

export const packageName = z.string().regex(/^dsh-kit-[a-z][a-z0-9-]{0,54}$/)
export const permissions = z
  .array(
    z.enum([
      'studio.read',
      'studio.write',
      'nsh.read',
      'nsh.write',
      'preview',
      'planner',
      'workflow',
      'web',
      'nsh.renderer',
    ]),
  )
  .max(9)
  .refine(items => new Set(items).size === items.length, 'duplicate grant')
const version = z.string().refine(v => semver.valid(v) === v, 'invalid version')
const range = z
  .string()
  .min(1)
  .refine(v => !!semver.validRange(v), 'invalid version range')
const id = z.string().regex(/^plugin\.[a-z][a-z0-9.-]{0,87}$/)
const workspace = z
  .strictObject({
    title: z.string().min(1).max(60),
    panels: z
      .array(z.strictObject({ source: id, view: id }))
      .min(1)
      .max(12),
  })
  .refine(w => new Set(w.panels.map(p => p.view)).size === w.panels.length, 'duplicate panel')
const settings = z
  .strictObject({
    api: z.literal(1),
    host: z.literal('host.mjs').optional(),
    web: z.literal('web.mjs').optional(),
    nsh: z.literal('renderer.nshpkg').optional(),
    permissions,
    workspace: workspace.optional(),
    requires: z.record(packageName, range).optional(),
  })
  .refine(v => !!(v.host || v.web || v.nsh || v.workspace), 'empty package')
const manifest = z.strictObject({
  name: packageName,
  version,
  description: z.string().trim().min(1).max(220),
  type: z.literal('module'),
  engines: z.strictObject({ dsh: range }),
  dsh: z.strictObject({
    native: settings,
    bundle: z.strictObject({ patch: z.literal('./cordis.patch.yml') }),
  }),
})
const legacyPatch = '[]\n'
export function bundleFiles(meta) {
  const patch = JSON.stringify([{ insert: [{ id: meta.name, name: './entry.mjs' }] }], null, 2) + '\n'
  const entry = `// DSH Loader owns this plugin and its cleanup.
export const name = ${JSON.stringify(meta.name)}
export const inject = ${JSON.stringify(['nativeKits', 'semanticActions', 'semantic', ...Object.keys(meta.dsh.native.requires ?? {}).map(id => 'nativeBundle:' + id)])}
export async function apply(ctx) {
  await ctx.nativeKits.attach(ctx, name, import.meta.url, ${meta.dsh.native.host ? "digest => import('./host.mjs?release=' + digest)" : 'undefined'})
}
`
  return { 'cordis.patch.yml': patch, 'entry.mjs': entry }
}
const max = 16 * 1024 * 1024
const names = (meta, legacy = false) => [
  ...(legacy ? [] : ['entry.mjs']),
  'package.json',
  'cordis.patch.yml',
  ...['host', 'web', 'nsh'].map(k => meta.dsh.native[k]).filter(Boolean),
]
export function hash(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}
export function readFile(path) {
  const stat = lstatSync(path)
  if (!stat.isFile() || stat.size > max) throw Error('Expected a regular file of at most 16 MiB')
  return readFileSync(path)
}
export function validate(value) {
  const parsed = manifest.safeParse(value)
  if (!parsed.success)
    throw Error(
      'Invalid manifest: ' + parsed.error.issues.map(i => i.path.join('.') + ' ' + i.message).join(', '),
    )
  const info = parsed.data
  if (Object.hasOwn(info.dsh.native.requires ?? {}, info.name))
    throw Error('A package cannot require itself')
  if (info.dsh.native.permissions.includes('nsh.renderer') !== !!info.dsh.native.nsh)
    throw Error('NSH entry and nsh.renderer permission must be declared together')
  if (info.dsh.native.permissions.includes('web') !== !!info.dsh.native.web)
    throw Error('Web entry and web permission must be declared together')
  return info
}
export function inspect(bytes) {
  if (bytes.length > max) throw Error('Archive exceeds 16 MiB')
  const files = new Map()
  // Read only regular files, without extracting paths or evaluating author code.
  const reader = list({
    sync: true,
    strict: true,
    onReadEntry(file) {
      if (
        file.type !== 'File' ||
        !/^package\/(package\.json|cordis\.patch\.yml|entry\.mjs|host\.mjs|web\.mjs|renderer\.nshpkg)$/.test(
          file.path,
        )
      )
        throw Error('Unexpected archive entry')
      const name = file.path.slice(8)
      if (files.has(name)) throw Error('Duplicate archive entry')
      const parts = []
      files.set(name, parts)
      file.on('data', part => parts.push(part))
    },
  })
  reader.end(gunzipSync(bytes, { maxOutputLength: max }))
  const bodies = new Map([...files].map(([name, parts]) => [name, Buffer.concat(parts)]))
  const meta = validate(JSON.parse(bodies.get('package.json')?.toString() ?? 'null'))
  const legacy = bodies.get('cordis.patch.yml')?.toString() === legacyPatch
  const entries = names(meta, legacy)
  if (
    (!legacy &&
      Object.entries(bundleFiles(meta)).some(([path, text]) => bodies.get(path)?.toString() !== text)) ||
    entries.length !== bodies.size ||
    !entries.every(name => bodies.get(name)?.length)
  )
    throw Error('Archive does not match manifest')
  return { meta, files: bodies, digest: hash(bytes), legacy }
}
export function sourceFiles(dir) {
  const raw = JSON.parse(readFile(join(dir, 'package.json')))
  const meta = validate({ ...raw, dsh: { ...raw.dsh, bundle: { patch: './cordis.patch.yml' } } })
  const generated = bundleFiles(meta)
  return {
    meta,
    files: new Map(
      names(meta).map(name => [
        name,
        name === 'package.json'
          ? Buffer.from(JSON.stringify(meta))
          : Object.hasOwn(generated, name)
            ? Buffer.from(generated[name])
            : readFile(join(dir, name)),
      ]),
    ),
  }
}
export function pack(dir, dest) {
  const { meta, files } = sourceFiles(dir)
  const work = mkdtempSync(join(tmpdir(), 'dsh-kit-'))
  try {
    for (const [name, body] of files) writeFileSync(join(work, name), body)
    const file = join(work, 'kit.tgz')
    create(
      { sync: true, file, cwd: work, portable: true, noMtime: true, gzip: true, prefix: 'package' },
      names(meta),
    )
    const bytes = readFile(file)
    const { digest } = inspect(bytes)
    const output = dest ?? join(dir, meta.name + '-' + meta.version + '.tgz')
    writeFileSync(output, bytes, { flag: 'wx', mode: 0o600 })
    return { output, digest, meta }
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}
