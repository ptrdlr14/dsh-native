import type { Context } from '@deepseek-ai/cordis'
import type { MarketListingEntry } from '@deepseek-ai/dsh-plugin-market/types'
import { active } from '../../src/lifecycle.ts'
import { rejected } from '../../src/actions.ts'
import { button, label, list, toolbar, dialog } from '../../src/sdk.ts'
import type { Availability } from '../../src/compatibility.ts'

export const name = 'native-market'
export const inject = ['ui', 'pluginMarket', 'pluginManager', 'nativeAdapters', 'nativePackage']
const states: Record<Availability, string> = {
  ready: '支持',
  unknown: '未知',
  version: '版本不符',
  api: 'API 不符',
  unsupported: '不支持',
  missing: '无适配',
}
const platforms = { web: 'Web', tui: '终端', macos: 'Mac' }
const installation = {
  'not-installed': '未安装',
  'update-available': '可更新',
  'different-version': '已装其他版本',
  installed: '已安装',
  provided: '随附',
}
const command = (key: string, title: string) => ({
  id: 'market.' + key,
  node: 'market-' + key,
  label: title,
  description: title,
  external: true,
  affects: ['market.entries'],
})

export function apply(ctx: Context) {
  let entries: readonly MarketListingEntry[] = []
  let offset = 0,
    next: number | null = null,
    total = 0,
    busy = false,
    local = true
  let status = '本机已声明的原生适配器'
  const source = ctx.pluginMarket.listIndexes()[0]
  const limit = 5
  let confirmation: 'install' | 'remove' | undefined
  let result = ''
  async function change() {
    const intent = confirmation
    if (!intent || busy || !local) return rejected('unavailable')
    confirmation = undefined
    busy = true
    result = '正在应用本地组合包变更…'
    refresh()
    try {
      await ctx.nativePackage.change(intent === 'install')
      result = intent === 'install' ? '已安装 · 侧栏已添加资料库' : '已卸载 · 服务和页面已移除'
    } catch (err) {
      console.error('Local package transaction failed', err)
      result = '变更未完成，请检查宿主日志和 pnpm 环境。'
      return rejected('failed')
    } finally {
      busy = false
      if (active(ctx)) refresh()
    }
  }
  async function load(start: number) {
    if (busy || !source) return rejected('unavailable')
    busy = true
    local = false
    confirmation = undefined
    status = '正在读取社区索引…'
    refresh()
    try {
      const result = await ctx.pluginMarket.search(source.url, {
        offset: start,
        limit,
        sort: { kind: 'index' },
      })
      if (!active(ctx)) return rejected('retired')
      offset = start
      next = result.nextOffset
      total = result.total
      entries = result.entries
      status = '社区索引 · inowness　' + (start + 1) + ' – ' + (start + entries.length) + ' / ' + total
    } catch {
      status = '索引读取失败，请检查网络后重试。'
      return rejected('offline')
    } finally {
      busy = false
      if (active(ctx)) refresh()
    }
  }
  const refresh = ctx.ui.page({
    id: 'market',
    title: '插件目录',
    icon: 'catalog',
    order: 10,
    purpose: '检查 Host 和 Native UI 的独立兼容性，浏览社区索引',
    actions: [
      command('fetch', '读取索引'),
      command('back', '上一页'),
      command('more', '下一页'),
      { ...command('local', '本机适配器'), external: false },
      {
        ...command('confirm', '确认本地组合包变更'),
        destructive: true,
        affects: ['packages', 'routes'],
      },
    ],
    projection: {
      fields: { total: 'count', loading: 'flag', local: 'flag', adapters: 'count' },
      read: () => ({ total, loading: busy, local, adapters: ctx.nativeAdapters.list().length }),
    },
    render() {
      const installed = ctx.nativeAdapters.describe('dsh-native-library').active
      const rows = local
        ? ctx.nativeAdapters.list().map(a => ({
          info:
              a.packageName === 'dsh-native-library'
                ? ctx.nativeAdapters.describe(a.packageName, '1.0.0')
                : a,
          title: a.adapter,
          host: a.installedVersion ? '服务就绪 ' + a.installedVersion : '未安装 · 等待服务',
        }))
        : entries.map(p => ({
          info: ctx.nativeAdapters.describe(p.name, p.defaultVersion),
          title: typeof p.title === 'string' ? p.title : (p.title?.zh ?? p.title?.en),
          host:
              installation[p.installation.status] +
              ' · ' +
              (p.defaultVersion ? 'DSH 可选 ' + p.defaultVersion : '无推荐版本'),
        }))
      const cards = rows.map(({ info, title, host }, i) => {
        const head = [title, info.packageName]
          .filter((t, index, a) => t && a.indexOf(t) === index)
          .join('  ·  ')
          .replace(/[\x00-\x1f]/g, ' ')
        const caps = info.coverage.map(c => platforms[c.platform] + ' ' + states[c.status]).join('   ')
        return label(
          'market-item-' + i,
          head + '\n' + host + '   /   ' + (info.active ? '已挂载' : '未挂载') + '   /   ' + caps,
          { padding: 14, backgroundColor: '#1a1d27', borderRadius: 10 },
        )
      })
      const controls = confirmation
        ? dialog(
          'market-controls',
          confirmation === 'install' ? '安装本地资料库？' : '卸载本地资料库？',
          'dsh-native-library@1.0.0 · 本地校验包 · 无依赖、无构建脚本 · 仅当前独立 profile',
          [
            {
              id: 'market-confirm',
              label: confirmation === 'install' ? '确认安装' : '确认卸载',
              press: change,
              style: { backgroundColor: '#2563eb', color: '#fff' },
            },
            {
              id: 'market-cancel',
              label: '取消',
              press: () => {
                confirmation = undefined
                refresh()
              },
            },
          ],
        )
        : toolbar(
          'market-controls',
          local
            ? [
              button({
                id: 'market-package',
                label: installed ? '卸载本地资料库' : '安装本地资料库',
                disabled: busy,
                style: { backgroundColor: '#2563eb', color: '#fff' },
                press: () => {
                  confirmation = installed ? 'remove' : 'install'
                  refresh()
                },
              }),
            ]
            : [
              button({
                id: 'market-back',
                label: '上一页',
                disabled: busy || !offset,
                press: () => load(Math.max(0, offset - limit)),
              }),
              button({
                id: 'market-more',
                label: '下一页',
                disabled: busy || next === null,
                press: () => (next === null ? undefined : load(next)),
              }),
            ],
        )
      return [
        {
          id: 'page',
          kind: 'View',
          style: { flexGrow: 1, padding: 20, gap: 14 },
          children: ['market-title', 'market-source', 'market-hint', 'market-list', 'market-controls'],
        },
        label('market-title', local ? '插件目录 · 本机' : '插件目录 · 社区只读', {
          fontSize: 18,
          fontWeight: 'bold',
        }),
        ...toolbar('market-source', [
          button({
            id: 'market-local',
            label: '本机适配器',
            disabled: busy,
            press: () => {
              local = true
              refresh()
            },
          }),
          button({ id: 'market-fetch', label: '读取索引', disabled: busy, press: () => load(0) }),
        ]),
        label(
          'market-hint',
          local ? result || '本机注册表 · 显示 SDK 声明的端能力，安装只限指定示例' : status,
        ),
        ...list('market-list', cards, { gap: 10 }),
        ...controls,
      ]
    },
  })
  ctx.on('native/adapters', refresh)
}
