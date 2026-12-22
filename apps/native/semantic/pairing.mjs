import { randomUUID, randomBytes } from 'node:crypto'

// The pairing code identifies a waiting browser. Only the local workspace
// credential can approve it. That credential never reaches browser JavaScript.
export function pairing() {
  const waiting = new Map(),
    known = new Map()
  const name = (port) => 'dsh-semantic-' + port
  const cookie = (req) =>
    req.headers.cookie
      ?.split(/;\s*/)
      .find((x) => x.startsWith(name(req.socket.localPort) + '='))
      ?.split('=')[1]
  return {
    prepare(req, res) {
      const id = cookie(req)
      if (id && known.has(id)) return
      res.setHeader(
        'Set-Cookie',
        name(req.socket.localPort) + '=' + randomUUID() + '; Path=/semantic/; SameSite=Strict; HttpOnly',
      )
    },
    session(req) {
      return cookie(req)
    },
    wait(id, ws, ready, audience = 'workspace') {
      if (!id || !/^[0-9a-f-]{36}$/.test(id) || waiting.size >= 64) {
        ws.close(1008)
        return
      }
      if (known.get(id)?.has(audience)) {
        ready()
        return
      }
      const code = randomBytes(6).toString('hex')
      const timer = setTimeout(() => {
        waiting.delete(code)
        ws.close(1008)
      }, 120000)
      const remove = () => {
        waiting.delete(code)
        clearTimeout(timer)
      }
      ws.once('close', remove)
      waiting.set(code, () => {
        remove()
        if (ws.readyState !== 1) return false
        const roles = known.get(id) ?? new Set()
        roles.add(audience)
        known.set(id, roles)
        ready()
        return true
      })
      ws.send(JSON.stringify({ type: 'pair', code }))
    },
    approve(code) {
      return waiting.get(code)?.() ?? false
    },
    clear() {
      known.clear()
      waiting.clear()
    },
  }
}
