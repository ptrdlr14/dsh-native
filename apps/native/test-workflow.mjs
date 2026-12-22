import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planWorkflow, executeWorkflow } from './semantic/workflow.mjs'

function fixture() {
  const source = { id: 'device', ref: 'source' },
    action = { ref: 'command' }
  const inventory = { choices: new Map([['W1', { source, action, title: 'Set', input: { value: 7 } }]]) }
  const state = { revision: 1, calls: 0 }
  const peer = {
    async request(req) {
      if (req.op === 'observe')
        return { ok: true, data: { subscription: 'reader', value: { revision: state.revision } } }
      if (req.op === 'unobserve') return { ok: true }
      state.calls++
      return state.invoke(req)
    },
  }
  return {
    state,
    peer,
    action,
    plan: views => planWorkflow({ title: 'Proposal', mode: 'workflow', views }, inventory, peer),
  }
}
test('rejects raw arguments, simultaneous writes to one target and unknown identifiers', async () => {
  const { plan } = fixture()
  await assert.rejects(plan([{ view: 'W1', input: { value: 9 } }]))
  await assert.rejects(plan([{ view: 'W1' }, { view: 'W1', parallel: true }]))
  await assert.rejects(plan([{ view: 'command' }]))
})
test('checks the approved revision on every target before sending a write', async () => {
  const { plan, state, peer } = fixture()
  const workflow = await plan([{ view: 'W1' }])
  state.revision++
  const result = await executeWorkflow(peer, workflow, new AbortController().signal, () => {})
  assert.equal(result.status, 'conflict')
  assert.equal(state.calls, 0)
})
test('binds the approved input exactly and never retries an ambiguous result', async () => {
  const { plan, state, peer, action } = fixture()
  const workflow = await plan([{ view: 'W1' }, { view: 'W1' }])
  let exact = false,
    other = true,
    different = true
  state.invoke = req => {
    exact = workflow.permit(action, structuredClone(req.input))
    other = workflow.permit({ ref: 'other' }, req.input)
    different = workflow.permit(action, { ...req.input, value: 42 })
    throw Error('connection lost')
  }
  const result = await executeWorkflow(peer, workflow, new AbortController().signal, () => {})
  assert.deepEqual([exact, other, different], [true, false, false])
  assert.equal(result.status, 'outcome-unknown')
  assert.equal(state.calls, 1)
  assert.equal(workflow.permit(action, { value: 7, revision: 1 }), false)
})
