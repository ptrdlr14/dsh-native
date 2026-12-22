// Profile-local handles only. Session events are owned by DSH JSONL.
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'

const item = z.strictObject({
  sessionId: z.string().regex(/^native-[a-f0-9-]{36}$/),
  key: z.uuid(),
  route: z.strictObject({ provider: z.string().min(1), model: z.string().min(1) }),
})
const format = z.strictObject({ version: z.literal(1), rows: z.array(item) })

export function journal(ctx) {
  const file = join(ctx.profileContext.dir, 'native-threads.json')
  const saved = existsSync(file) ? format.parse(JSON.parse(readFileSync(file, 'utf8'))).rows : []
  const rows = new Map(saved.map((row) => [row.sessionId, row]))
  if (rows.size !== saved.length || new Set(saved.map((row) => row.key)).size !== saved.length)
    throw Error('Duplicate conversation identity')
  function replace(next) {
    const tmp = file + '.' + randomUUID()
    try {
      writeFileSync(tmp, JSON.stringify({ version: 1, rows: [...next.values()] }), {
        mode: 0o600,
        flag: 'wx',
        flush: true,
      })
      renameSync(tmp, file)
    } finally {
      rmSync(tmp, { force: true })
    }
  }
  return {
    saved,
    async remember(entry) {
      const row = item.parse(entry)
      await ctx.sessionPersistence.flush()
      const next = new Map(rows)
      next.set(row.sessionId, row)
      replace(next)
      rows.set(row.sessionId, row)
    },
    flush: () => ctx.sessionPersistence.flush(),
  }
}
