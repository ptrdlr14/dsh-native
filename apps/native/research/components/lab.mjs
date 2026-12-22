import { readFileSync, existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { host } from './host.mjs'
import { pairing } from '../../semantic/pairing.mjs'
import { servePages } from '../../semantic/pages.mjs'
import { semanticTransport } from '../../semantic/transport.mjs'

const native = process.argv.includes('--macos')
const agent = process.argv.includes('--agent') && !native
const fixtures = Object.fromEntries(
  ['project', 'required', 'delivery', 'split'].map(key => {
    const { layout, definitions } = JSON.parse(
      readFileSync(new URL(key + '.json', import.meta.url), 'utf8'),
    )
    return [key, { layout, definitions }]
  }),
)
await host(async ({ ctx, home, views }) => {
  await ctx.plugin(await import('../../examples/meter.mjs'))
  const auth = pairing()
  const pages = servePages(auth)
  const server = createServer((req, res) => {
    if (req.url === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'x-frame-options': 'DENY' })
      return res.end(readFileSync(new URL('./index.html', import.meta.url)))
    }
    if (req.url === '/cases.json') {
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end(JSON.stringify(fixtures))
    }
    pages(req, res)
  })
  try {
    server.listen(0, 'localhost')
    await once(server, 'listening')
    const { port } = server.address()
    const directory = native ? join(home, 'credentials') : join(homedir(), '.cache', 'cordis-ui-native')
    if (
      existsSync(join(directory, 'nsh', String(port))) ||
      ['progress', 'operator', 'workspace', 'desktop', 'reader'].some(r =>
        existsSync(join(directory, 'semantic-' + port + '-' + r)),
      )
    )
      throw Error('Credential already exists')
    const ticket = randomUUID()
    const testAuth = {
      session(req) {
        return req.url === '/semantic/v1/preview' && req.headers['x-preview'] === ticket ? ticket : ''
      },
      wait(id, ws, ready) {
        if (id === ticket) ready()
        else ws.close(1008)
      },
      clear() {},
    }
    await ctx.plugin(semanticTransport(server, { pairing: native ? testAuth : auth, directory, views }))
    if (native) {
      const { checkNative } = await import('./native.mjs')
      await checkNative(home, port, ticket, fixtures, process.argv.includes('--run'))
      return
    }
    console.log('http://localhost:' + port + (agent ? '/semantic/workspace/' : '/'))
    await new Promise(resolve => {
      for (const sig of ['SIGINT', 'SIGHUP', 'SIGTERM']) process.on(sig, resolve)
    })
  } finally {
    server.close()
  }
},agent)
