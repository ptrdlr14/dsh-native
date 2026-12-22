// Adapted from DeepSeek Harness ui-conversation/src/client/skeleton/TodoPanel.tsx.
// Copyright (c) 2026 DeepSeek. MIT, see LICENSE.
import type { Context } from '@deepseek-ai/cordis'
import type { UiComponent } from '../../plugin'
import type { NativeTodo as TodoItem } from '../../contracts.ts'

export const name = 'conversation-todo-dock'
const states = {
  completed: { glyph: '✓', label: '已完成', color: '#6ee7b7' },
  in_progress: { glyph: '◉', label: '进行中', color: '#93c5fd' },
  pending: { glyph: '○', label: '待开始', color: '#cbd5e1' },
}
function progressLabel(todos: TodoItem[]) {
  return (Object.keys(states) as TodoItem['status'][])
    .flatMap((status) => {
      const count = todos.filter(item => item.status === status).length
      return count ? [states[status].label + ' ' + String(count)] : []
    })
    .join(' · ')
}

export function projected(ctx: Context) {
  mount(ctx, () => ctx.nativeSurface.items, ctx.nativeSurface)
}
function mount(
  ctx: Context,
  read: () => TodoItem[] | undefined | null,
  projection: Context['nativeSurface'],
) {
  let collapsed = true
  const collapse = () => {
    collapsed = true
  }
  ctx.on('conversation/turn-start', collapse)
  ctx.on('conversation/reset', collapse)
  const toggle = () => {
    collapsed = !collapsed
    refresh()
  }
  const refresh = ctx.ui.contribute(
    'conversation.input.dock',
    (): UiComponent[] => {
      const todos = read()
      if (!todos?.length) return []
      const cards: UiComponent[] = [
        {
          id: 'todo-panel',
          kind: 'View',
          style: { variant: 'panel', gap: 8, padding: 12, backgroundColor: '#1a2231', borderRadius: 12 },
          children: collapsed ? ['todo-toggle'] : ['todo-toggle', 'todo-list'],
        },
        {
          id: 'todo-toggle',
          kind: 'View',
          text: (collapsed ? '▸ ' : '▾ ') + '任务清单　' + progressLabel(todos),
          style: {
            variant: 'disclosure',
            expanded: !collapsed,
            fontSize: 14,
            fontWeight: 'bold',
            color: '#bcd8ff',
          },
          events: { click: toggle },
        },
      ]
      if (!collapsed) {
        const rows = todos.map(({ content, status }, i): UiComponent => {
          const { glyph, label, color } = states[status]
          return {
            id: 'todo-row-' + String(i),
            kind: 'Text',
            text: glyph + ' ' + label + '　' + content,
            style: { variant: 'status', color, fontSize: 14 },
          }
        })
        cards.push(
          {
            id: 'todo-list',
            kind: 'Scroll',
            children: rows.map(row => row.id),
            style: { variant: 'compact', gap: 6 },
          },
          ...rows,
        )
      }
      return cards
    },
    {
      id: 'todo',
      actions: [
        {
          id: 'todo.toggle',
          node: 'todo-toggle',
          label: '展开或折叠清单',
          description: '改变本轮任务清单的展示状态',
          affects: ['todo.collapsed'],
        },
      ],
      projection: {
        fields: {
          total: 'count',
          completed: 'count',
          inProgress: 'count',
          pending: 'count',
          collapsed: 'flag',
        },
        read: () => {
          const todos = read() ?? []
          const count = (s: string) => todos.filter(t => t.status === s).length
          return {
            total: todos.length,
            completed: count('completed'),
            inProgress: count('in_progress'),
            pending: count('pending'),
            collapsed,
          }
        },
      },
      purpose: '查看本轮任务及完成进度',
      regions: [{ id: 'todo-list', role: 'list', label: '任务条目' }],
    },
  )
  ctx.effect(() => projection.subscribe(refresh))
}
