import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { createNative } from './main.mjs'
import { defineTaskList } from './semantic/task-list.mjs'
import { installTaskViews } from './semantic/task-views.mjs'
import { semanticTransport } from './semantic/transport.mjs'

const run = promisify(execFile)
const home = mkdtempSync(join(tmpdir(), 'native-demand-'))
const server = createServer()
const seen = new Set()
let app
try {
  const binary = join(home, 'demand')
  await run(
    'swiftc',
    [
      '-parse-as-library',
      '-swift-version',
      '5',
      '-target',
      process.arch === 'arm64' ? 'arm64-apple-macos14.0' : 'x86_64-apple-macos14.0',
      'Connection.swift',
      'Workspace.swift',
      'Board.swift',
      'tests/Demand.swift',
      '-o',
      binary,
    ],
    { cwd: fileURLToPath(new URL('./macos/', import.meta.url)) },
  )
  app = await createNative({ home, name: 'isolated' })
  await installTaskViews(app.ctx)
  const source = (n) => ({ id: 'source.' + n, version: 1 })
  await app.ctx.plugin({
    name: 'demand-test',
    inject: ['semantic'],
    apply(ctx) {
      for (let n = 0; n < 100; n++)
        defineTaskList(ctx, {
          ...source(n),
          title: 'Source ' + n,
          contexts: () => [{ id: 'one', title: 'One' }],
          read() {
            seen.add(n)
            return [
              {
                id: 'item',
                revision: 1,
                title: 'item-' + n,
                contextId: 'one',
                status: 'pending',
                moves: [],
              },
            ]
          },
        })
    },
  })
  const result = await app.ctx.semanticCompositions.save(
    'task-layout',
    {
      revision: 0,
      title: 'Scoped boards',
      parts: [92, 97].map((n) => ({
        id: 'task-view.kanban',
        version: 1,
        instance: randomUUID(),
        context: { source: source(n), id: 'one' },
      })),
    },
    () => undefined,
    new AbortController().signal,
  )
  assert.ok(result.id)
  server.listen(0, 'localhost')
  await once(server, 'listening')
  const port = String(server.address().port)
  for (const role of ['operator', 'workspace', 'desktop', 'progress', 'reader'])
    assert.ok(
      !existsSync(join(homedir(), '.cache', 'cordis-ui-native', 'semantic-' + port + '-' + role)),
    )
  await app.ctx.plugin(semanticTransport(server))
  const { stdout } = await run(binary, [port, result.id], { timeout: 30000 })
  assert.deepEqual([...seen].sort(), [92, 97])
  console.log(stdout.trim())
} finally {
  await app?.stop()
  server.close()
  rmSync(home, { recursive: true, force: true })
}
