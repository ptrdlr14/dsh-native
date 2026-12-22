// A trusted Cordis example. Everything the client needs travels as JSON.
import { defineTaskList } from '../semantic/task-list.mjs'
import { defineCollection } from '../semantic/records.mjs'
import { schemas, createTracker } from './project-store.mjs'

export const name = 'example-project-management'
export const inject = ['semantic', 'profileContext']
const ref = (table) => ({ id: 'tracking.' + table, version: 1 })
const column = (key, label, meta = {}) => ({ key, label, ...meta })
const target = (key, label, table) => column(key, label, { target: ref(table) })
const progress = column('progress', '完成进度', { progress: true })
const project = target('project', '所属项目', 'projects')

export function apply(ctx) {
  const store = createTracker(ctx.profileContext.dir)
  function publish(table, title, singular, fields) {
    const operation = {
      input: schemas[table],
      guarded: true,
      run: (command, _signal, op) => store.save(table, command, op),
    }
    defineCollection(
      ctx,
      {
        ...ref(table),
        title,
        singular,
        group: '项目管理',
        primary: 'title',
        fields: [column('title', singular + '名称'), ...fields],
      },
      { list: () => store.list(table), create: operation, update: operation },
    )
  }
  publish('projects', '项目', '项目', [
    target('lead', '负责人', 'members'),
    column('area', '领域', { choices: { client: '客户端', platform: '基础设施', product: '产品' } }),
    progress,
  ])
  publish('tasks', '任务', '任务', [
    project,
    column('due', '截止日期'),
    target('milestone', '里程碑', 'milestones'),
    target('member', '负责人', 'members'),
    column('status', '状态', { choices: { pending: '待开始', active: '进行中', completed: '已完成' } }),
    column('priority', '优先级', { choices: { high: '高', normal: '中', low: '低' } }),
  ])
  publish('milestones', '里程碑', '里程碑', [project, progress])
  publish('members', '成员', '成员', [column('team', '团队')])

  const states = { pending: 'pending', active: 'in_progress', completed: 'completed' }
  defineTaskList(ctx, {
    id: 'tracking.board',
    title: '项目任务',
    dated: true,
    contexts: () => store.list('projects').map(({ id, title }) => ({ id, title })),
    read() {
      const names = new Map(store.list('projects').map((p) => [p.id, p.title]))
      return store.list('tasks').map((row) => ({
        id: row.id,
        revision: row.revision,
        title: row.title,
        context: names.get(row.project),
        contextId: row.project,
        due: row.due,
        status: states[row.status],
        moves: Object.values(states).filter((status) => status !== states[row.status]),
      }))
    },
    guarded: true,
    move({ id, revision, status }, _signal, op) {
      const row = store.list('tasks').find((t) => t.id === id)
      if (!row) return { accepted: false, reason: 'missing' }
      const { title, member, milestone, priority } = row
      return store.save(
        'tasks',
        {
          id,
          revision,
          values: {
            title,
            due: row.due,
            member,
            milestone,
            priority,
            status: status === 'in_progress' ? 'active' : status,
          },
        },
        op,
      )
    },
  })
}
