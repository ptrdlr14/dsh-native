import { prepareRead } from './semantic/read-plan.mjs'
import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import { createServer, build } from 'vite'
import { Context } from '@deepseek-ai/cordis'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { startHost } from './server/host.ts'
import { mount } from './mount.mjs'
import { readPolicy, startProfile } from './profile.mjs'
import * as plugins from './plugins.mjs'
import { sidebar, settings, automation } from './workbench.mjs'
import * as models from './models.mjs'
import { installTaskViews } from './semantic/task-views.mjs'
import { pages, rendererFiles, servePages } from './semantic/pages.mjs'
import { pairing } from './semantic/pairing.mjs'
import { semanticTransport } from './semantic/transport.mjs'
import { loadExtension } from './semantic/extensions.mjs'
import { management } from './kits/projection.mjs'
import { installSemantic } from './semantic/index.mjs'
import { surface } from './semantic/surface.mjs'

const uiRoot = fileURLToPath(new URL('.', import.meta.url))
export async function createNative(options = {}) {
  const policy = readPolicy(options.semanticReads)
  const collections = [...new Set(options.semanticCollections ?? [])]
  if (collections.some(id => !policy.semanticReads.includes(id)))
    throw Error('Collections require an explicit matching read grant')
  const chat = [...new Set(options.chatReads ?? [])]
  const design = [...new Set(options.designReads ?? [])]
  if (design.length > 12 || design.some(id => !policy.semanticReads.includes(id)))
    throw Error('Each --design-read requires a matching --semantic-read grant')
  const plans = (options.readPlans ?? []).map(review => prepareRead(review, policy.semanticReads))
  const dependencies = plans.filter(plan => chat.includes(plan.id)).flatMap(plan => plan.methods)
  const published = new Set([...policy.semanticReads, ...plans.map(plan => plan.id)])
  if (chat.length > 12 || chat.some(id => !published.has(id)))
    throw Error('Chat forms require explicit matching --semantic-read grants')
  return startProfile(
    { ...options, designReads: design, semanticReads: policy.semanticReads },
    async ctx => {
      if (!(ctx instanceof Context)) throw Error('Unexpected Cordis implementation')
      await installSemantic(ctx, policy)
      if (options.readRevision !== undefined && typeof options.readRevision !== 'function') throw Error('Invalid revision provider')
      ctx.semantic.readRevision = options.readRevision
      ctx.semantic.designReads=new Set(design)
      for (const id of collections) ctx.semantic.portableCollections.add(id)
      for (const plan of plans) ctx.semantic.addReadPlan(plan)
      if (design.length) {
        const { restoreDesigns } = await import('./semantic/chat-design.mjs')
        await restoreDesigns(ctx, design)
      }
      await ctx.get('nativeKits')?.ready()
      if (options.manage) await ctx.plugin(management)
      for (const path of options.extensions ?? []) await loadExtension(ctx, path)
      return mount(ctx, {
        surface: {
          ...surface,
          apply: host => surface.apply(host, [...chat, ...dependencies, ...design]),
        },
        sidebar,
        pages: [settings, automation, plugins, models],
      })
    },
  )
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      build: { type: 'boolean' },
      manage: { type: 'boolean' },
      'semantic-read': { type: 'string', multiple: true },
      'semantic-collection': { type: 'string', multiple: true },
      'chat-read': { type: 'string', multiple: true },
      'design-read': { type: 'string', multiple: true },
      'read-plan': { type: 'string', multiple: true },
      'confirm-plan': { type: 'string', multiple: true },
      extension: { type: 'string', multiple: true },
      renderer: { type: 'string', multiple: true },
      profile: { type: 'string' },
      patch: { type: 'string', multiple: true },
    },
  })
  if ((values['read-plan']?.length ?? 0) !== (values['confirm-plan']?.length ?? 0))
    throw Error('Each --read-plan requires its own --confirm-plan digest')
  const config = nativeConfig(values)
  if (values.build) await build(config)
  else await serveNative(config)
}

export function nativeConfig(values, factory = createNative) {
  const auth = pairing()
  const modules = rendererFiles(values.renderer)
  const kitModules = new Map()
  const port = Number(process.env.NATIVE_PORT || 5180)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid Native port')
  const cacheDir = resolve(uiRoot, '.state', 'vite-' + port)
  return {
    configFile: false,
    root: resolve(uiRoot, 'web'),
    cacheDir,
    build: { outDir: resolve(uiRoot, 'dist'), emptyOutDir: true },
    server: {
      host: 'localhost',
      port,
      strictPort: true,
      fs: { allow: [resolve(uiRoot, 'web'), resolve(uiRoot, 'src'), cacheDir] },
    },
    plugins: [
      {
        name: 'dsh-native',
        transformIndexHtml(html, context) {
          if (context.path !== '/index.html' && context.path !== '/') return html
          return [
            { tag: 'script', attrs: { type: 'module', src: '/native-controls.mjs' }, injectTo: 'body' },
          ]
        },
        generateBundle() {
          for (const [path, source] of modules)
            this.emitFile({ type: 'asset', fileName: path.slice(1), source })
          for (const [path, file] of pages)
            this.emitFile({
              type: 'asset',
              fileName: path.slice(1) + (path.endsWith('/') ? 'index.html' : ''),
              source: readFileSync(new URL('./semantic/' + file, import.meta.url)),
            })
        },
        configureServer: server => {
          server.middlewares.use(servePages(auth, modules, kitModules))
          return startHost(server, async () => {
            const app = await factory({
              name: values.profile,
              overlayPaths: values.patch,
              extensions: values.extension,
              manage: values.manage,
              semanticReads: values['semantic-read'],
              semanticCollections: values['semantic-collection'],
              chatReads: values['chat-read'],
              designReads: values['design-read'],
              readPlans: values['read-plan']?.map((path, index) => ({
                plan: JSON.parse(readFileSync(path, 'utf8')),
                confirmation: values['confirm-plan'][index],
              })),
              kitModules,
            })
            try {
              await app.ctx.plugin(
                semanticTransport(server.httpServer, {
                  pairing: auth,
                  manage: values.manage,
                  views: await installTaskViews(app.ctx),
                  loadExample: () => import('./examples/projects.mjs'),
                  loadPresets: () => import('./examples/presets.mjs'),
                  loadReviewer: () => import('./examples/reviewer.mjs'),
                  loadLabels: () => import('./examples/preset-labels.mjs'),
                  loadMeter: () => import('./examples/meter.mjs'),
                  loadChecks: () => import('./examples/checks.mjs'),
                }),
              )
              return app
            } catch (err) {
              await app.stop()
              throw err
            }
          })
        },
      },
    ],
  }
}

async function serveNative(config) {
  const server = await createServer(config)
  await server.listen()
  server.printUrls()
  // Drain plugin effects, credential files and the profile lease before leaving the CLI.
  // A terminal and the package runner may both signal us during asynchronous disposal.
  let stopping = false
  const shutdown = () => {
    if (stopping) return
    stopping = true
    void server.close().then(
      () => process.exit(0),
      () => {
        console.error('Native shutdown failed')
        process.exit(1)
      },
    )
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
  process.on('SIGHUP', shutdown)
}
