// Two independent boots of a disposable Profile. The child knows only this
// package's compiled dependencies, never the Native app or its web assets.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const home = mkdtempSync(join(tmpdir(), 'dsh-semantic-host-'))
try {
  for (const phase of ['create', 'restore']) {
    execFileSync(process.execPath, [fileURLToPath(new URL('./round.mjs', import.meta.url)), phase], {
      cwd: home,
      env: { ...process.env, DSH_HOME: home },
      stdio: 'inherit',
      timeout: 20000,
    })
  }
} finally {
  rmSync(home, { recursive: true, force: true })
}
