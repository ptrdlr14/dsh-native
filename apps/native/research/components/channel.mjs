import { connect } from 'websocket'
import local from './local.mjs'
import { preview } from './research/components/preview.mjs'

export async function openStudy(changed, failed) {
  const origin = 'http://localhost:' + local.port
  const socket = await connect('ws://localhost:' + local.port + '/semantic/v1/preview', {
    headers: { Origin: origin, 'x-preview': local.ticket },
  })
  await socket.write(JSON.stringify({ op: 'hello' }))
  const hello = JSON.parse(await socket.read())
  if (hello.type !== 'ready' || hello.role !== 'preview') throw Error('Preview denied')
  const pending = new Map()
  let serial = 0,
    active,
    closed = false
  let sending = Promise.resolve()
  function request(op, args) {
    if (closed || !['observe', 'unobserve', 'describe'].includes(op))
      return Promise.resolve({ ok: false, error: 'denied' })
    return new Promise(resolve => {
      const requestId = ++serial
      pending.set(requestId, resolve)
      sending = sending.then(() => socket.write(JSON.stringify({ op, ...args, requestId }))).catch(close)
    })
  }
  function close() {
    if (closed) return
    closed = true
    active?.stop()
    socket.dispose()
    for (const reply of pending.values()) reply({ ok: false, error: 'retired' })
    pending.clear()
    failed()
  }
  async function listen() {
    while (!closed) {
      const frame = JSON.parse(await socket.read())
      if (frame.type === 'result') {
        pending.get(frame.requestId)?.(frame)
        pending.delete(frame.requestId)
      } else active?.event(frame)
    }
  }
  void listen().catch(close)
  function select(key) {
    if (closed) return
    active?.stop()
    changed([])
    active = preview(local.fixtures[key].layout, request, changed)
    void active.start().catch(close)
  }
  return { select, close }
}
