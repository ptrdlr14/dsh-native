import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createNative } from '../../main.mjs'
import { installTaskViews } from '../../semantic/task-views.mjs'
import { model } from '../natural/planner.mjs'

export const goal =
  '请新建一个项目管理工作台。左侧列出项目，右侧显示任务状态看板，下面放完成情况统计。点击任一项目后，看板和统计必须都只显示该项目的数据。'
export async function host(run, live = false) {
  const home = mkdtempSync(join(tmpdir(), 'native-components-'))
  let app
  const peers = []
  try {
    app = await createNative({ home, name: 'components' })
    const { ctx } = app
    const views = await installTaskViews(ctx)
    const projects = await ctx.plugin(await import('../../examples/projects.mjs'))
    if (live) await model(ctx)
    function connect(grant, notify = () => {}) {
      const peer = ctx.semantic.connect({ role: 'workspace', ...grant }, notify)
      peers.push(peer)
      return peer
    }
    return await run({ ctx, views, connect, projects, home })
  } finally {
    for (const peer of peers) peer.close()
    await app?.stop()
    rmSync(home, { recursive: true, force: true })
  }
}

export async function proposal(connect, prompt) {
  const done = Promise.withResolvers()
  const channel = connect({}, frame => {
    if (frame.type === 'update' && frame.value?.proposal) done.resolve(frame.value.proposal)
  })
  async function invoke(id, input = {}, sessionId) {
    const list = await channel.request({ op: 'discover' })
    const ref = list.data.entries.find(e => e.id === id && e.sessionId === sessionId)?.ref
    const reply = await channel.request({ op: 'invoke', ref, input })
    if (!reply.ok) throw Error(id + ' ' + reply.error)
    return reply.data
  }
  const { sessionId } = await invoke('conversation.create')
  const ref = (await channel.request({ op: 'discover' })).data.entries.find(
    e => e.id === 'composer.review' && e.sessionId === sessionId,
  ).ref
  const review = await channel.request({ op: 'observe', ref })
  if (!review.ok) throw Error('No review')
  const pending = invoke('composer.run', { prompt }, sessionId)
  const timer = setTimeout(() => done.reject(Error('Timed out waiting for proposal')), 90000)
  timer.unref()
  try {
    const result = await Promise.race([done.promise, pending.then(() => undefined)])
    if (!result) throw Error('No proposal')
    return {
      result,
      async decide(allow) {
        await invoke('composer.decide', { id: result.id, allow }, sessionId)
        await pending
        channel.close()
      },
    }
  } finally {
    clearTimeout(timer)
  }
}
