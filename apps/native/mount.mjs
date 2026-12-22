import { readFileSync } from 'node:fs'
import { UiKernel } from './src/plugin.ts'
import { UiService } from './src/plugins/ui.ts'
import * as chat from './src/plugins/chat.ts'
import * as dock from './src/plugins/dsh/todo-dock.ts'
import { adapterPlugin } from './server/dsh/adapters.ts'
import * as panel from './server/dsh/panel.ts'
import * as market from './server/dsh/market.ts'
import { library } from './server/dsh/library.ts'

function adapter(plugin, service, module, controls) {
  const pkg = JSON.parse(
    readFileSync(new URL('../../packages/' + module + '/package.json', import.meta.url), 'utf8'),
  )
  return adapterPlugin({
    name: plugin.name,
    packageName: pkg.name,
    service,
    requires: ['ui', 'nativeSurface'],
    range: '0.3.x',
    api: 1,
    controls,
    installedVersion: () => pkg.version,
    apply: plugin.projected,
  })
}

// The launcher owns the root. Presentation teardown never resets shared Agents.
export async function mount(ctx, { surface, sidebar, pages }) {
  const owned = []
  const attach = async (plugin) => {
    const fiber = await ctx.plugin(plugin)
    owned.push(fiber)
    return fiber
  }
  let closing,
    closed,
    tail = Promise.resolve()
  const unmountUI = () =>
    (closing ??= tail.then(async () => {
      for (const fiber of owned.splice(0).reverse()) await fiber.dispose()
    }))
  try {
    await attach(UiKernel)
    await attach(UiService)
    await attach(surface)
    if (!ctx.get('nativeSurface')) throw Error('Missing semantic UI session')
    let page = await attach(chat)
    for (const plugin of [
      ...pages,
      adapter(dock, 'todos', 'todo/tool-todo', ['Button', 'List']),
      sidebar,
      market,
      adapterPlugin(library),
      adapter(panel, 'goals', 'goal/goal', ['Input', 'Button']),
    ])
      await attach(plugin)
    function switchChat(load) {
      if (closing) return Promise.reject(Error('UI closing'))
      const next = tail.then(async () => {
        if (!!page === load) throw Error('Chat already in requested state')
        if (load) {
          page = await attach(chat)
          ctx.ui.navigate('chat')
        } else {
          await page.dispose()
          owned.splice(owned.indexOf(page), 1)
          page = undefined
          ctx.uiKernel.flush()
        }
      })
      tail = next.catch(() => {})
      return next
    }
    return {
      ctx,
      backend: 'dsh',
      get kernel() {
        return ctx.uiKernel
      },
      unmountUI,
      loadChat: () => switchChat(true),
      unloadChat: () => switchChat(false),
      stop: () => (closed ??= unmountUI().finally(() => ctx.fiber.dispose())),
    }
  } catch (err) {
    await unmountUI()
    throw err
  }
}
