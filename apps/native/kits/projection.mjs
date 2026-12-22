import { z } from 'zod'
import { changeRequest } from './manager.mjs'

const operations = ['bundles', 'search', 'change']
export const managementGrant = {
  role: 'workspace',
  surface: true,
  management: true,
  commands: [],
  resourceIds: ['management.installed'],
  actionIds: operations.map(id => 'management.' + id),
}

export const management = {
  name: 'native-plugin-management',
  inject: ['semantic', 'nativeKits', 'pluginManager', 'pluginMarket'],
  apply(ctx) {
    const common = { version: 1, global: true, workspace: true, surfaceOnly: true, management: true }
    ctx.semantic.define({
      ...common,
      id: 'management.installed',
      title: '已安装的语义插件',
      relation: 'provides',
      contract: { read: { implements: ['plugins.v1'] } },
      read: () => ctx.nativeKits.summary(),
    })
    const action = (id, title, input, run) =>
      ctx.semantic.define({
        ...common,
        id: 'management.' + id,
        title,
        relation: 'supports',
        action: {
          input,
          effect: id === 'change' ? 'profile-change' : 'read',
          run: async (_, args, signal) => {
            if (signal.aborted) return { accepted: false, reason: 'retired' }
            try {
              return await run(args)
            } catch (error) {
              return { accepted: false, reason: String(error.message).slice(0, 500) }
            }
          },
        },
      })
    action('bundles', 'DSH 组合包', z.strictObject({}), async () => {
      const bundles = await ctx.pluginManager.listBundles({})
      return bundles.map(
        ({ name, version, official, enabled, installed, availability, removable, error, rows }) => ({
          name,
          version,
          official,
          enabled,
          installed,
          availability,
          removable,
          error: error?.code,
          rows: rows.map(({ rowId, entryId }) => ({ rowId, entryId })),
        }),
      )
    })
    action(
      'search',
      '搜索已配置的插件索引',
      z.strictObject({
        index: z.int().nonnegative().default(0),
        query: z.string().max(100).default(''),
        offset: z.int().nonnegative().default(0),
      }),
      async ({ index, query, offset }) => {
        const source = ctx.pluginMarket.listIndexes()[index]
        if (!source) return { accepted: false, reason: 'missing-index' }
        const result = await ctx.pluginMarket.search(source.url, {
          text: query,
          sort: { kind: 'relevance' },
          offset,
          limit: 20,
        })
        return {
          total: result.total,
          nextOffset: result.nextOffset,
          entries: result.entries.map(({ name, title, defaultVersion, installation }) => ({
            name,
            title,
            defaultVersion,
            status: installation.status,
          })),
        }
      },
    )
    action('change', '管理本机插件', changeRequest, change => ctx.nativeKits.change(change))
  },
}

export async function invokeManagement(peer, operation, input) {
  const catalog = await peer.request('discover')
  const entry = catalog.data?.entries.find(
    item => item.id === 'management.' + operation && item.kind === 'command' && item.version === 1,
  )
  if (!entry) throw Error('Management operation unavailable')
  return peer.request('invoke', { ref: entry.ref, input })
}
