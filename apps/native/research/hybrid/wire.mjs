import { mixed } from './session.mjs'

// The research clients share the Studio subscription sequence and local selection logic.
export function channel(socket, { plan, schema }, hello, draw, pair, closed) {
  const pending = new Map()
  let serial = 0,
    stopped = false
  const client = mixed(
    plan,
    schema,
    (op, args) => {
      if (stopped) return Promise.resolve({ ok: false, error: 'closed' })
      return new Promise(resolve => {
        const requestId = ++serial
        pending.set(requestId, resolve)
        socket.send(JSON.stringify({ op, ...args, requestId }))
      })
    },
    draw,
  )
  function close() {
    if (stopped) return
    stopped = true
    client.stop()
    for (const fn of pending.values()) fn({ ok: false, error: 'closed' })
    pending.clear()
    socket.close()
    closed()
  }
  socket.onopen = () => socket.send(JSON.stringify({ op: 'hello', ...hello }))
  socket.onclose = close
  socket.onerror = close
  socket.onmessage = ({ data }) => {
    if (stopped) return
    try {
      const frame = JSON.parse(data)
      if (frame.type === 'pair') pair(frame.code)
      else if (frame.type === 'ready') {
        if (frame.role !== (hello.token ? 'nsh' : 'studio')) throw Error('Unexpected role')
        void client.start().catch(close)
      } else if (frame.type === 'result') {
        pending.get(frame.requestId)?.(frame)
        pending.delete(frame.requestId)
      } else client.event(frame)
    } catch {
      close()
    }
  }
  return { close, run: client.run, clear: client.clear }
}
