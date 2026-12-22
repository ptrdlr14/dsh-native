// A separate Node process. No application, package or rendering imports.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { once } from 'node:events'

const [port, credential] = process.argv.slice(2)
const ws = new WebSocket('ws://localhost:' + port + '/semantic/v1')
const abort = setTimeout(() => {
  ws.close()
  process.exitCode = 1
}, 8000)
const receive = async () => JSON.parse((await once(ws, 'message'))[0].data)
let seq = 0
async function call(op, params = {}) {
  const requestId = ++seq
  ws.send(JSON.stringify({ requestId, op, ...params }))
  const response = await receive()
  assert.equal(response.requestId, requestId)
  assert.ok(response.ok)
  return response.data
}
try {
  await once(ws, 'open')
  ws.send(JSON.stringify({ op: 'hello', token: readFileSync(credential, 'utf8').trim() }))
  assert.equal((await receive()).type, 'ready')
  const entries = (await call('discover')).entries
  const resources = entries.filter((e) => e.implements.includes('records.v1'))
  assert.ok(resources.length)
  const counts = []
  for (const resource of resources) {
    const { contract } = await call('describe', { ref: resource.ref })
    const { subscription, value, seq } = await call('observe', { ref: resource.ref })
    assert.equal(seq, 0)
    const field = contract.records.primary
    assert.ok(value.every((row) => typeof row[field] === 'string'))
    counts.push(value.length)
    await call('unobserve', { subscription })
  }
  console.log(JSON.stringify({ counts: counts.sort((a, b) => a - b), requests: seq }))
} finally {
  clearTimeout(abort)
  ws.close()
}
