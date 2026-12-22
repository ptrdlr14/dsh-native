import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { withFileLock } from '@deepseek-ai/dsh-atomic-write'
import { parseEntryYaml } from '@deepseek-ai/cordis-plugin-include'
import {
  boot,
  createRuntimeResolution,
  PluginPackages,
  readProfileManifest,
  initProfile,
  loadProfile,
  resolveProfileDir,
  readProfilePatches,
  getDshRuntimeVersion,
} from '@deepseek-ai/dsh-app-boot'
import { installChatCards } from './semantic/chat-cards.mjs'
import { CommandRuntime } from '@deepseek-ai/dsh-commands'
import { prepareKits } from './kits/manager.mjs'
import { SemanticRegistry } from './semantic/registry.mjs'
import { journal } from './journal.mjs'
import { NativeAdapters } from './server/dsh/adapters.ts'
import { installLocalController } from './server/dsh/local-package.ts'
import { HarnessConversation, HarnessTodos } from './server/dsh/session.ts'
import { InspectorService } from './src/plugins/inspector.ts'
import { fileURLToPath } from 'node:url'
const root = fileURLToPath(new URL('../../', import.meta.url))

// Only import server entries. No React client, CLI diagnostics root, or executable tools.
const ids = [
  'config-editor',
  'settings',
  'typert',
  'remote-access',
  'typert-gateway',
  'plugin-manager',
  'llm',
  'llm-pi-ai',
  'session',
  'session-data-persisted',
  'session-projection',
  'system-prompt',
  'tools',
  'tool-registry-native',
  'agent',
  'agent-loop',
  'tool-todo',
  'goal',
  'session-stats',
]
const entries = ['base', 'web-app'].flatMap(bundle =>
  parseEntryYaml(
    readFileSync(resolve(root, 'packages/bundle', bundle, 'cordis.patch.yml'), 'utf8'),
  ).flatMap(p => p.insert ?? []),
)
const roster = ids.map(id => {
  const matches = entries.filter(row => row.id === id)
  if (matches.length !== 1 || !matches[0].name.startsWith('@deepseek-ai/dsh-'))
    throw Error('Unexpected upstream entry ' + id)
  return [id, matches[0].name]
})
roster.push(
  ['plugin-market', '@deepseek-ai/dsh-plugin-market'],
  ['semantic-actions', '@deepseek-ai/dsh-semantic-actions'],
)
// Only these generated, globally readable operations are offered to the full
// workspace. Any profile with private preset configuration should omit read.
const presetMethods = '@deepseek-ai/dsh-agent-preset-registry#agentPresets/'
export function readPolicy(semanticReads = []) {
  const ids = [...new Set(semanticReads)]
  if (ids.some(id => typeof id !== 'string' || !/^(?:@[\w.-]+\/)?[\w.-]+#[\w$.-]+\/[\w$.-]+$/.test(id)))
    throw Error('Expected exact package#namespace/method for --semantic-read')
  const declared = new Set([...actionPolicy.reads, ...ids].map(id => id.split('#')[0]))
  return {
    ...actionPolicy,
    semanticReads: ids,
    builtinPackages: roster.map(([, pkg]) => pkg).filter(name => declared.has(name)),
  }
}

export const actionPolicy = {
  // Only the local fixture roster may be composed. Its document read requires
  // an interactive studio Peer, never a preview or an Agent planner.
  studioReads: [presetMethods + 'list', presetMethods + 'watch'],
  studioRelations: [presetMethods + 'read'],
  reads: [
    '@deepseek-ai/dsh-llm#llm/listConfigurableProviders',
    '@deepseek-ai/dsh-agent-preset-registry#agentPresets/list',
    '@deepseek-ai/dsh-agent-preset-registry#agentPresets/watch',
    '@deepseek-ai/dsh-agent-preset-registry#agentPresets/read',
  ],
}
const settings = {
  'tool-registry-native': { allow: ['todo_write', 'layout_catalog', 'layout_propose'] },
  'system-prompt': {
    personaPrefix:
      '你是简洁的中文助手。用户以 /todo 开头时使用 todo_write 记录清单，再根据工具结果回答。仅当本轮用户以 /compose 开头时，必须先调用 layout_catalog，根据最新返回的目录调用 layout_propose 一次，审批后仅简要报告真实结果。不要编造标识，不输出代码，不要在被拒绝或过期后重试。',
  },
  'tool-todo': { allowParallelInProgress: false },
  'plugin-market': {
    indexes: ['https://raw.githubusercontent.com/inowness/dsh-plugin-index/main/index.json'],
  },
}
export function routes(ctx) {
  const entry = ctx.configEditor.entries().find(e => e.options.id === 'llm-pi-ai')
  return Object.entries(entry?.options.config?.providers ?? {}).flatMap(([provider, p]) =>
    p.models.map(m => ({ provider, model: m.id })),
  )
}

// Keep the profile lease across the entire application lifetime. A second
// launch must fail before creating a root, touching config or opening sockets.
export async function startProfile(options, mount) {
  const name = options.name ?? process.env.DSH_NATIVE_PROFILE ?? 'native'
  const home = resolve(options.home ?? process.env.DSH_NATIVE_HOME ?? join(root, 'apps/native/.state'))
  const dir = resolveProfileDir(name, home)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const ready = Promise.withResolvers()
  const release = Promise.withResolvers()
  const lifetime = withFileLock(
    join(dir, '.native-host'),
    async () => {
      const ctx = await bootNativeProfile({
        name,
        home,
        dir,
        overlayPaths: options.overlayPaths ?? [],
        manage: options.manage,
        semanticReads: options.semanticReads ?? [],
        chatReads: options.chatReads ?? [],
        designReads: options.designReads ?? [],
        kitModules: options.kitModules,
        persist: options.persist ?? process.env.DSH_NATIVE_PERSIST === '1',
      })
      let app
      try {
        app = await mount(ctx)
      } catch (error) {
        await ctx.fiber.dispose()
        throw error
      }
      const shutdown = app.stop
      app.stop = () => {
        release.resolve()
        return lifetime
      }
      ready.resolve(app)
      await release.promise
      await shutdown()
    },
    { waitMs: 0 },
  )
  lifetime.catch(ready.reject)
  return ready.promise
}

async function bootNativeProfile({
  name,
  home,
  dir,
  overlayPaths,
  persist,
  manage,
  kitModules,
  semanticReads,
  chatReads,
  designReads,
}) {
  const file = join(dir, 'cordis.yml')
  const installAnchor = join(root, 'apps/cli/package.json')
  if (!existsSync(join(dir, 'package.json'))) {
    if (existsSync(join(dir, 'cordis.patch.yml')) || existsSync(file))
      throw Error('Incomplete Native profile')
    initProfile(dir, [])
    const rows = roster.map(([id]) => ({ id, name: 'cordis:' + id, config: settings[id] ?? {} }))
    writeFileSync(join(dir, 'cordis.patch.yml'), JSON.stringify([{ insert: rows }], null, 2) + '\n')
  }
  if (!existsSync(file)) writeFileSync(file, '[]\n', { flag: 'wx', mode: 0o600 })
  const profile = loadProfile('dsh', name, installAnchor, home)
  if (profile.skippedBundles.length)
    throw Error(
      'Cannot load Native profile bundle ' + profile.skippedBundles.map(b => b.packageName).join(', '),
    )
  const context = {
    name,
    dir,
    home,
    installAnchor,
    cwd: process.cwd(),
    patchPath: profile.patchPath,
    packageManager: {
      command: 'pnpm',
      args: [],
      env: { npm_config_ignore_scripts: 'true', npm_config_offline: 'true' },
    },
    startedBundles: profile.layers.map(layer => layer.packageName),
    overlayPaths: overlayPaths.map(path => resolve(path)),
    runtimeVersion: getDshRuntimeVersion(),
    telemetryDisabledEnv: '1',
  }
  const patches = readProfilePatches('dsh', context, profile)
  const extensions =
    manage ||
    existsSync(join(dir, 'native-kits.json')) ||
    existsSync(join(dir, 'native-kits/pending.json')) ||
    Object.keys(readProfileManifest('dsh', dir).dependencies ?? {}).some(id => id.startsWith('dsh-kit-'))
  const resolution =
    extensions || profile.layers.length || semanticReads.length
      ? await createRuntimeResolution({ installAnchor, home, profile })
      : undefined
  const ctx = await boot(
    'dsh-native',
    file,
    patches,
    async host => {
      host.provide('profileContext', context)
      if (resolution) await host.plugin(PluginPackages, { resolution })
      if (extensions) {
        host.plugin(CommandRuntime)
        host.plugin(SemanticRegistry, readPolicy(semanticReads))
        prepareKits(host, kitModules ?? new Map())
      }
      if (persist) {
        const storage = await import('@deepseek-ai/dsh-session-persistence-jsonl')
        await host.plugin(storage, { root: join(dir, 'sessions') })
      }
      await host.plugin(InspectorService)
      await host.plugin(NativeAdapters)
      await installLocalController(host)
      for (const [id, pkg] of roster) {
        const module = await import(pkg)
        host.loader.builtins[id] = module.default ?? module
      }
    },
    undefined,
    home,
  )
  try {
    for (const key of [
      'llm',
      'settings',
      'agents',
      'agentLoop',
      'tools',
      'goals',
      'pluginManager',
      'pluginMarket',
      'sessionProjections',
    ]) {
      if (!ctx.get(key)) throw Error('Missing Native profile service ' + key)
    }
    const selected = { route: routes(ctx)[0] }
    ctx.provide('nativeModels', selected)
    const history = persist ? journal(ctx) : undefined
    const cards = await installChatCards(ctx, chatReads, designReads)
    await ctx.plugin(HarnessConversation, { model: '', route: () => selected.route, history, cards })
    if (history) await ctx.conversation.restore(history.saved)
    await ctx.plugin(HarnessTodos)
    if (manage) {
      if (!ctx.loader.internal)
        throw Error('Live management requires --expose-internals. Use pnpm native or pnpm native:kit.')
      const { default: Timer } = await import('@deepseek-ai/cordis-plugin-timer')
      const { default: Hmr } = await import('@deepseek-ai/dsh-hmr')
      // Root Include and all application services have settled before installing the profile watcher.
      ctx.provide('appReady', {
        onReady(listener) {
          listener()
          return () => {}
        },
      })
      if (!ctx.get('timer')) await ctx.plugin(Timer)
      await ctx.plugin(Hmr, { root: [], ignored: [], debounce: 100 })
    }
    return ctx
  } catch (error) {
    await ctx.fiber.dispose()
    throw error
  }
}
