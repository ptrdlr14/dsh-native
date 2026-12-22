// An independent, two-state checklist. No import of either of the other sources.
import { existsSync, readFileSync, writeFileSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { defineTaskList } from '../semantic/task-list.mjs'

export const name = 'example-release-checks'
export const inject = ['profileContext', 'semantic']
const checks = z.array(
  z.strictObject({
    key: z.string(),
    label: z.string(),
    checked: z.boolean(),
    generation: z.int().positive(),
  }),
)
export function apply(ctx) {
  const path = join(ctx.profileContext.dir, 'release-checks.json')
  let rows = existsSync(path)
    ? checks.parse(JSON.parse(readFileSync(path, 'utf8')))
    : [
        { key: 'review', label: '核对版本号与更新日志', checked: true, generation: 1 },
        { key: 'verify', label: '验证动态装卸', checked: false, generation: 1 },
        { key: 'backup', label: '确认回滚步骤', checked: false, generation: 1 },
      ]
  defineTaskList(ctx, {
    id: 'release.checks',
    title: '发布自查',
    read: () =>
      rows.map((r) => ({
        id: r.key,
        title: r.label,
        revision: r.generation,
        status: r.checked ? 'completed' : 'pending',
        moves: [r.checked ? 'pending' : 'completed'],
      })),
    move({ id, status, revision }) {
      const previous = rows.find((r) => r.key === id)
      if (!previous || previous.generation !== revision) return { accepted: false, reason: 'conflict' }
      if (status === 'in_progress') return { accepted: false, reason: 'unsupported' }
      const next = rows.map((r) =>
        r === previous ? { ...r, checked: status === 'completed', generation: r.generation + 1 } : r,
      )
      const tmp = path + '.' + randomUUID()
      try {
        writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
        renameSync(tmp, path)
      } catch {
        return { accepted: false, reason: 'write' }
      } finally {
        rmSync(tmp, { force: true })
      }
      rows = next
      return { revision: revision + 1 }
    },
  })
}
