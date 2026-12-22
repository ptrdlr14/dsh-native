import type { Context } from '@deepseek-ai/cordis'
import { button, label, list, toolbar, input } from '../sdk.ts'
import type { UiComponent } from '../plugin'
import { chatCards } from './chat-card.ts'
import type { ConversationPort, WorkspacePort } from '../contracts.ts'

export const name = 'session-sidebar'
export const inject = ['ui', 'conversation']
export function apply(ctx: Context) {
  const session = ctx.conversation
  const workspace = session.workspace
  if (!workspace) return
  let expanded = true
  const refresh = ctx.ui.contribute(
    'shell.sidebar',
    () => {
      if (!ctx.ui.routes.includes('chat')) return []
      const busy = session.summary.pending
      const open = (key?: string) => {
        const result = key ? workspace.select(key) : workspace.start()
        ctx.ui.navigate('chat')
        return result
      }
      return list(
        'workspace',
        [
          button({
            id: 'session-new',
            icon: 'compose',
            variant: 'newSession',
            label: '新会话',
            disabled: busy,
            press: () => open(),
          }),
          label('workspace-title', '工作区', { variant: 'sectionLabel' }),
          button({
            id: 'workspace-toggle',
            icon: expanded ? 'folderOpen' : 'folder',
            variant: 'workspace',
            label: '默认工作区',
            style: { expanded },
            press() {
              expanded = !expanded
              refresh()
            },
          }),
          ...(expanded
            ? workspace.history.map(({ key, title }) =>
              button({
                id: 'thread-' + key,
                variant: 'history',
                label: title,
                selected: key === workspace.key && ctx.ui.active === 'chat',
                disabled: busy,
                press: () => open(key),
              }),
            )
            : []),
        ],
        { variant: 'sessionList', gap: 3 },
      )
    },
    {
      id: 'session-sidebar',
      purpose: '创建和切换内存会话',
      actions: [
        {
          id: 'session.new',
          node: 'session-new',
          label: '新会话',
          description: '保留上一会话并打开空白会话',
          affects: ['conversation.messages', 'navigation'],
        },
      ],
    },
  )
  ctx.on('conversation/changed', refresh)
}

const eventNames: Record<string, string> = {
  'turn/start': '开始一轮对话',
  'user/message': '收到用户消息',
  'assistant/message': '模型返回消息',
  'tool/call': '请求工具',
  'todo/write': '写入任务清单',
  'tool/result': '工具返回结果',
  'turn/end': '本轮结束',
  'agent/inbox/spliced': '取出待处理消息',
  'system/message': '更新系统提示',
  'request/header': '准备请求',
  'request/context': '组装上下文',
  'session/start': '启动会话',
  'step/start': '开始模型步骤',
  'step/end': '模型步骤结束',
}

export function createWorkspaceView(
  session: Pick<ConversationPort, 'view' | 'send'>,
  workspace: WorkspacePort,
  refresh: () => void,
  navigate: (id: string) => void,
) {
  const harness = workspace.configurable
  const renderCard = chatCards(refresh)
  let pop = ''
  const toggle = (id: string) => {
    pop = pop === id ? '' : id
    modes = info = false
    refresh()
  }
  let trace = false,
    tasks = !!workspace.preferences.preferTodo,
    info = false,
    modes = false
  let current = workspace.key
  let previousDefault = workspace.preferences.preferTodo
  function modelSettings() {
    pop = ''
    modes = info = false
    workspace.preferences.modelSetup = true
    navigate('settings')
  }
  function command(
    id: string,
    title: string,
    detail: string,
    icon: string,
    press: () => void,
    disabled = false,
  ) {
    const root = button({
      id,
      label: title,
      variant: 'commandChoice',
      icon,
      press,
      disabled,
      style: { ariaLabel: title },
    })
    const fields = [
      label(id + '-label', title, { variant: 'commandTitle' }),
      label(id + '-description', detail, { variant: 'commandDetail' }),
    ]
    return [{ ...root, text: undefined, children: fields.map(x => x.id) }, ...fields]
  }
  function mode(id: string, title: string, desc: string, todo: boolean) {
    const root = button({
      id,
      label: title,
      variant: 'modeChoice',
      selected: tasks === todo,
      style: { ariaLabel: title },
      press() {
        tasks = todo
        modes = false
        refresh()
      },
    })
    const fields = [
      label(id + '-label', title, { variant: 'modeTitle' }),
      label(id + '-desc', desc, { variant: 'modeDescription' }),
    ]
    return [{ ...root, text: undefined, children: fields.map(x => x.id) }, ...fields]
  }
  return (): UiComponent[] => {
    if (previousDefault !== workspace.preferences.preferTodo) {
      previousDefault = workspace.preferences.preferTodo
      if (!session.view.messages.length) tasks = !!previousDefault
    }
    if (current !== workspace.key) {
      current = workspace.key
      pop = ''
      trace = info = modes = false
      tasks = !!workspace.preferences.preferTodo
    }
    const { messages, model, pending, error } = session.view
    if (workspace.preferences.hideTrace) trace = false
    const busy = !!pending
    const prefs = workspace.preferences
    const empty = !messages.length && !busy && !error
    const title = workspace.history.find(t => t.key === current)?.title ?? '新会话'
    const rows: UiComponent[] = []
    const children: string[] = []
    function row(node: UiComponent) {
      children.push(node.id)
      rows.push(node)
    }
    if (trace) {
      workspace.trace
        .filter(e => !prefs.summaryTrace || /^(turn|tool|todo)\//.test(e))
        .forEach((event, i) => {
          row(
            label(
              'trace-' + String(i),
              (i + 1).toString().padStart(2, '0') +
                '　' +
                (eventNames[event] ?? '会话事件') +
                '　' +
                event,
              { variant: 'eventRow' },
            ),
          )
        })
      if (!children.length) row(label('trace-empty', '发送消息后，这里会显示会话事件。'))
    } else {
      if (workspace.hasOlder && workspace.older) {
        row(
          button({
            id: 'older-messages',
            label: '加载更早的消息',
            variant: 'outline',
            press: () => workspace.older?.(),
          }),
        )
      }
      for (const msg of messages) {
        if (msg.content)
          row(
            label('message-' + String(children.length), msg.content, {
              variant: 'bubble',
              align: msg.role === 'user' ? 'end' : 'start',
              format: msg.role === 'assistant' && prefs.markdown ? 'markdown' : 'plain',
              fontSize: prefs.fontSize ?? (prefs.large ? 18 : harness ? 14 : 16),
            }),
          )
        if (msg.role === 'assistant' && msg.card) {
          const form = workspace.card
          const [root, ...fields] = renderCard(
            msg.card,
            form?.id === msg.card.id ? form : undefined,
            children.length,
          )
          row(root)
          rows.push(...fields)
        }
      }
      if (busy) {
        row(label('question', pending, { variant: 'bubble', align: 'end' }))
        row(label('thinking', '思考中…', { variant: 'progress' }))
      }
      if (error) row(label('turn-error', error, { variant: 'notice' }))
    }
    const hero = empty && !trace
    const parts: UiComponent[][] = [
      toolbar(
        'chat-header',
        [
          label('chat-title', title, { variant: 'documentTitle', flexGrow: 1 }),
          button({
            id: 'session-details',
            icon: 'activity',
            variant: 'iconButton',
            style: { ariaLabel: '会话与目标' },
            label: '会话与目标',
            press: () => {
              navigate('session')
            },
          }),
        ],
        { variant: 'documentHeader' },
      ),
      toolbar(
        'session-tabs',
        (prefs.hideTrace ? ['对话'] : ['对话', '轨迹']).map((label, i) =>
          button({
            id: i ? 'tab-trace' : 'tab-conversation',
            variant: 'tab',
            label,
            selected: trace === !!i,
            press() {
              trace = !!i
              refresh()
            },
          }),
        ),
        { variant: 'tabs' },
      ),
      [
        {
          id: 'chat-list',
          kind: 'Scroll',
          role: 'log',
          children,
          style: { variant: 'timeline', flexGrow: 1, gap: 22 },
        },
        ...rows,
      ],
      ...(hero
        ? [
          [label('welcome', harness ? '探索未至之境' : '今天想做点什么？', { variant: 'hero' })],
          ...(harness
            ? [
              toolbar(
                'hero-options',
                [
                  button({
                    id: 'workspace-name',
                    label: '默认工作区',
                    variant: 'location',
                    icon: 'directory',
                    press: () => {
                      toggle('workspace')
                    },
                  }),
                  button({
                    id: 'preset',
                    label: tasks ? '待办模式' : '标准模式',
                    variant: 'preset',
                    icon: 'preset',
                    press() {
                      pop = ''
                      info = false
                      modes = !modes
                      refresh()
                    },
                  }),
                ],
                { variant: 'heroOptions' },
              ),
            ]
            : [[label('workspace-name', '默认工作区', { variant: 'location', icon: 'folder' })]]),
        ]
        : []),
      ...(harness && (pop || modes || info)
        ? [
          [
            button({
              id: 'dismiss-composer-menu',
              label: '关闭菜单',
              variant: 'composerDismiss',
              press: () => {
                toggle('')
              },
            }),
          ],
        ]
        : []),
      ...(pop === 'add'
        ? [
          toolbar(
            'context-options',
            [
              label('add-category', '添加', { variant: 'commandGroup' }),
              command('cmd-file', '文件', '当前工作区未启用文件上传', 'files', () => {}, true),
              command('cmd-goal', '目标', '查看会话目标和进度', 'session', () => {
                pop = ''
                navigate('session')
              }),
              command('cmd-todo', '待办', '将下一条消息整理为任务清单', 'tasks', () => {
                tasks = true
                toggle('')
              }),
              label('cmd-category', '指令', { variant: 'commandGroup' }),
              command('cmd-permission', '权限', '查看当前工作区权限', 'permission', () => {
                toggle('permissions')
              }),
              command('cmd-model', '模型', '选择本会话使用的模型', 'models', modelSettings),
              command('cmd-settings', '设置', '调整外观、字号和会话选项', 'settings', () => {
                pop = ''
                navigate('settings')
              }),
            ],
            { variant: 'choices', anchor: 'add' },
          ),
        ]
        : pop
          ? [
            toolbar(
              'context-options',
              [
                button({
                  id: 'context-current',
                  label: pop === 'workspace' ? '默认工作区' : '工作区内修改',
                  selected: true,
                  icon: pop === 'workspace' ? 'directory' : 'permission',
                  variant: 'choice',
                  press: () => {
                    toggle('')
                  },
                }),
                label(
                  'context-description',
                  pop === 'workspace'
                    ? '使用侧栏的「添加工作区」管理会话分组。'
                    : '本机仅开放待办工具，文件修改和命令执行未启用。',
                  { variant: 'description' },
                ),
              ],
              { variant: 'choices', anchor: pop },
            ),
          ]
          : []),
      ...(harness && modes
        ? [
          toolbar(
            'mode-options',
            [
              mode(
                'mode-chat',
                '标准模式',
                '处理日常问题与资料，按需使用当前工作区已启用的工具。',
                false,
              ),
              mode(
                'mode-todo',
                '待办模式',
                '将目标整理成待办清单，跟踪任务进度，不自动执行任务。',
                true,
              ),
            ],
            { variant: 'choices', anchor: hero ? 'preset' : 'mode' },
          ),
        ]
        : []),
      ...(!harness && modes
        ? [
          toolbar(
            'mode-options',
            [
              button({
                id: 'mode-chat',
                label: '对话模式',
                icon: 'messages',
                selected: !tasks,
                variant: 'choice',
                press() {
                  tasks = false
                  modes = false
                  refresh()
                },
              }),
              button({
                id: 'mode-todo',
                label: '待办模式',
                icon: 'tasks',
                selected: tasks,
                variant: 'choice',
                press() {
                  tasks = true
                  modes = false
                  refresh()
                },
              }),
              label('mode-description', '待办模式会调用 todo_write 整理任务，不会自动执行。', {
                variant: 'description',
              }),
            ],
            { variant: 'choices' },
          ),
        ]
        : []),
      ...(harness && info
        ? [
          toolbar(
            'model-options',
            [
              label('available-model', workspace.hasModel === false ? '暂无可用模型' : model, {
                variant: 'modelSummary',
              }),
              button({
                id: 'model-setup',
                label: '模型设置',
                variant: 'choice',
                icon: 'models',
                press: modelSettings,
              }),
            ],
            { variant: 'choices', anchor: 'model' },
          ),
        ]
        : []),
      ...(!harness && info
        ? [
          [
            label(
              'model-info',
              'Magpie  /  ' + model + '　·　当前只配置了这一个模型。会话仅在本次运行期间保留。',
              { variant: 'panel' },
            ),
          ],
        ]
        : []),
      toolbar(
        'chat-input-row',
        [
          input({
            id: 'chat-input',
            label: tasks
              ? '描述任务，生成待办清单'
              : harness
                ? hero
                  ? '描述你想要构建的内容, / 调用指令, @ 文件或对话'
                  : '发消息或创建任务, / 调用指令'
                : '发消息或创建任务，输入 /todo 生成清单',
            disabled: busy,
            style: { multiline: true, draftKey: current, sendModifier: prefs.modifier },
          }),
          ...(harness
            ? [
              button({
                id: 'composer-add',
                label: '添加文件或调用指令',
                variant: 'composerAdd',
                icon: 'add',
                style: { ariaLabel: '添加文件或调用指令' },
                press: () => {
                  toggle('add')
                },
              }),
              button({
                id: 'permission',
                label: '工作区内修改',
                variant: 'permission',
                icon: 'permission',
                press: () => {
                  toggle('permissions')
                },
              }),
            ]
            : []),
          button({
            id: 'chat-mode',
            icon: tasks ? 'tasks' : 'messages',
            label: tasks ? '待办模式' : harness ? '标准模式' : '对话模式',
            variant: 'mode',
            disabled: busy,
            selected: tasks,
            press() {
              pop = ''
              modes = !modes
              info = false
              refresh()
            },
          }),
          button({
            id: 'chat-model',
            label: model,
            variant: 'model',
            selected: info,
            press() {
              pop = ''
              info = !info
              modes = false
              refresh()
            },
          }),
          ...(busy
            ? [
              button({
                id: 'chat-stop',
                label: '停止生成',
                style: { ariaLabel: '停止生成' },
                icon: 'stop',
                variant: 'stop',
                disabled: workspace.canStop === false,
                press: () => workspace.stop(),
              }),
            ]
            : []),
          button({
            id: 'chat-send',
            label: '发送',
            style: { ariaLabel: '发送' },
            icon: 'send',
            submitFor: 'chat-input',
            disabled: busy || workspace.canSend === false,
            press(value) {
              if (workspace.hasModel === false) {
                modelSettings()
                return { accepted: false, reason: 'missing-model' }
              }
              pop = ''
              trace = !!prefs.keepTrace && !prefs.hideTrace
              modes = info = false
              return session.send(
                tasks && !value?.startsWith('/todo') ? '/todo ' + (value ?? '') : value,
              )
            },
          }),
        ],
        { variant: 'composer' },
      ),
      [
        label(
          'session-status',
          busy
            ? '正在生成…'
            : messages.length
              ? String(messages.filter(m => m.role === 'user').length) +
                ' 轮 · ' +
                String(messages.length) +
                ' 条消息'
              : prefs.modifier
                ? '⌘ / Ctrl + Enter 发送'
                : 'Enter 发送，Shift + Enter 换行',
          { variant: 'statusLine' },
        ),
      ],
    ]
    return [
      {
        id: 'page',
        kind: 'View',
        children: parts.map(p => p[0].id),
        style: { variant: 'page', phase: hero ? 'hero' : 'docked', flexGrow: 1, gap: 6 },
      },
      ...parts.flat(),
    ]
  }
}
