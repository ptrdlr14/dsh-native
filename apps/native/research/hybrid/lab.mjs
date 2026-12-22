import { createServer } from 'node:http'
import { once } from 'node:events'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { host, validate } from './host.mjs'
import { semanticTransport } from '../../semantic/transport.mjs'
import { pairing } from '../../semantic/pairing.mjs'
import { rendererFiles, servePages } from '../../semantic/pages.mjs'
import sample from './evidence/one.json' with { type: 'json' }
import { parseArgs } from 'node:util'
import { hash } from '../../semantic/read-plan.mjs'

const { values } = parseArgs({
  options: {
    macos: { type: 'boolean' },
    run: { type: 'boolean' },
    studio: { type: 'boolean' },
    proposal: { type: 'string' },
    confirm: { type: 'string' },
  },
})
const native = values.macos
const review = values.proposal === undefined ? sample : JSON.parse(readFileSync(values.proposal, 'utf8'))
if (
  (values.proposal !== undefined || values.confirm !== undefined) &&
  (!values.proposal || values.confirm !== hash(review))
)
  throw Error('Review the exact proposal and pass its digest using --confirm')
const read = name => readFileSync(new URL(name, import.meta.url), 'utf8')
await host(async ({ ctx, home }) => {
  const approved = await validate(ctx, review)
  const auth = pairing()
  const files = rendererFiles()
  for (const name of ['web', 'session', 'wire'])
    files.set(
      '/semantic/hybrid/' + name + '.mjs',
      read(name + '.mjs').replaceAll("'../../semantic/", "'../studio/"),
    )
  files.set('/semantic/studio/numeric.mjs', read('../../semantic/numeric.mjs'))
  files.set('/semantic/hybrid/approved.mjs', 'export default ' + JSON.stringify(approved))
  const pages = servePages(auth, files)
  const server = createServer((req, res) => {
    if (req.url !== '/semantic/hybrid/') return pages(req, res)
    auth.prepare(req, res)
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Frame-Options': 'DENY',
    })
    res.end(read('index.html'))
  })
  try {
    server.listen(0, 'localhost')
    await once(server, 'listening')
    const { port } = server.address()
    const directory = join(homedir(), '.cache', 'cordis-ui-native')
    if (
      existsSync(join(directory, 'nsh', String(port))) ||
      ['operator', 'progress', 'workspace', 'desktop', 'reader'].some(role =>
        existsSync(join(directory, 'semantic-' + port + '-' + role)),
      )
    )
      throw Error('Credential already exists')
    await ctx.plugin(semanticTransport(server, { pairing: auth }))
    if (native) {
      const { launch } = await import('./native.mjs')
      return await launch(home, port, approved, values.run)
    }
    if (values.studio) {
      const peer = ctx.semantic.connect({ role: 'workspace', studio: true, relations: true }, () => {})
      try {
        const { id, ...layout } = approved.plan.layout
        const save = (await peer.request({ op: 'discover' })).data.entries.find(
          e => e.id === 'task-layout.save',
        )
        const response = await peer.request({
          op: 'invoke',
          ref: save.ref,
          input: { ...layout, revision: 0 },
        })
        if (!response.ok) throw Error(response.error)
        console.log('http://localhost:' + port + '/semantic/studio/#' + response.data.id)
      } finally {
        peer.close()
      }
    } else console.log('http://localhost:' + port + '/semantic/hybrid/')
    await new Promise(resolve => {
      for (const s of ['SIGHUP', 'SIGTERM', 'SIGINT']) process.on(s, resolve)
    })
  } finally {
    server.close()
  }
})
