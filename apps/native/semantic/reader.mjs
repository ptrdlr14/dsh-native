import { createBoard } from '../board/board.mjs'

const find = (selector) => document.querySelector(selector)
const source = find('#sources'),
  project = find('#projects'),
  status = find('#status')
const socket = new WebSocket('/semantic/v1/reader')
const pending = new Map()
let requestId = 0,
  cursor,
  catalog,
  selected
function request(op, fields) {
  if (socket.readyState !== WebSocket.OPEN) return Promise.reject(Error('offline'))
  return new Promise((resolve) => {
    pending.set(++requestId, resolve)
    socket.send(JSON.stringify({ op, requestId, ...fields }))
  })
}
const board = createBoard(request, ({ sources }) => {
  const previous = selected
  selected = sources[0]
  const id = previous?.entry.ref === selected?.entry.ref ? project.value : ''
  project.replaceChildren(
    new Option('全部项目', ''),
    ...(selected?.contexts ?? []).map((c) => new Option(c.title, c.id)),
  )
  if (id) {
    if (!selected?.contexts?.some((c) => c.id === id)) project.add(new Option('项目不可用', id))
    project.value = id
  }
  draw()
})
function choose() {
  board.acceptCatalog({
    revision: catalog.revision,
    entries: catalog.entries.filter((e) => e.ref === source.value),
  })
}
function sync(data) {
  const old = source.value
  if (
    !Array.isArray(data.entries) ||
    data.entries.some((e) => e.kind !== 'resource' || !e.implements.includes('tasks.v1'))
  )
    return socket.close()
  catalog = data
  source.replaceChildren(...data.entries.map((e) => new Option(e.title, e.ref)))
  if (data.entries.some((e) => e.ref === old)) source.value = old
  else if (old || source.dataset.lost) {
    source.dataset.lost = 'true'
    source.add(new Option('重新选择来源', ''))
    source.value = ''
  } else if (!source.value) source.add(new Option('暂无来源', ''))
  choose()
}
function draw() {
  const rows = (selected?.rows ?? []).filter((row) => !project.value || row.contextId === project.value)
  const done = rows.filter((r) => r.status === 'completed').length
  const percent = rows.length ? Math.round((100 * done) / rows.length) : 0
  find('#completed').textContent = done + ' / ' + rows.length
  find('#percent').textContent = percent + '%'
  find('progress').value = percent
  const list = find('#list')
  list.replaceChildren()
  for (const row of rows) {
    const item = document.createElement('article'),
      info = document.createElement('div')
    const label = document.createElement('small')
    label.textContent = [row.context, row.due].filter(Boolean).join(' · ')
    info.append(row.title, label)
    item.dataset.state = row.status
    const state = document.createElement('small')
    state.textContent = { pending: '待办', in_progress: '进行中', completed: '已完成' }[row.status]
    item.append(document.createElement('i'), info, state)
    list.append(item)
  }
  if (!rows.length)
    list.textContent =
      selected?.state === 'loading'
        ? '正在同步…'
        : selected?.state === 'unavailable'
          ? '来源暂不可用'
          : '当前范围暂无任务'
}
source.onchange = () => {
  delete source.dataset.lost
  choose()
}
project.onchange = draw
find('#retry').onclick = () => location.reload()
socket.onopen = () =>
  socket.send(JSON.stringify({ op: 'hello', versions: [1], features: ['catalog.v1', 'snapshot.v1'] }))
socket.onmessage = async ({ data }) => {
  try {
    const frame = JSON.parse(data)
    if (frame.type === 'pair') {
      find('#pair').hidden = false
      find('code').textContent = frame.code
      status.textContent = '等待配对'
    } else if (frame.type === 'ready') {
      if (frame.role !== 'reader' || frame.protocol !== 1 || !frame.features?.includes('snapshot.v1'))
        return socket.close()
      find('#pair').hidden = true
      find('code').textContent = ''
      const reply = await request('observe', { ref: 'catalog' })
      if (!reply.ok || reply.data.seq !== 0) return socket.close()
      cursor = reply.data
      status.textContent = '已连接'
      find('main').hidden = false
      sync(cursor.value)
    } else if (frame.type === 'result') {
      pending.get(frame.requestId)?.(frame)
      pending.delete(frame.requestId)
    } else if (cursor && frame.subscription === cursor.subscription) {
      if (frame.type !== 'update' || frame.seq !== ++cursor.seq) return socket.close()
      sync(frame.value)
    } else board.event(frame)
  } catch {
    socket.close()
  }
}
socket.onclose = () => {
  board.stop()
  for (const resolve of pending.values()) resolve({ ok: false, error: 'offline' })
  pending.clear()
  find('main').remove()
  find('#pair').hidden = true
  find('#retry').hidden = false
  status.textContent = '连接已断开'
}
