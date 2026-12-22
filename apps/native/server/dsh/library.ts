import type { Context } from '@deepseek-ai/cordis'
import { button, label, toolbar, table, tree, menu, input } from '../../src/sdk.ts'
import type { UiComponent } from '../../src/plugin.ts'
import type { NativeAdapter } from './adapters.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    nativeLibrary: {
      version: string
      list(): { key: string; category: string; title: string; body: string }[]
    }
  }
}
export const library: NativeAdapter = {
  packageName: 'dsh-native-library',
  name: 'native-library-adapter',
  range: '^1.0.0',
  api: 1,
  service: 'nativeLibrary',
  controls: ['Toolbar', 'Table', 'Tree', 'Menu', 'Input', 'Button'],
  installedVersion: ctx => ctx.nativeLibrary.version,
  apply(ctx: Context) {
    const records = ctx.nativeLibrary.list()
    const categories = [...new Map(records.map(r => [r.key, r.category])).entries()]
    const expanded = new Set(['all'])
    let group = 'all',
      query = '',
      selected = -1
    const search = (v = '') => {
      query = v.trim()
      selected = -1
      refresh()
    }
    function clear() {
      query = ''
      group = 'all'
      selected = -1
      refresh()
    }
    const refresh = ctx.ui.page({
      id: 'library',
      title: '资料库',
      order: 12,
      icon: 'library',
      purpose: '外部 DSH 服务提供内容，独立 Native Adapter 负责浏览、筛选和预览',
      projection: {
        fields: { total: 'count', filtered: 'flag', preview: 'flag' },
        read: () => ({
          total: records.length,
          filtered: !!query || group !== 'all',
          preview: selected >= 0,
        }),
      },
      actions: [
        {
          id: 'library.search',
          node: 'find-submit',
          input: 'text',
          label: '筛选资料',
          description: '在当前分类内查找标题',
          affects: ['library.query'],
        },
        {
          id: 'library.clear',
          node: 'find-clear',
          label: '全部资料',
          description: '取消筛选',
          affects: ['library.query', 'library.category'],
        },
      ],
      render() {
        const hits = records
          .map((r, i) => ({ ...r, i }))
          .filter(
            r =>
              (group === 'all' || group === r.key) &&
              r.title.toLowerCase().includes(query.toLowerCase()),
          )
        const parts = [
          [
            label(
              'library-heading',
              '资料库   /   ' +
                (categories.find(([k]) => k === group)?.[1] ?? '全部') +
                '   ·   ' +
                hits.length +
                ' 项',
              { fontSize: 18, fontWeight: 'bold' },
            ),
          ],
          toolbar('find-form', [
            input({ id: 'find-query', label: '输入标题关键词' }),
            button({
              id: 'find-submit',
              label: '查找',
              submitFor: 'find-query',
              style: { backgroundColor: '#2563eb', color: '#fff' },
              press: search,
            }),
            button({ id: 'find-clear', label: '重置', press: clear }),
          ]),
          tree(
            'categories',
            [
              {
                key: 'all',
                label: '全部分类',
                children: categories.map(([key, label]) => ({ key, label })),
              },
            ],
            expanded,
            (key) => {
              if (key === 'all') {
                if (expanded.has(key)) expanded.delete(key)
                else expanded.add(key)
              }
              group = key
              selected = -1
              refresh()
            },
          ),
          table(
            'records',
            ['分类', '文章'],
            hits.map(r => ({ key: String(r.i), cells: [r.category, r.title] })),
          ),
          menu(
            'previews',
            hits.map(r => ({
              id: 'preview-' + r.i,
              label: '查看  ' + r.title,
              press: () => {
                selected = r.i
                refresh()
              },
            })),
          ),
          [
            label(
              'preview-body',
              records[selected]?.body ??
                (hits.length ? '选择一篇文章查看内容。' : '没有匹配结果，请重置。'),
              { padding: 12, backgroundColor: '#1a1d27', borderRadius: 8 },
            ),
          ],
        ]
        const page: UiComponent = {
          id: 'page',
          kind: 'View',
          style: { flexGrow: 1, padding: 18, gap: 10 },
          children: parts.map(p => p[0].id),
        }
        return [page, ...parts.flat()]
      },
    })
  },
}
