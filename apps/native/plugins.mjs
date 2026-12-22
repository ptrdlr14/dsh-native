import { button, label, list, toolbar } from './src/sdk.ts'
const entries = [
  ['子智能体', '设置子智能体的递归层级、数量和模型。', 'subagent'],
  ['网页搜索', '设置 DeepSeek 的搜索提供方。', 'websearch'],
  ['Agent 循环', '控制 Agent 派发工具调用的方式。', 'loop'],
  ['终端', '限制每条命令最多能跑多久、最多输出多少内容。', 'shell'],
  ['智能体团队', '启用团队协作、团队工具、成员列表和共享任务看板。', 'experiment0'],
  ['语音输入', '在本机使用 SenseVoice 转写录音，首次使用需安装依赖。', 'experiment1'],
  ['自动授权审查', '提供自动审查权限模式，由模型在每次工具调用前判断是否授权。', 'experiment2'],
  ['开发者工具', '查看调试会话原始数据、聊天消息分组数据，以及调试 NodeJS 后端', 'experiment3'],
]
export const name = 'native-plugin-panel'
export const inject = ['ui', 'nativeSurface']
export function apply(ctx) {
  let selected = -1,
    info = ''
  const market = () => ctx.ui.navigate('market')
  const inspect = async (i) => {
    selected = i
    info =
      i === 2 ? 'AgentLoop 已加载。当前宿主仅允许 todo_write。' : '当前 Native 运行配置没有启用此扩展。'
    refresh()
  }
  const rows = entries.map(([title, subtitle, icon], i) => {
    const id = 'plugin-' + i
    const root = button({
      id,
      label: title,
      variant: 'pluginRow',
      icon,
      style: { experimental: i >= 4, ariaLabel: title },
      press: () => inspect(i),
    })
    return [
      { ...root, text: undefined, children: [id + '-heading', id + '-desc'] },
      label(id + '-heading', title, { variant: 'pluginHeading' }),
      label(id + '-desc', subtitle, { variant: 'pluginSubtitle' }),
    ]
  })
  const refresh = ctx.ui.page({
    id: 'plugins',
    order: 10,
    title: '插件',
    purpose: '浏览内置和实验性插件，进入本机插件目录',
    render: () =>
      list(
        'page',
        [
          toolbar(
            'plugin-head',
            [
              label('plugins-title', '插件', { variant: 'globalTitle', flexGrow: 1 }),
              button({
                id: 'plugins-refresh',
                icon: 'refresh',
                variant: 'railIcon',
                label: '刷新',
                press: async () => {
                  const action = ctx.nativeSurface.action('plugins.refresh')
                  const result = await action?.({})
                  selected = -2
                  info = result?.ok
                    ? '当前配置已启用 ' + result.data.enabled + ' 个插件条目。'
                    : '插件目录暂不可用。'
                  refresh()
                },
              }),
              button({
                id: 'plugin-add',
                label: '添加插件',
                icon: 'add',
                variant: 'solid',
                press: market,
              }),
            ],
            { variant: 'pluginHead' },
          ),
          label('plugin-subtitle', '安装、启用和配置插件', { variant: 'pluginDesc' }),
          ...(selected !== -1
            ? [
                button({
                  id: 'plugin-summary',
                  label: (entries[selected]?.[0] ?? '插件') + '　' + info + '　×',
                  variant: 'pluginSummary',
                  press() {
                    selected = -1
                    refresh()
                  },
                }),
              ]
            : []),
          label('builtins', '内置插件配置', { variant: 'pluginSection' }),
          ...rows.slice(0, 4),
          toolbar(
            'exp-header',
            [
              label('experiments', '实验性插件', { variant: 'pluginSection', flexGrow: 1 }),
              button({ id: 'browse-all', variant: 'textLink', label: '更多  〉', press: market }),
            ],
            { variant: 'expHeader' },
          ),
          ...rows.slice(4),
        ],
        { variant: 'globalPage', gap: 0 },
      ),
  })
}
