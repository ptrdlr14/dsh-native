// The host runs in a disposable profile. The native CLI credential stays on disk.
import { createServer } from 'node:http'
import { once } from 'node:events'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtempSync, copyFileSync, rmSync } from 'node:fs'
import { createNative } from '../../../apps/native/main.mjs'
import { semanticTransport } from '../../../apps/native/semantic/transport.mjs'
import * as projects from '../../../apps/native/examples/projects.mjs'
const dir = (process.env.DSH_NATIVE_HOME = mkdtempSync(join(tmpdir(), 'semantic-interop-')))
const server = createServer()
let app
try {
  app = await createNative()
  await app.ctx.plugin(projects)
  await app.ctx.plugin(semanticTransport(server, { directory: dir }))
  server.listen(0, 'localhost')
  await once(server, 'listening')
  const port = server.address().port
  const client = join(dir, 'client.mjs')
  copyFileSync(fileURLToPath(new URL('client.mjs', import.meta.url)), client)
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [client, String(port), join(dir, 'semantic-' + port + '-workspace')],
    { cwd: dir, env: {}, timeout: 12000 },
  )
  console.log(stdout.trim())
} finally {
  server.close()
  try {
    await app?.stop()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
