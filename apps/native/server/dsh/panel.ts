import type { Context } from '@deepseek-ai/cordis'
import { input, button } from '../../src/sdk.ts'
import type { UiComponent } from '../../src/plugin.ts'
import { rejected } from '../../src/actions.ts'
import type { ActionReturn } from '../../src/ir.ts'
import type { GoalView } from '@deepseek-ai/dsh-goal/types'

export const name = 'native-session'

type Goal = Pick<GoalView, 'id' | 'phase' | 'revision' | 'objective'>
type PanelState = {
  active: boolean
  disabled: boolean
  goal?: Goal | null
  turns?: number
  steps?: number
  change(
    op: 'create' | 'pause' | 'resume' | 'complete',
    input: { objective: string } | Pick<Goal, 'id' | 'revision'>,
  ): ActionReturn
}

export function projected(ctx: Context) {
  const surface = ctx.nativeSurface as Context['nativeSurface'] & { goalState(): PanelState }
  mount(ctx, () => surface.goalState(), surface)
}

function mount(ctx: Context, state: () => PanelState, projection: Context['nativeSurface']) {
  const refresh = ctx.ui.page({
    id: 'session',
    title: '会话与目标',
    icon: 'session',
    order: 5,
    purpose: '查看原版 DSH 的会话投影，手动管理目标',
    actions: [
      {
        id: 'goal.create',
        node: 'goal-create',
        label: '创建目标',
        description: '写入当前 DSH 会话的目标',
        input: 'text',
        affects: ['goal'],
      },
      {
        id: 'goal.toggle',
        node: 'goal-toggle',
        label: '切换暂停状态',
        description: '暂停或恢复当前目标',
        affects: ['goal.phase'],
      },
      {
        id: 'goal.complete',
        node: 'goal-complete',
        label: '完成目标',
        description: '将当前目标标为已完成',
        affects: ['goal.phase'],
      },
    ],
    projection: {
      fields: {
        turns: 'count',
        steps: 'count',
        phase: ['active', 'paused', 'complete', 'blocked', 'none'],
      },
      read: () => {
        const { turns, steps, goal } = state()
        return { turns, steps, phase: goal?.phase ?? 'none' }
      },
    },
    render() {
      const { active, goal, turns = 0, steps = 0, disabled, change } = state()
      const mutate = async (...args: Parameters<PanelState['change']>) => {
        const result = await change(...args)
        return result
      }
      const children = ['session-title', 'session-stats', 'session-note']
      const nodes: UiComponent[] = [
        { id: 'page', kind: 'View', children, style: { flexGrow: 1, gap: 16, padding: 20 } },
        {
          id: 'session-title',
          kind: 'Text',
          text: '会话与目标',
          style: { fontSize: 18, fontWeight: 'bold' },
        },
        {
          id: 'session-stats',
          kind: 'Text',
          text: 'DeepSeek Harness   ·   ' + turns + ' 轮对话   /   ' + steps + ' 个模型步骤',
          style: { padding: 14, backgroundColor: '#1a1d27', borderRadius: 8 },
        },
        {
          id: 'session-note',
          kind: 'Text',
          text: active
            ? '目标仅记录在本次会话，不会自动启动后台任务。'
            : '发送第一条聊天消息后即可设置目标。',
        },
      ]
      if (!active) return nodes
      const add = (node: UiComponent) => {
        nodes.push(node)
        children.push(node.id)
      }
      if (goal) {
        const labels = { active: '进行中', paused: '已暂停', complete: '已完成', blocked: '受阻' }
        add({
          id: 'goal-state',
          kind: 'Text',
          text: labels[goal.phase] + ' · v' + goal.revision + '   ' + goal.objective,
        })
        if (goal.phase !== 'complete') {
          const paused = goal.phase === 'paused' || goal.phase === 'blocked'
          add({
            id: 'goal-toggle',
            kind: 'View',
            text: paused ? '恢复目标' : '暂停目标',
            style: { disabled, color: '#82b7ff' },
            events: {
              click: () => mutate(paused ? 'resume' : 'pause', { id: goal.id, revision: goal.revision }),
            },
          })
          add({
            id: 'goal-complete',
            kind: 'View',
            text: '完成目标',
            style: { disabled, color: '#82b7ff' },
            events: {
              click: () => mutate('complete', { id: goal.id, revision: goal.revision }),
            },
          })
          return nodes
        }
      }
      add(input({ id: 'goal-input', label: '输入本轮目标', disabled, style: { flexGrow: 0 } }))
      add(
        button({
          id: 'goal-create',
          label: '创建目标',
          submitFor: 'goal-input',
          disabled,
          style: { backgroundColor: '#2563eb', color: '#fff' },
          press: (value) => {
            if (!value?.trim()) return rejected('invalid')
            return mutate('create', { objective: value.trim() })
          },
        }),
      )
      return nodes
    },
  })
  ctx.effect(() => projection.subscribe(refresh))
}
