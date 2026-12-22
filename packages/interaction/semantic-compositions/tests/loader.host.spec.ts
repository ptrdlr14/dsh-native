import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

it('discovers, observes and restores the same profile across two compiled single-root processes', () => {
  const run = (phase: string) => {
    const text = execFileSync(process.execPath, [
      '--import', new URL('./guard.mjs', import.meta.url).href,
      fileURLToPath(new URL('../examples/round.mjs', import.meta.url)), phase,
    ], { cwd: home, env: { ...process.env, DSH_HOME: home }, encoding: 'utf8', timeout: 15000 })
    return JSON.parse(text.trim()) as { id: string; phase: string }
  }
  const home = mkdtempSync(join(tmpdir(), 'dsh-composition-loader-'))
  try {
    const saved = run('create')
    expect(saved).toMatchObject({ phase: 'create', revision: 1, sizes: [1, 2, 1], afterRevoke: 0 })
    expect(run('restore')).toEqual({ ...saved, phase: 'restore' })
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}, 35000)
