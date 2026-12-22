import { taskView } from '../semantic/task-views.mjs'
// A late, independent contributor that reuses the installed statistics renderer.
export const { name, inject, apply } = taskView(
  'delivery-meter',
  '项目交付仪表',
  'statistics.v1',
  ['task-context.v1'],
  12,
  { accept: ['context'] },
)
