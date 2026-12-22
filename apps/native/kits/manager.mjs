import { existsSync, mkdirSync, realpathSync, rmSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import semver from 'semver'
import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { readProfileManifest, evaluatePluginCompatibility } from '@deepseek-ai/dsh-app-boot'
import { FiberState } from '@deepseek-ai/cordis'
import { writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import {
  ControlLease,
  OperationSlot,
  SampleSeries,
  publishSemantic,
} from '@deepseek-ai/dsh-semantic-actions/runtime'
import { hash, inspect, packageName, permissions, readFile, pack } from './archive.mjs'

const api = Object.freeze({ publishSemantic, ControlLease, OperationSlot, SampleSeries })
const digest = z.string().regex(/^[a-f0-9]{64}$/)
const release = z.strictObject({ digest, grants: permissions })
const record = release.extend({ previous: release.optional() })
const legacySchema = z.strictObject({
  version: z.literal(1),
  packages: z.record(packageName, record.extend({ enabled: z.boolean() })),
})
const currentSchema = z.strictObject({ version: z.literal(2), packages: z.record(packageName, record) })
export const schema = z.discriminatedUnion('version', [legacySchema, currentSchema])
export function selection(dir) {
  return new Set(readProfileManifest('dsh', dir).dsh?.profile?.bundles ?? [])
}
export const changeRequest = z.strictObject({
  operation: z.enum(['list', 'install', 'upgrade', 'enable', 'disable', 'grant', 'remove', 'rollback']),
  name: packageName.optional(),
  file: z.string().min(1).optional(),
  digest: digest.optional(),
  grants: permissions.optional(),
})
const selected = ({ digest, grants }) => ({ digest, grants })
const reject = message => {
  throw Error(message)
}
const validate = (condition, message) => {
  if (!condition) reject(message)
}
function admitted(kit, grants) {
  const clients = {}
  for (const [role, tokens] of Object.entries(kit.clients ?? {})) {
    validate(['studio', 'nsh', 'preview', 'planner', 'workflow'].includes(role), 'Unknown audience')
    clients[role] = tokens.filter(token => {
      validate(kit.extensions.includes(token), 'Unknown declaration')
      if (role === 'studio' || role === 'nsh')
        return grants.includes(role + (token.invoke ? '.write' : '.read'))
      return grants.includes(role) && (role === 'workflow' || !!token.read)
    })
  }
  return clients
}

export function prepareKits(ctx, renderers) {
  const kits = createManager(ctx, renderers)
  ctx.provide('nativeKits', kits)
  ctx.effect(() => () => kits.stop())
}
function createManager(ctx, renderers) {
  const { dir, runtimeVersion } = ctx.profileContext
  const store = join(dir, 'native-kits')
  const path = join(dir, 'native-kits.json')
  const pending = join(store, 'pending.json')
  const archive = id => join(store, digest.parse(id) + '.tgz')
  const installed = name => join(dir, 'node_modules', packageName.parse(name))
  const active = new Map(),
    errors = new Map(),
    listeners = new Set()
  const saved = existsSync(path)
    ? schema.parse(JSON.parse(readFile(path)))
    : { version: 2, packages: {} }
  const legacy = saved.version === 1
  let records = saved.packages,
    candidate,
    booting = true,
    closing = false,
    busy = false,
    work
  let summary = []
  function refreshSummary() {
    summary = list().map(row => ({
      id: row.name,
      version: row.version,
      loaded: row.active,
      kit: true,
      enabled: row.enabled,
      failed: !!row.problem,
    }))
    ctx.get('semantic')?.invalidate()
  }
  const write = (path, value) =>
    writeFileAtomic(path, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 })
  const cached = (name, id) => {
    const bytes = readFile(archive(id))
    validate(hash(bytes) === id, 'Archive integrity mismatch')
    const item = inspect(bytes)
    validate(item.meta.name === name, 'Package identity mismatch')
    return item
  }
  const info = name => cached(name, records[name].digest)
  // The Loader imports the entry before apply. Check managed bootstrap files before mounting the tree.
  if (!legacy) {
    const interrupted = existsSync(pending) ? JSON.parse(readFile(pending)).name : undefined
    for (const name of selection(dir)) {
      if (!records[name] || name === interrupted) continue
      const item = info(name)
      for (const file of ['entry.mjs', 'cordis.patch.yml']) {
        validate(
          readFile(join(installed(name), file)).equals(item.files.get(file)),
          'Unverified bootstrap file for ' + name + ': ' + file,
        )
      }
    }
  }
  function verify(name, item) {
    for (const [file, body] of item.files) {
      const actual = readFile(join(installed(name), file))
      validate(
        file === 'package.json'
          ? isDeepStrictEqual(JSON.parse(actual), JSON.parse(body))
          : actual.equals(body),
        'Installed file changed: ' + file,
      )
    }
  }
  function notify() {
    for (const callback of listeners) {
      try {
        callback([...renderers.keys()])
      } catch {
        listeners.delete(callback)
      }
    }
  }
  function validateGrants(item, grants) {
    const allowed = item.meta.dsh.native.permissions
    validate(
      grants.every(g => allowed.includes(g)),
      'Undeclared permission',
    )
    for (const role of ['studio', 'nsh'])
      validate(
        !grants.includes(role + '.write') || grants.includes(role + '.read'),
        'Write requires read',
      )
  }
  function dependencies(name, item) {
    for (const [dep, range] of Object.entries(item.meta.dsh.native.requires ?? {})) {
      const provider = active.get(dep)
      validate(
        provider && semver.satisfies(provider.meta.version, range, { includePrerelease: true }),
        name + ' requires active ' + dep + ' ' + range,
      )
    }
  }
  function dependents(name) {
    return [...active]
      .filter(([, v]) => Object.hasOwn(v.meta.dsh.native.requires ?? {}, name))
      .map(([id]) => id)
  }
  function updateGrants(name, grants) {
    const entry = active.get(name)
    const clients = admitted(entry.kit, grants)
    if (entry.admission) entry.admission.replace(clients)
    else entry.admission = entry.owner.semantic.admit(entry.kit.extensions, clients)
    const url = '/semantic/studio/kit-' + entry.digest + '.mjs'
    if (grants.includes('web') && entry.web) renderers.set(url, entry.web)
    else renderers.delete(url)
    notify()
  }
  // A bundle installed directly by DSH may contribute, but starts with no client grants.
  function direct(name, save = false) {
    const work = mkdtempSync(join(tmpdir(), 'dsh-approval-'))
    try {
      const { output } = pack(installed(name), join(work, 'local.tgz'))
      const bytes = readFile(output),
        item = inspect(bytes)
      validate(item.meta.name === name, 'Bundle identity mismatch')
      verify(name, item)
      if (save) return { item, bytes }
      return item
    } finally {
      rmSync(work, { recursive: true, force: true })
    }
  }
  async function attach(owner, name, url, load) {
    // Called by the real Loader row. Only a verified release receives its recorded grants.
    const pendingRelease = candidate?.name === name ? candidate : undefined
    packageName.parse(name)
    const row = pendingRelease ?? records[name]
    if (booting && existsSync(pending) && JSON.parse(readFile(pending)).name === name) return
    try {
      const item = row ? cached(name, row.digest) : direct(name)
      if (!item.legacy)
        validate(
          url.split('?')[0] === pathToFileURL(realpathSync(join(installed(name), 'entry.mjs'))).href,
          'Wrong bundle entry',
        )
      verify(name, item)
      await activate(owner, name, item, pendingRelease ? [] : (row?.grants ?? []), load)
    } catch (error) {
      errors.set(name, error.message)
      if (!booting) throw error
    }
  }
  async function activate(owner, name, item, grants, load) {
    validate(!closing, 'Host is stopping')
    validate(!evaluatePluginCompatibility(item.meta, {}, runtimeVersion), 'Incompatible DSH version')
    validateGrants(item, grants)
    if (!item.legacy) dependencies(name, item)
    const spec = item.meta.dsh.native
    const module = spec.host
      ? item.legacy
        ? await import(pathToFileURL(realpathSync(join(installed(name), spec.host))).href)
        : await load(item.digest)
      : undefined
    let kit = module ? await module.createExtension(api) : { extensions: [], clients: {} }
    let layout
    if (spec.workspace) {
      layout = {
        id: 'plugin.' + name + '.workspace',
        version: 1,
        protocol: 1,
        title: spec.workspace.title,
        contract: { implements: ['workspace.v1'], workspace: spec.workspace },
        visible: () => true,
        read: () => spec.workspace,
      }
      const clients = { ...kit.clients }
      for (const role of ['studio', 'nsh']) clients[role] = [...(clients[role] ?? []), layout]
      kit = { ...kit, extensions: [...kit.extensions, layout], clients }
    }
    const ids = new Set()
    for (const token of kit.extensions) {
      const id = token.id + '@' + token.version
      validate(
        !ids.has(id) && ![...active.values()].some(entry => entry.ids.has(id)),
        'Duplicate contribution ' + id,
      )
      ids.add(id)
    }
    if (layout) publishSemantic(owner, layout)
    if (kit.plugin) {
      const provider = await owner.plugin(kit.plugin)
      validate(provider.state === FiberState.ACTIVE, 'Provider dependencies unavailable')
    }
    validate(!active.has(name), 'Duplicate active bundle')
    const entry = {
      owner,
      ids,
      kit,
      meta: item.meta,
      digest: item.digest,
      web: item.files.get('web.mjs'),
    }
    owner.effect(() => {
      active.set(name, entry)
      return () => {
        if (active.get(name) !== entry) return
        active.delete(name)
        renderers.delete('/semantic/studio/kit-' + entry.digest + '.mjs')
        notify()
      }
    })
    updateGrants(name, grants)
    if (!item.legacy) owner.provide('nativeBundle:' + name, { version: item.meta.version })
    errors.delete(name)
  }
  async function select(name, enabled, item) {
    if (enabled) {
      dependencies(name, item)
      candidate = { name, digest: item.digest }
    }
    try {
      checked(await ctx.pluginManager.setBundleEnabled(name, enabled))
      if (enabled && !active.has(name))
        throw Error(errors.get(name) ?? 'Loader did not activate ' + name)
      if (!enabled && active.has(name)) throw Error('Loader did not stop ' + name)
    } catch (error) {
      if (enabled && selection(dir).has(name))
        checked(await ctx.pluginManager.setBundleEnabled(name, false))
      throw Error(errors.get(name) ?? error.message, { cause: error })
    } finally {
      candidate = undefined
    }
  }
  function checked(result) {
    if (result.application !== 'applied')
      reject(
        'PluginManager ' +
          (result.error?.code ?? result.restartReason ?? result.application) +
          ' ' +
          (result.packageResult?.kind ?? ''),
      )
  }
  async function stage(name, item) {
    const { version } = item.meta
    checked(
      await ctx.pluginManager.installBundle(archive(item.digest), {
        enabled: false,
        saveExact: true,
        expected: { name, version },
      }),
    )
    verify(name, item)
  }
  async function unstage(name) {
    const [bundle] = await ctx.pluginManager.listBundles({ names: [name] })
    if (!bundle?.installed) return
    if (bundle.enabled) await select(name, false)
    checked(await ctx.pluginManager.removeBundle(name))
  }
  async function commit(next) {
    const state = currentSchema.parse({ version: 2, packages: next })
    await write(path, state)
    records = state.packages
  }
  async function recover(name, enabled) {
    const previous = records[name]
    await unstage(name)
    if (previous) {
      const item = info(name)
      await stage(name, item)
      if (enabled) {
        await select(name, true, item)
        updateGrants(name, previous.grants)
      }
    }
    rmSync(pending, { force: true })
  }
  async function ready() {
    if (legacy) {
      // Compatibility for empty patches only. Never write an old profile's selection.
      for (const [name, row] of Object.entries(records))
        if (row.enabled) {
          try {
            await ctx.plugin({
              name: 'legacy-' + name,
              inject: ['semantic', 'semanticActions'],
              apply: owner => attach(owner, name, ''),
            })
          } catch (error) {
            errors.set(name, error.message)
          }
        }
    }
    booting = false
    if (existsSync(pending)) {
      validate(
        !legacy && ctx.get('hmr'),
        'Interrupted installation. Recover with pnpm native:kit list --profile ' +
          ctx.profileContext.name,
      )
      const { name, enabled } = z
        .strictObject({ name: packageName, enabled: z.boolean().optional() })
        .parse(JSON.parse(readFile(pending)))
      await recover(name, enabled ?? selection(dir).has(name))
    }
    ctx.on('app-boot/config-reload', () => {
      if (!busy) refreshSummary()
    })
    ctx.on('plugin-manager/changed', ({ reason }) => {
      if (busy || closing) return
      if (reason === 'remove' && !legacy) {
        // Direct DSH removal must retire grants too. No reinstall inherits them, even for identical bytes.
        const deps = readProfileManifest('dsh', dir).dependencies ?? {}
        const removed = Object.keys(records).filter(name => !Object.hasOwn(deps, name))
        if (removed.length) {
          const next = { ...records }
          for (const name of removed) delete next[name]
          records = next
          busy = true
          work = commit(next)
            .catch(error => {
              ctx.logger.error(error)
            })
            .finally(() => {
              busy = false
            })
        }
      }
      refreshSummary()
    })
    refreshSummary()
  }
  function list() {
    const enabled = selection(dir)
    const deps = readProfileManifest('dsh', dir).dependencies ?? {}
    const rows = Object.entries(records).filter(([name]) => Object.hasOwn(deps, name) || legacy)
    for (const [name, entry] of active)
      if (!records[name]) rows.push([name, { digest: entry.digest, grants: [] }])
    return rows.map(([name, row]) => {
      let meta,
        problem = errors.get(name)
      try {
        if (records[name]) {
          const item = info(name)
          meta = item.meta
          verify(name, item)
        } else meta = active.get(name)?.meta
      } catch (error) {
        problem = error.message
      }
      return {
        name,
        version: meta?.version,
        active: active.has(name),
        ...row,
        enabled: legacy ? row.enabled : enabled.has(name),
        problem,
        permissions: meta?.dsh.native.permissions,
        requires: meta?.dsh.native.requires ?? {},
        contributions: [...(active.get(name)?.ids ?? [])],
      }
    })
  }
  async function apply(raw) {
    const { operation: op, file, name: target, digest: expected, grants } = changeRequest.parse(raw)
    if (op === 'list') return list()
    validate(!legacy, 'Legacy profile is read-only. Run native:kit migrate into a new profile.')
    validate(ctx.get('hmr'), 'Profile management requires HMR')
    validate(!existsSync(pending), 'Unfinished package operation. Restart this profile for recovery.')
    const installing = op === 'install' || op === 'upgrade'
    const bytes = installing && file ? readFile(file) : undefined
    if (installing) validate(bytes && hash(bytes) === expected, 'Missing or mismatched archive digest')
    const item = bytes ? inspect(bytes) : undefined
    const name = packageName.parse(item?.meta.name ?? target)
    if (!records[name] && op === 'grant' && grants) {
      const [bundle] = await ctx.pluginManager.listBundles({ names: [name] })
      validate(bundle?.installed && bundle.enabled && active.has(name), 'Enable the DSH bundle first')
      const { item: directItem, bytes: body } = direct(name, true)
      validate(directItem.digest === active.get(name).digest, 'Package changed during review')
      validateGrants(directItem, grants)
      await writeFileAtomic(archive(directItem.digest), body, { mode: 0o600, dirMode: 0o700 })
      await commit({ ...records, [name]: { digest: directItem.digest, grants } })
      updateGrants(name, grants)
      return list()
    }
    const prior = records[name]
    const wasEnabled = selection(dir).has(name)
    validate(!item?.legacy, 'Repack the legacy archive before installing it')
    validate(op === 'install' ? !prior : !!prior, prior ? 'Already installed' : 'Not installed')
    if (op === 'install') {
      validate(Object.keys(records).length < 64, 'Too many packages')
      const [existing] = await ctx.pluginManager.listBundles({ names: [name] })
      validate(!existing?.installed && !existsSync(installed(name)), 'Package name is already in use')
    }
    if (['disable', 'remove', 'rollback', 'upgrade'].includes(op)) {
      const used = dependents(name)
      validate(!used.length, 'Required by ' + used.join(', '))
    }
    const next = { ...records }
    if (['enable', 'disable', 'grant'].includes(op)) {
      const current = info(name)
      const enabled = op === 'enable' || (op === 'grant' && wasEnabled)
      const allowed = grants ?? prior.grants
      validateGrants(current, allowed)
      if (op === 'grant') validate(grants, 'Select permissions')
      const running = active.has(name)
      try {
        if (!enabled && wasEnabled) await select(name, false)
        else if (running)
          updateGrants(
            name,
            prior.grants.filter(g => allowed.includes(g)),
          )
        else if (enabled) await select(name, true, current)
        if (grants) {
          next[name] = { ...prior, grants: allowed }
          await commit(next)
        }
        errors.delete(name)
      } catch (error) {
        if (!wasEnabled && selection(dir).has(name)) await select(name, false)
        if (wasEnabled && !selection(dir).has(name)) await select(name, true, current)
        if (active.has(name)) updateGrants(name, prior.grants)
        throw error
      }
      if (enabled) updateGrants(name, allowed)
      return list()
    }
    if (op === 'rollback') validate(prior.previous, 'No previous release')
    const replacement = item ?? (op === 'rollback' ? cached(name, prior.previous.digest) : undefined)
    if (replacement) {
      validate(
        !evaluatePluginCompatibility(replacement.meta, {}, runtimeVersion),
        'Incompatible DSH version',
      )
      if (op === 'upgrade')
        validate(
          semver.gt(replacement.meta.version, info(name).meta.version),
          'Upgrade needs a newer version',
        )
      const allowed =
        op === 'rollback'
          ? prior.grants.filter(g => prior.previous.grants.includes(g))
          : (grants ?? prior?.grants ?? [])
      validateGrants(replacement, allowed)
      if (wasEnabled) dependencies(name, replacement)
      next[name] = {
        digest: replacement.digest,
        grants: allowed,
        ...(prior ? { previous: selected(prior) } : {}),
      }
      mkdirSync(store, { recursive: true, mode: 0o700 })
      if (bytes) await writeFileAtomic(archive(replacement.digest), bytes, { mode: 0o600 })
    } else delete next[name]
    await write(pending, { name, enabled: wasEnabled })
    try {
      if (prior) await unstage(name)
      if (replacement) {
        await stage(name, replacement)
        if (wasEnabled) await select(name, true, replacement)
      }
      await commit(next)
    } catch (error) {
      try {
        await recover(name, wasEnabled)
        if (
          replacement &&
          replacement.digest !== prior?.digest &&
          replacement.digest !== prior?.previous?.digest
        )
          rmSync(archive(replacement.digest), { force: true })
      } catch (restoreError) {
        errors.set(name, restoreError.message)
        throw Error('Recovery failed: ' + restoreError.message, { cause: error })
      }
      throw error
    }
    rmSync(pending, { force: true })
    if (next[name] && wasEnabled) updateGrants(name, next[name].grants)
    errors.delete(name)
    for (const id of [prior?.digest, prior?.previous?.digest])
      if (id && id !== next[name]?.digest && id !== next[name]?.previous?.digest)
        rmSync(archive(id), { force: true })
    return list()
  }
  return {
    attach,
    ready,
    summary: () => summary,
    subscribe(fn) {
      listeners.add(fn)
      fn([...renderers.keys()])
      return () => listeners.delete(fn)
    },
    async change(input) {
      if (busy || closing) throw Error('Package manager busy')
      busy = true
      try {
        work = apply(input)
        return await work
      } finally {
        busy = false
        if (!closing && input?.operation !== 'list') refreshSummary()
      }
    },
    async settled() {
      await work
    },
    async stop() {
      closing = true
      await work?.catch(() => {})
      listeners.clear()
      renderers.clear()
    },
  }
}
