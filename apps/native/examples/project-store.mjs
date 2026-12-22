// Domain data only. No browser, semantic registry, or component dependencies.
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'

const title = z.string().trim().min(1).max(70)
const link = z.uuid()
export const schemas = {
  members: z.strictObject({ title, team: title }),
  projects: z.strictObject({ title, lead: link, area: z.enum(['client', 'platform', 'product']) }),
  milestones: z.strictObject({ title, project: link }),
  tasks: z.strictObject({
    title,
    milestone: link,
    member: link,
    status: z.enum(['pending', 'active', 'completed']),
    priority: z.enum(['high', 'normal', 'low']),
    due: z.iso.date().optional(),
  }),
}
const tables = Object.keys(schemas)
const limit = 180
const format = z.strictObject(
  Object.fromEntries(
    tables.map((t) => [
      t,
      z.array(schemas[t].extend({ id: link, revision: z.int().positive() })).max(limit),
    ]),
  ),
)

function initial() {
  const data = { members: [], projects: [], milestones: [], tasks: [] }
  function add(type, values) {
    const id = randomUUID()
    data[type].push({ id, revision: 1, ...values })
    return id
  }
  const yuan = add('members', { title: '周元', team: '产品设计' })
  const lan = add('members', { title: '林岚', team: '前端开发' })
  const song = add('members', { title: '宋禾', team: '平台研发' })
  const phone = add('projects', { title: '移动工作台', lead: lan, area: 'client' })
  const service = add('projects', { title: '插件中心', lead: song, area: 'platform' })
  const docs = add('projects', { title: '开发者指南', lead: yuan, area: 'product' })
  const small = add('milestones', { title: '适配窄屏', project: phone })
  const beta = add('milestones', { title: '首轮内测', project: phone })
  const api = add('milestones', { title: '开放插件契约', project: service })
  const guide = add('milestones', { title: '快速入门', project: docs })
  // Seed only a new example profile. Dates are local civil days, without a time zone.
  const now = new Date()
  const month = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0')
  const days = ['03', '08', '16', '19', '24']
  function task(title, milestone, member, status, priority) {
    const day = days[data.tasks.length]
    add('tasks', {
      title,
      milestone,
      member,
      status,
      priority,
      ...(day ? { due: month + '-' + day } : {}),
    })
  }
  task('调整输入区布局', small, lan, 'completed', 'high')
  task('复核字号与间距', small, yuan, 'completed', 'normal')
  task('测试离线重连', beta, song, 'active', 'high')
  task('验证动态装卸', api, song, 'completed', 'high')
  task('完善表单提示', api, lan, 'pending', 'normal')
  task('编写安装示例', guide, yuan, 'active', 'low')
  return data
}
const refused = (reason) => ({ accepted: false, reason })
function valid(data) {
  const ids = new Set(tables.flatMap((table) => data[table].map((r) => r.id)))
  if (ids.size !== tables.reduce((n, t) => n + data[t].length, 0)) return false
  const has = (table, id) => data[table].some((item) => item.id === id)
  return (
    data.projects.every((p) => has('members', p.lead)) &&
    data.milestones.every((m) => has('projects', m.project)) &&
    data.tasks.every((t) => has('milestones', t.milestone) && has('members', t.member))
  )
}
function progress(items) {
  if (!items.length) return 0
  return Math.round((100 * items.filter((t) => t.status === 'completed').length) / items.length)
}
export function createTracker(directory) {
  const path = join(directory, 'example-projects.json')
  const persist = (next, operation) => {
    const staging = path + '.' + randomUUID()
    try {
      writeFileSync(staging, JSON.stringify(next, null, 2) + '\n', { mode: 0o600, flag: 'wx' })
      const commit = () => renameSync(staging, path)
      if (operation) operation.commit(commit)
      else commit()
    } finally {
      rmSync(staging, { force: true })
    }
  }
  const fresh = !existsSync(path)
  let data = format.parse(fresh ? initial() : JSON.parse(readFileSync(path, 'utf8')))
  if (!valid(data)) throw Error('Invalid relationships in local example')
  if (fresh) persist(data)
  function list(type) {
    const rows = data[type]
    if (type === 'milestones')
      return rows.map((m) => ({
        ...m,
        progress: progress(data.tasks.filter((t) => t.milestone === m.id)),
      }))
    const parents = new Map(data.milestones.map((m) => [m.id, m.project]))
    if (type === 'projects')
      return rows.map((p) => ({
        ...p,
        progress: progress(data.tasks.filter((t) => parents.get(t.milestone) === p.id)),
      }))
    if (type === 'tasks') return rows.map((t) => ({ ...t, project: parents.get(t.milestone) }))
    return rows.map((r) => ({ ...r }))
  }
  function save(type, { values, id, revision }, operation) {
    const parsed = schemas[type].safeParse(values)
    if (!parsed.success) return refused('invalid')
    const rows = data[type].slice()
    const index = id ? rows.findIndex((row) => row.id === id) : rows.length
    if (index < 0) return refused('missing')
    if (id && rows[index].revision !== revision) return refused('conflict')
    if (!id && rows.length >= limit) return refused('limit')
    const row = { ...parsed.data, id: id ?? randomUUID(), revision: id ? revision + 1 : 1 }
    rows[index] = row
    const next = { ...data, [type]: rows }
    if (!valid(next)) return refused('reference')
    try {
      persist(next, operation)
    } catch {
      return refused('write')
    }
    data = next
    return { id: row.id, revision: row.revision }
  }
  return { list, save }
}
