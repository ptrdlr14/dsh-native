import { createWorkspaceView } from './workspace.ts'
import type { Context } from '@deepseek-ai/cordis'

export const name = 'chat'
export const inject = ['ui', 'nativeSurface']
export function apply(ctx: Context) {
  const session = ctx.nativeSurface
  const render = createWorkspaceView(
    session,
    session.workspace,
    () => {
      refresh()
    },
    (id) => {
      ctx.ui.navigate(id)
    },
  )
  const refresh = ctx.ui.page({
    id: 'chat',
    title: '对话',
    icon: 'messages',
    order: 0,
    purpose: '向当前模型提问，查看回复和本轮任务',
    keywords: ['对话', '消息', '待办'],
    regions: [
      { id: 'chat-list', role: 'log', label: '消息记录' },
      { id: 'chat-input-row', role: 'form', label: '消息输入' },
    ],
    slots: { 'conversation.input.dock': { parent: 'page', before: 'chat-input-row' } },
    actions: [
      {
        id: 'chat.send',
        node: 'chat-send',
        label: '发送消息',
        description: '把输入发送到当前模型或匹配的工具',
        input: 'text',
        external: true,
        affects: ['conversation.messages', 'conversation.pending'],
      },
      {
        id: 'chat.stop',
        node: 'chat-stop',
        label: '停止生成',
        description: '取消本轮模型请求',
        affects: ['conversation.pending'],
      },
    ],
    projection: {
      fields: { messages: 'count', pending: 'flag', hasError: 'flag', model: ['selfhost/qwen'] },
      read: () => session.summary,
    },
    render,
  })
  ctx.effect(() => session.subscribe(refresh))
  ctx.effect(() => () => {
    session.leaveChat()
  })
}
