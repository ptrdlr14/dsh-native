import { exampleControl } from './example-control.mjs'

// Each view contribution is independently owned by its Cordis fiber. The wire
// contract selects a local renderer, never a script URL supplied by a peer.
export function taskView(id, title, renderer, requires = [], order = 100, ports = {}) {
  const spec = { renderer, requires: ['tasks.v1', ...requires], order, ...ports }
  return {
    name: 'task-view-' + id,
    inject: ['semantic'],
    apply(ctx) {
      ctx.semantic.define({
        id: 'task-view.' + id,
        version: 1,
        title,
        global: true,
        workspace: true,
        relation: 'presents',
        contract: { read: { implements: ['view.v1', 'task-view.v1'], view: spec } },
        read: () => spec,
      })
    },
  }
}
export async function installTaskViews(ctx) {
  const controls = new Map()
  for (const [key, definition] of [
    [
      'navigator',
      taskView('navigator', '项目选择', 'navigator.v1', ['task-context.v1'], 5, { publish: 'context' }),
    ],
    ['statistics', taskView('statistics', '完成概览', 'statistics.v1', [], 10, { accept: ['context'] })],
    [
      'kanban',
      taskView('kanban', '状态看板', 'kanban.v1', [], 20, { accept: ['context'], publish: 'task' }),
    ],
    ['detail', taskView('detail', '任务详情', 'detail.v1', [], 25, { accept: ['task'] })],
    [
      'calendar',
      taskView('calendar', '截止日历', 'calendar.v1', ['task-due.v1'], 30, {
        accept: ['context', 'task'],
      }),
    ],
  ]) {
    const control = exampleControl(ctx, async () => definition)
    if (!(await control('load')).ok) throw Error('Could not activate ' + key)
    controls.set(key, control)
  }
  return controls
}
