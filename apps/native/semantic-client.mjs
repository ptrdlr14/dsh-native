// Standalone client, Node 22+ with built-in WebSocket. No DSH or UI imports.
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export async function openSemantic({
  port = 5180,
  role = 'progress',
  directory = join(homedir(), '.cache', 'cordis-ui-native'),
  onEvent = () => {},
  signal,
  versions,
  features,
} = {}) {
  if (
    !['progress', 'operator', 'workspace', 'desktop', 'reader'].includes(role) ||
    !Number.isInteger(port) ||
    port <= 0 ||
    port > 65535
  )
    throw Error('Invalid endpoint')
  const token = readFileSync(join(directory, 'semantic-' + port + '-' + role), 'utf8').trim()
  return connectSemantic({ port, token, onEvent, signal, versions, features, expectedRole: role })
}

export function connectSemantic({
  port,
  token,
  onEvent = () => {},
  signal,
  versions,
  features,
  expectedRole,
}) {
  const socket = new WebSocket('ws://localhost:' + port + '/semantic/v1')
  const pending = new Map()
  const cursors = new Map()
  let negotiated
  function release(subscription) {
    if (!cursors.delete(subscription)) return
    return request('unobserve', { subscription })
  }
  async function watch(ref, change, end = () => {}) {
    const reply = await request('observe', { ref })
    if (!reply.ok) throw Error(reply.error)
    const { subscription, seq, value } = reply.data
    if (seq !== 0 || typeof subscription !== 'string' || cursors.has(subscription)) {
      close()
      throw Error('invalid baseline')
    }
    cursors.set(subscription, { change, end, seq })
    return { value, subscription, close: () => release(subscription) }
  }
  let serial = 0
  const close = () => socket.close()
  const closed = new Promise((resolve) => socket.addEventListener('close', resolve, { once: true }))
  const request = (op, params = {}) =>
    new Promise((resolve, reject) => {
      if (socket.readyState !== WebSocket.OPEN) throw Error('offline')
      const requestId = ++serial
      const data = JSON.stringify({ ...params, op, requestId })
      if (Buffer.byteLength(data) > (negotiated?.limits?.frame ?? 65536)) throw Error('limit')
      pending.set(requestId, { resolve, reject })
      socket.send(data)
    })
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(close, 5000)
    const lost = () => {
      clearTimeout(timeout)
      signal?.removeEventListener('abort', close)
      reject(Error('connection rejected'))
      for (const call of pending.values()) call.reject(Error('connection lost; outcome unknown'))
      pending.clear()
      const ended = [...cursors.values()]
      cursors.clear()
      for (const cursor of ended) cursor.end('disconnected')
    }
    socket.addEventListener('close', lost)
    socket.addEventListener('error', lost)
    socket.addEventListener('open', () =>
      socket.send(JSON.stringify({ op: 'hello', token, versions, features })),
    )
    socket.addEventListener('message', ({ data }) => {
      const frame = JSON.parse(data)
      if (frame.type === 'ready') {
        if (
          negotiated ||
          frame.protocol !== 1 ||
          !(versions ?? [1]).includes(frame.protocol) ||
          (expectedRole && frame.role !== expectedRole)
        )
          return close()
        clearTimeout(timeout)
        negotiated = frame
        resolve({
          request,
          watch,
          close,
          closed,
          role: frame.role,
          protocol: 1,
          features: frame.features ?? [],
          limits: frame.limits,
        })
      } else if (frame.type === 'result') {
        pending.get(frame.requestId)?.resolve(frame)
        pending.delete(frame.requestId)
      } else if (cursors.has(frame.subscription)) {
        const cursor = cursors.get(frame.subscription)
        if (frame.type === 'end') {
          cursors.delete(frame.subscription)
          cursor.end(frame.reason)
        } else if (frame.type !== 'update' || frame.seq !== cursor.seq + 1) {
          void release(frame.subscription)?.catch(close)
          cursor.end('gap')
        } else {
          cursor.seq = frame.seq
          cursor.change(frame.value, frame.seq)
        }
      } else onEvent(frame)
    })
    if (signal?.aborted) close()
    else signal?.addEventListener('abort', close, { once: true })
  })
}

// Match the domain contract, never a localized label, list index or a saved ref.
// A caller must disambiguate multiple implementations before invoking one.
export async function findActions(client, trait) {
  const reply = await client.request('discover')
  if (!reply.ok) throw Error(reply.error)
  const matches = reply.data.entries.filter(
    (e) =>
      e.kind === 'command' &&
      e.implements.includes('typert-action.v1') &&
      (!trait || e.implements.includes(trait)),
  )
  return Promise.all(
    matches.map(async (entry) => {
      const described = await client.request('describe', { ref: entry.ref })
      if (!described.ok) throw Error(described.error)
      return described.data
    }),
  )
}

export async function invokeAction(client, trait, input) {
  if (!trait) throw Error('missing-trait')
  const matches = await findActions(client, trait)
  if (matches.length !== 1) throw Error(matches.length ? 'ambiguous-trait' : 'unavailable')
  return client.request('invoke', { ref: matches[0].ref, input })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode = 'list', index = '1', name = 'projects'] = process.argv.slice(2)
  if (!['list', 'watch', 'describe', 'progress', 'pair', 'inspect', 'example', 'actions'].includes(mode))
    throw Error(
      'Use list, watch, describe, progress, pair, inspect, actions [trait] or example load|unload|status [projects|checks|kanban|calendar|statistics|navigator|detail|meter|presets|labels|reviewer]',
    )
  const print = (value) => console.log(JSON.stringify(value, null, 2))
  const watching = new Set()
  async function follow(entries) {
    for (const e of entries) {
      if (e.id !== 'dsh.session.tasks' || watching.has(e.ref)) continue
      watching.add(e.ref)
      print({ subject: e.subject, snapshot: await client.request('observe', { ref: e.ref }) })
    }
    for (const ref of watching) if (!entries.some((e) => e.ref === ref)) watching.delete(ref)
  }
  const client = await openSemantic({
    role: ['pair', 'inspect', 'example', 'actions'].includes(mode)
      ? 'workspace'
      : mode === 'progress'
        ? 'operator'
        : 'progress',
    port: Number(process.env.NATIVE_PORT ?? 5180),
    onEvent: (event) => {
      print(event)
      if (event.value?.entries) void follow(event.value.entries).catch(() => client.close())
    },
  })
  process.once('SIGINT', client.close)
  try {
    if (mode === 'actions') {
      const matches = await findActions(client, process.argv[3])
      print(
        matches.map(({ title, contract }) => ({
          title,
          origin: contract.origin,
          traits: contract.traits,
          inputs: Object.keys(contract.input.properties),
        })),
      )
    } else if (mode === 'example') {
      const result = await client.request('example', { operation: index, name })
      if (!result.ok) throw Error('Example operation failed: ' + result.error)
      print(result.data)
    } else if (mode === 'pair' || mode === 'inspect') {
      const response = await client.request(mode, mode === 'pair' ? { code: index } : {})
      if (!response.ok) throw Error('请求未获准，配对码可能已过期')
      print(mode === 'pair' ? '配对完成' : response.data)
    } else {
      const result = await client.request(
        mode === 'watch' ? 'observe' : 'discover',
        mode === 'watch' ? { ref: 'catalog' } : {},
      )
      const catalog = mode === 'watch' ? result.data.value : result.data
      const sessions = catalog.entries.filter((e) => e.id === 'dsh.session')
      if (mode === 'list' || mode === 'watch') print(catalog)
      else if (!sessions[Number(index) - 1])
        throw Error('请先打开并发送一条消息，或选择有效的会话序号。')
      const target = sessions[Number(index) - 1]
      for (const e of catalog.entries) {
        if (mode === 'describe' && e.subject === target.subject)
          print(await client.request('describe', { ref: e.ref }))

        if (mode === 'progress' && e.subject === target.subject && e.id === 'dsh.command.progress')
          print(await client.request('invoke', { ref: e.ref, input: {} }))
      }
      if (mode === 'watch') {
        await follow(catalog.entries)
        await client.closed
      }
    }
  } finally {
    client.close()
  }
}
