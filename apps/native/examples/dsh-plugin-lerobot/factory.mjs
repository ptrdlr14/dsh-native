import { randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { joints, openSimulation, poses, validPose } from './simulation.mjs'

export const stateId = 'plugin.lerobot.arm'
export const controlId = 'plugin.lerobot.control'
const capacity = 24
const actions = ['adjust', 'preset', 'capture', 'remove', 'recall', 'play', 'stop', 'acquire', 'release']
const fail = error => ({ ok: false, error })
const ok = data => ({ ok: true, data })
const safe = (value, fields) =>
  !!value &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.keys(value).every(k => fields.includes(k))
function load(path) {
  let raw
  try {
    raw = readFileSync(path, 'utf8')
  } catch (e) {
    if (e.code === 'ENOENT') return []
    throw e
  }
  const data = JSON.parse(raw)
  if (
    data.version !== 1 ||
    !Array.isArray(data.frames) ||
    data.frames.length > capacity ||
    data.frames.some(p => !validPose(p))
  )
    throw Error('Invalid simulated poses')
  return data.frames
}
function persist(path, frames) {
  const tmp = path + '.' + randomUUID()
  try {
    writeFileSync(tmp, JSON.stringify({ version: 1, frames }), { flag: 'wx', mode: 0o600, flush: true })
    renameSync(tmp, path)
  } finally {
    rmSync(tmp, { force: true })
  }
}
function request(input, state) {
  if (
    !safe(input, ['revision', 'action', 'joint', 'value', 'index', 'name']) ||
    !Number.isSafeInteger(input.revision) ||
    !actions.includes(input.action)
  )
    return 'invalid'
  const { action, index, value, name, joint } = input
  const fields = ['revision', 'action']
  if (action === 'adjust') {
    const item = joints.find(j => j.name === joint)
    if (!item || !Number.isInteger(value) || value < item.min || value > item.max) return 'invalid'
    fields.push('joint', 'value')
  } else if (action === 'preset') {
    if (typeof name !== 'string' || !Object.hasOwn(poses, name)) return 'invalid'
    fields.push('name')
  } else if (['remove', 'recall'].includes(action)) {
    if (!Number.isInteger(index) || index < 0 || index >= state.frames.length) return 'invalid'
    fields.push('index')
  }
  if (!safe(input, fields)) return 'invalid'
  if (input.revision !== state.revision) return 'conflict'
  if (state.playing !== (action === 'stop')) return 'busy'
  if (action === 'play' && state.frames.length < 2) return 'empty'
  if (action === 'capture' && state.frames.length === capacity) return 'limit'
}

export function createExtension(api) {
  return createSimulation(api)
}

export function createSimulation(
  { ControlLease, OperationSlot, SampleSeries, publishSemantic },
  instance = '',
) {
  if (typeof instance !== 'string' || (instance && !/^[a-z][a-z0-9-]{0,30}$/.test(instance)))
    throw Error('Invalid simulator instance')
  const suffix = instance ? '.' + instance : ''
  const title = instance ? '机械臂实验室 · ' + instance : '机械臂实验室'
  const entry = {
    key: 'arm' + suffix,
    title,
    intent: instance ? 'robot-' + instance : 'robot',
    preferred: 'arm.spatial',
    badge: '模拟',
  }
  // Each activation owns its bus, state and timer. Tokens are admitted by object identity.
  let live
  const common = { version: 1, protocol: 1, visible: () => !!live }
  const state = {
    ...common,
    id: stateId + suffix,
    title: 'SO-100 模拟机械臂',
    contract: {
      implements: ['robot.pose.v1', 'robot.simulator.v1'],
      joints,
      capacity,
      entry,
      instance: instance || 'default',
    },
    read: () => live?.state,
  }
  const history = {
    ...common,
    id: 'plugin.lerobot.samples' + suffix,
    title: title + ' · 采样',
    contract: { implements: ['series.v1'], source: state.id, capacity: 64, intervalMs: 200 },
    read: () => live?.series.read(),
  }
  const control = {
    ...common,
    id: controlId + suffix,
    title: '控制模拟机械臂',
    guarded: true,
    contract: {
      implements: ['action', 'robot.simulate.v1'],
      effect: 'simulation-only',
      target: state.id,
      workflow: ['home', 'reach', 'grip', 'lift'].map((name, i) => ({
        title: title + ' · ' + ['初始姿态', '伸展', '抓取', '抬起'][i],
        input: { action: 'preset', name },
      })),
      actions,
      input: {
        type: 'object',
        required: ['action', 'revision'],
        additionalProperties: false,
        properties: {
          revision: { type: 'integer', minimum: 0 },
          action: { enum: actions },
          joint: { enum: joints.map(item => item.name) },
          name: { enum: Object.keys(poses) },
          value: { type: 'integer' },
          index: { type: 'integer', minimum: 0, maximum: capacity - 1 },
        },
        oneOf: actions.map(action => {
          const required =
            action === 'adjust'
              ? ['joint', 'value']
              : action === 'preset'
                ? ['name']
                : ['remove', 'recall'].includes(action)
                  ? ['index']
                  : []
          return {
            properties: { action: { const: action } },
            required,
            maxProperties: 2 + required.length,
          }
        }),
      },
    },
    invoke: (input, signal, _resolve, operation) =>
      live ? live.run(input, signal, operation) : fail('retired'),
  }
  const binding = {
    read: { id: state.id, version: 1 },
    command: { id: control.id, version: 1 },
    dimensions: 'joints',
    values: 'values',
    series: 'frames',
    revision: 'revision',
    active: 'playing',
    controls: {
      preset: 'preset',
      adjust: 'adjust',
      record: 'capture',
      recall: 'recall',
      remove: 'remove',
      play: 'play',
      stop: 'stop',
      acquire: 'acquire',
      release: 'release',
    },
    presets: ['home', 'reach', 'grip', 'lift'].map((name, i) => ({
      name,
      title: ['初始姿态', '伸展', '抓取', '抬起'][i],
    })),
  }
  const panels = [
    ['pose', '关节读数', 'measurements'],
    ['joints', '关节控制', 'ranges'],
    ['frames', '示教时间轴', 'sequence'],
    ['playback', '回放控制', 'playback'],
  ].map(([id, title, kind], order) => {
    const view = {
      renderer: 'instrument.v1',
      requires: ['robot.pose.v1'],
      order: order + 1,
      instrument: { ...binding, kind },
      entry,
    }
    return {
      ...common,
      id: 'plugin.lerobot.' + id + suffix,
      title,
      contract: { implements: ['view.v1', 'instrument.v1'], view },
      read: () => view,
    }
  })
  const plugin = {
    name: 'lerobot-simulator' + suffix,
    inject: ['semanticActions', 'profileContext'],
    async apply(ctx) {
      if (live) throw Error('Simulator is already active')
      const path = join(ctx.profileContext.dir, 'lerobot-simulation' + suffix + '.json')
      const frames = load(path)
      const bus = await openSimulation()
      const slot = new OperationSlot()
      const lease = new ControlLease()
      let release
      const series = new SampleSeries(64, 200, () => refreshSeries('snapshot'))
      let disposed = false,
        busy = false,
        playback,
        worker
      const view = {
        device: 'SO-100',
        instance: instance || 'default',
        simulation: true,
        joints,
        values: [...poses.home],
        frames,
        capacity,
        revision: 0,
        sequence: 0,
        leased: false,
        sampledAt: Date.now(),
        operation: null,
        playing: false,
        frame: null,
        error: null,
      }
      function update(changes) {
        if (disposed) return
        if (changes.values) {
          view.sequence = series.push(changes.values)
          view.sampledAt = Date.now()
        }
        Object.assign(view, changes, { operation: slot.state ?? null })
        invalidate('snapshot')
      }
      function ended({ phase }) {
        playback = undefined
        series.flush()
        update({
          playing: false,
          revision: view.revision + 1,
          frame: null,
          error: phase === 'failed' ? 'simulation-failed' : null,
        })
      }
      async function replay(owner) {
        try {
          for (const [i, to] of view.frames.entries()) {
            const from = view.values
            for (let step = 1; step <= 14; step++) {
              await delay(65, undefined, { signal: owner.signal })
              const t = step / 14,
                progress = t * t * (3 - 2 * t)
              const sample = await bus.prepare(
                to.map((v, k) => Math.round(from[k] + progress * (v - from[k]))),
              )
              if (disposed || !owner.advance()) return
              update({ frame: i, values: sample })
            }
          }
          owner.finish('completed')
        } catch {
          owner.finish('failed')
        }
      }
      async function run(input, signal, operation) {
        const problem = request(input, view)
        if (problem) return fail(problem)
        if (busy || disposed || signal.aborted) return fail('busy')
        busy = true
        try {
          const { action, index } = input
          if (lease.occupied && !lease.owns(signal)) return fail('not-owner')
          if (action === 'acquire') {
            if (lease.occupied) return fail('busy')
            operation.commit(() => {
              release = lease.acquire(signal, 30000, () => {
                release = undefined
                playback?.finish('cancelled')
                update({ leased: false, revision: view.revision + 1 })
              })
              update({ leased: true, revision: view.revision + 1 })
            })
            return ok({ revision: view.revision })
          }
          if (action === 'release') {
            if (!lease.owns(signal)) return fail('not-owner')
            operation.commit(release)
            return ok({ revision: view.revision })
          }
          if (action === 'stop') {
            if (!slot.owns(signal)) return fail('not-owner')
            operation.commit(() => playback.finish('cancelled'))
            await worker
            return ok({ revision: view.revision })
          }
          const next = { revision: view.revision + 1, error: null }
          if (action === 'capture') next.frames = [...view.frames, view.values.slice()]
          else if (action === 'remove') next.frames = view.frames.filter((_, i) => i !== index)
          else if (action === 'play') next.playing = true
          else {
            const target =
              action === 'preset'
                ? poses[input.name]
                : action === 'recall'
                  ? view.frames[index]
                  : view.values.map((v, i) => (joints[i].name === input.joint ? input.value : v))
            next.values = await bus.prepare(target)
          }
          if (disposed || signal.aborted) return fail('retired')
          if (view.revision !== input.revision) return fail('conflict')
          operation.commit(() => {
            if (next.frames) persist(path, next.frames)
            if (next.playing) {
              playback = slot.start(signal, view.frames.length * 14, ended)
              if (!playback) throw Error('No lease')
              worker = replay(playback)
            }
            update(next)
          })
          return ok({ revision: view.revision, ...(next.playing ? { operation: slot.state.id } : {}) })
        } finally {
          busy = false
        }
      }
      live = { state: view, run, series }
      ctx.effect(() => async () => {
        disposed = true
        live = undefined
        release?.()
        series.close()
        playback?.finish('cancelled')
        await worker
        await bus.close()
      })
      const invalidate = publishSemantic(ctx, state)
      const refreshSeries = publishSemantic(ctx, history)
      publishSemantic(ctx, control)
      for (const panel of panels) publishSemantic(ctx, panel)
    },
  }
  const extensions = [state, control, ...panels, history]
  return {
    plugin,
    extensions,
    clients: {
      nsh: extensions,
      studio: extensions,
      preview: [state, ...panels],
      planner: panels,
      workflow: [state, control],
    },
  }
}
