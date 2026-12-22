import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { homedir } from 'node:os'
import { parseArgs } from 'node:util'
import { inspect, readFile, pack } from './archive.mjs'
import { invokeManagement } from './projection.mjs'
import { init } from './scaffold.mjs'
import { connectSemantic } from '../semantic-client.mjs'

const usage = `pnpm native:kit <operation> [target] [options]
  init DIR                       Create an external project named dsh-kit-*
  check DIR                      Validate source and syntax without loading author code
  pack DIR [--out FILE]          Package only declared, self-contained entries
  inspect FILE                   Read metadata and SHA-256 without executing code
  install FILE | upgrade FILE    --sha256 HASH or --trust-local
  bundles | search [TEXT]        Query DSH PluginManager or the configured market
  list | enable NAME | disable NAME | grant NAME | rollback NAME | remove NAME
  migrate OLD --profile NEW      Copy legacy packages into a fresh DSH profile
  build-nsh --root ROOT.pub --out NEW_DIRECTORY
  --grant studio.read,studio.write,nsh.read,nsh.write,web   (or none)
  --profile NAME [--home DIR]    Stopped Native profile
  --port PORT                    Live host started with --manage
Installation stages files only. Enabling executes trusted host code with process privileges.`

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      profile: { type: 'string' },
      home: { type: 'string' },
      port: { type: 'string' },
      grant: { type: 'string' },
      sha256: { type: 'string' },
      'trust-local': { type: 'boolean' },
      out: { type: 'string' },
      root: { type: 'string' },
      help: { type: 'boolean' },
    },
  })
  const [operation, target] = positionals
  if (!operation || values.help) return usage
  if (positionals.length > 2) throw Error(usage)
  if (operation === 'init' && target) return init(resolve(target))
  if (operation === 'check' && target) {
    const { check } = await import('./check.mjs')
    return check(resolve(target))
  }
  if (operation === 'pack' && target) return pack(resolve(target), values.out && resolve(values.out))
  if (operation === 'inspect' && target) {
    const { digest, meta } = inspect(readFile(resolve(target)))
    return { digest, meta }
  }
  if (values.port && (values.profile || values.home)) throw Error('Choose --port or --profile')
  if (!values.port && !values.profile) throw Error('Select --profile NAME or --port PORT')
  const home = values.home ? resolve(values.home) : process.env.DSH_NATIVE_HOME
  if (operation === 'migrate') {
    if (!target || !values.profile || values.port) throw Error(usage)
    const { migrate } = await import('./migrate.mjs')
    return migrate(target, values.profile, home)
  }
  if (operation === 'build-nsh') {
    if (!values.profile || !values.root || !values.out) throw Error(usage)
    const { buildDesktop } = await import('./desktop.mjs')
    return buildDesktop(values.profile, home, resolve(values.root), resolve(values.out))
  }
  const query = operation === 'search' || operation === 'bundles'
  if (
    !query &&
    (!['install', 'upgrade', 'enable', 'disable', 'remove', 'rollback', 'list', 'grant'].includes(
      operation,
    ) ||
      (operation === 'list' ? !!target : !target))
  )
    throw Error(usage)
  const change = { operation }
  if (values.grant !== undefined) {
    if (!['grant', 'enable', 'install', 'upgrade'].includes(operation)) throw Error(usage)
    change.grants = values.grant === 'none' ? [] : values.grant.split(',')
  }
  if (operation === 'install' || operation === 'upgrade') {
    change.file = resolve(target)
    const { digest } = inspect(readFile(change.file))
    if (values.sha256 !== undefined ? values.sha256 !== digest : !values['trust-local'])
      throw Error('Review this local package first. Expected --sha256 ' + digest)
    change.digest = digest
  } else if (target) change.name = target
  const method = query ? operation : 'change'
  const input = query ? (operation === 'search' ? { query: target ?? '' } : {}) : change
  if (values.port) {
    const port = Number(values.port)
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid port')
    const file = join(homedir(), '.cache', 'cordis-ui-native', 'semantic-' + port + '-kits')
    if (!existsSync(file))
      throw Error(
        'No local management credential. Start the target Native host with --manage and check --port.',
      )
    const client = await connectSemantic({
      port,
      token: readFileSync(file, 'utf8').trim(),
      expectedRole: 'kits',
    })
    try {
      const result = await invokeManagement(client, method, input)
      if (!result.ok) throw Error(result.error)
      return result.data
    } finally {
      client.close()
    }
  }
  const { createNative } = await import('../main.mjs')
  const app = await createNative({ home, name: values.profile, manage: true })
  try {
    const { managementGrant } = await import('./projection.mjs')
    const peer = app.ctx.semantic.connect(managementGrant, () => {})
    try {
      const result = await invokeManagement(
        { request: (op, args) => peer.request({ op, ...args }) },
        method,
        input,
      )
      if (!result.ok) throw Error(result.error)
      return result.data
    } finally {
      peer.close()
    }
  } finally {
    await app.stop()
  }
}
try {
  const result = await main()
  console.log(typeof result === 'string' ? result : JSON.stringify(result, null, 2))
} catch (error) {
  console.error(
    'native:kit:',
    error.code === 'FILE_LOCK_TIMEOUT'
      ? 'Profile already running. Use --port with a --manage host.'
      : error.message,
  )
  process.exitCode = 1
}
