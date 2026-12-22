import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

const { values } = parseArgs({
  options: {
    proposal: { type: 'string' },
    confirm: { type: 'string' },
    design: { type: 'boolean' },
    keep: { type: 'boolean' },
    test: { type: 'boolean' },
    fixture: { type: 'boolean' },
    macos: { type: 'boolean' },
    live: { type: 'boolean' },
  },
})
if (values.keep && (!values.design || values.test || values.macos))
  throw Error('--keep is only available for the interactive design lab')
const simulated = values.fixture || (!values.live && (values.test || values.macos))
let calls = 0,
  hasOffer = false
const gateway = createServer(async (req, res) => {
  let raw = ''
  for await (const chunk of req) raw += chunk
  const { messages, model } = JSON.parse(raw)
  calls++
  hasOffer =
    JSON.stringify(messages).includes('semantic-read') && JSON.stringify(messages).includes('配送联算')
  const query = JSON.stringify(
    messages.filter(m => m.role === 'user' && !/semantic-(read|design)/.test(JSON.stringify(m))).at(-1),
  )
  const block = form =>
    '\n```action-card\n' +
    JSON.stringify({
      action: 'semantic-read',
      title: '配送联算',
      brief: '选择商品后试算。',
      details: { form },
    }) +
    '\n```'
  const revised = query.includes('隐藏')
  const designDetails = {
    fields: [
      ['商品编号', ['I1', 'I2']],
      ['配送方式', ['I4']],
      ['是否保价', ['I5']],
    ],
    links: [
      [
        'I3',
        [
          ['O1', 1],
          ['O4', 0.001],
        ],
      ],
      ['I6', [['O6', 100]]],
      ['I7', [['O7', 1]]],
    ],
    results: [
      ['包裹总重（公斤）', 'I3'],
      ['配送预览', 'O8'],
    ],
  }
  if (revised) {
    designDetails.fields.unshift(designDetails.fields.splice(1, 1)[0])
    designDetails.results.shift()
  }
  if (query.includes('无效')) designDetails.links[0][1][0][1] = 99
  const designBlock =
    '请核对表单的计算规则，再选择参数试算。\n```action-card\n' +
    JSON.stringify({
      action: 'semantic-design',
      title: revised ? '配送联算简版' : '配送联算',
      brief: '请核对',
      details: designDetails,
    }) +
    '\n```'
  const content = query.includes('纯文字')
    ? '这条回复只有文字。'
    : values.design
      ? designBlock
      : '请选择商品和配送方式。' + (query.includes('无效') ? block('F99') : block('F1')) + block('F1')
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  for (const [delta, finish_reason] of [
    [{ role: 'assistant' }, null],
    [{ content }, null],
    [{}, 'stop'],
  ])
    res.write(
      'data: ' +
        JSON.stringify({
          id: 'chatcmpl-card',
          object: 'chat.completion.chunk',
          created: 1,
          model,
          choices: [{ index: 0, delta, finish_reason }],
        }) +
        '\n\n',
    )
  res.end('data: [DONE]\n\n')
})
const request = '请给我一个能调整商品、配送方式和保价的配送联算交互表单，让我自己试算运费。'
if ((values.proposal === undefined) !== (values.confirm === undefined))
  throw Error('Supply both --proposal and --confirm')
try {
  if (simulated) {
    gateway.listen(0, '127.0.0.1')
    await once(gateway, 'listening')
    process.env.MAGPIE_TARGET = 'http://127.0.0.1:' + gateway.address().port
    process.env.MAGPIE_API_KEY = randomUUID()
  }
  const { installed, methods, reviewedPlan, openReview, nativeGrant } = await import('./installed.mjs')
  const review = values.proposal
    ? openReview(JSON.parse(readFileSync(values.proposal, 'utf8')), values.confirm)
    : reviewedPlan
  const { planId } = await import('../../semantic/read-plan.mjs')
  const linkedId = planId(review.plan)
  if (values.design && values.proposal) throw Error('Choose design or a reviewed file')
  const { model } = await import('./planner.mjs')
  await installed(
    async ({ app, ctx, connect, home }) => {
      const { allowed, modelSettings } = await import('../../semantic/model-policy.mjs')
      const settings = modelSettings(ctx)
      const previous = settings.entries.find(item => item.provider === 'magpie')
      if (values.keep && previous) {
        if (!previous.editable) {
          if (!simulated) throw Error('The saved demo gateway has changed')
          // The disposable fixture gateway listens on a fresh loopback port on every launch.
          const row = ctx.configEditor.entries().find(e => e.options.id === 'llm-pi-ai')
          const providers = row.options.config.providers
          await ctx.settings.update(
            'llm-pi-ai',
            { providers: { ...providers, magpie: { ...providers.magpie, baseURL: allowed } } },
            settings.revision,
          )
          await ctx.loader.await()
        }
      } else await model(ctx)
      if (values.test && values.design) {
        const { testDesign } = await import('./test-design.mjs')
        await testDesign({
          app,
          ctx,
          home,
          connect,
          methods,
          nativeGrant,
          simulated,
          calls: () => calls,
        })
      } else if (values.test) {
        const surface = ctx.nativeSurface
        const before = calls
        const reply = await surface.send(request)
        const message = surface.view.messages.at(-1)
        console.log(
          'Agent response',
          reply?.reason ?? 'ok',
          'snapshot',
          !!message?.card,
          'interactive',
          !!surface.workspace.card,
        )
        assert.ok(!reply?.reason)
        if (simulated) assert.ok(hasOffer)
        assert.ok(message.card)
        assert.doesNotMatch(message.content, /action-card|semantic-read/)
        const form = surface.workspace.card
        assert.deepEqual(
          form.fields.map(f => f.name),
          ['sku', 'speed', 'insured'],
        )
        const input = { sku: 'A', speed: '加急', insured: false }
        const first = await form.run(input)
        assert.equal(first.results[1].value, '运费 2000 分，预计 1 天')
        const second = await form.run({ ...input, sku: 'B' })
        assert.equal(second.results[1].value, '运费 2300 分，预计 1 天')
        if (simulated) assert.equal(calls, before + 1)
        console.log('OK assistant card, two reads, false retained, no further inference')
        const savedId = await form.save()
        assert.equal(await form.save(), savedId)
        const layout = ctx.semanticCompositions.list('task-layout').layouts.find(l => l.id === savedId)
        assert.deepEqual(layout.parts, [{ id: 'form:' + linkedId, version: 1 }])
        assert.equal(layout.title, '配送联算')
        const key = surface.workspace.key
        await surface.workspace.start()
        await surface.workspace.select(key)
        assert.ok(!surface.workspace.card)
        assert.deepEqual(surface.view.messages.at(-1).card, second)
        await assert.rejects(form.run(input))
        await assert.rejects(form.save())
        console.log('OK independent saved placement, snapshot and stale UI')
        if (!simulated) return
        const id = ctx.agents.list()[0].id
        await surface.send('纯文字')
        assert.equal(surface.view.messages.at(-1).content, '这条回复只有文字。')
        assert.equal(surface.workspace.card, undefined)
        await surface.send('无效')
        assert.equal(surface.workspace.card, undefined)
        assert.equal(surface.view.messages.filter(m => m.card).length, 1)
        assert.doesNotMatch(
          JSON.stringify(surface.view.messages),
          /action-card|semantic-read|F99|dsh-example/,
        )
        console.log('OK ordinary answer, first proposal only, invalid alias, hidden protocol blocks')
        const grant = {
          ...nativeGrant([...methods, linkedId]),
          actionIds: [
            ...nativeGrant([...methods, linkedId]).actionIds,
            'conversation.send',
            'conversation.card',
          ],
          resourceIds: [...nativeGrant([...methods, linkedId]).resourceIds, 'conversation.history'],
        }
        const client = connect(grant),
          other = connect(grant)
        async function ref(peer, name) {
          const rows = (await peer.request({ op: 'discover' })).data.entries
          return rows.find(e => e.id === name && e.sessionId === id)?.ref
        }
        async function invoke(peer, name, input) {
          return peer.request({ op: 'invoke', ref: await ref(peer, name), input })
        }
        const live = (await invoke(client, 'conversation.send', { content: '重新试算' })).data.card
        const args = { token: live.token, input }
        assert.equal((await invoke(other, 'conversation.card', args)).ok, false)
        assert.equal(
          (await invoke(client, 'conversation.card', { ...args, input: { ...input, secret: 'x' } })).ok,
          false,
        )
        const good = await invoke(client, 'conversation.card', args)
        assert.ok(good.ok)
        assert.equal(good.data.inputs.at(-1).value, '否')
        const page = await other.request({
          op: 'observe',
          ref: await ref(other, 'conversation.history'),
        })
        assert.ok(page.ok)
        assert.ok(!JSON.stringify(page.data).includes(live.token))
        assert.ok(!JSON.stringify(page.data).includes(live.source))
        client.setGrant({ ...grant, actionIds: grant.actionIds.filter(k => k !== 'read:' + linkedId) })
        client.setGrant(grant)
        assert.equal((await invoke(client, 'conversation.card', args)).ok, false)
        console.log(
          'OK owner binding, malformed input, cross-peer denial, snapshot without tokens, revoke/regrant',
        )
        const next = (await invoke(client, 'conversation.send', { content: '重新试算' })).data.card
        const shipping = ctx.get('shipping')
        const original = shipping.quote
        const entered = Promise.withResolvers(),
          resume = Promise.withResolvers()
        shipping.quote = async function (...args) {
          entered.resolve()
          await resume.promise
          return original.apply(this, args)
        }
        const pending = invoke(client, 'conversation.card', { token: next.token, input })
        try {
          await Promise.race([
            entered.promise,
            new Promise((_, reject) => setTimeout(() => reject(Error('Missing read')), 4000).unref()),
          ])
          assert.equal(
            (await invoke(client, 'conversation.card', { token: next.token, input })).error,
            'busy',
          )
          await invoke(client, 'conversation.card', { token: next.token })
        } finally {
          resume.resolve()
          shipping.quote = original
        }
        assert.equal((await pending).ok, false)
        const final = (await invoke(client, 'conversation.send', { content: '重新试算' })).data.card
        assert.equal(
          (await ctx.pluginManager.setBundleEnabled(methods[1].split('#')[0], false)).application,
          'applied',
        )
        assert.ok(!(await invoke(client, 'conversation.card', { token: final.token, input })).ok)
        console.log('OK duplicate read refused, closing cancels late result, provider withdrawal')
        const count = calls
        client.close()
        other.close()
        await app.stop()
        const { createNative } = await import('../../main.mjs')
        const restored = await createNative({ home, name: 'linked', persist: true })
        try {
          const [agent] = restored.ctx.agents.list()
          const saved = restored.ctx.conversation.historyPage(agent).messages.filter(m => m.card)
          assert.deepEqual(saved[0].card, second)
          assert.deepEqual(saved[1].card, good.data)
          assert.deepEqual(saved[2].card.results, [])
          assert.deepEqual(saved[3].card.results, [])
          assert.equal(restored.ctx.nativeSurface.workspace.card, undefined)
          assert.deepEqual(restored.ctx.semanticCompositions.list('task-layout').layouts, [layout])
          assert.equal(count, calls)
          console.log('OK cold restore with no chat grants, no replay, last confirmed results preserved')
        } finally {
          await restored.stop()
        }
        const rebound = await createNative({
          home,
          name: 'linked',
          persist: true,
          manage: true,
          semanticReads: methods,
          readPlans: [review],
        })
        const editor = rebound.ctx.semantic.connect(
          { role: 'workspace', studio: true, relations: true },
          () => {},
        )
        try {
          const list = async () => (await editor.request({ op: 'discover' })).data.entries
          const stored = rebound.ctx.semanticCompositions.list('task-layout').layouts[0]
          assert.equal(stored.id, savedId)
          assert.ok(!(await list()).some(e => e.id === stored.parts[0].id))
          assert.equal(
            (await rebound.ctx.pluginManager.setBundleEnabled(methods[1].split('#')[0], true))
              .application,
            'applied',
          )
          const binding = (await list()).find(e => e.id === stored.parts[0].id)
          const descriptor = await editor.request({ op: 'describe', ref: binding.ref })
          const read = await editor.request({
            op: 'invoke',
            ref: descriptor.data.contract.target,
            input,
          })
          assert.equal(read.data.summary, '运费 2000 分，预计 1 天')
          assert.equal(count, calls)
          console.log(
            'OK saved Studio layout rebound after restart and dependency recovery, no model request',
          )
        } finally {
          editor.close()
          await rebound.stop()
        }
      } else {
        const { nativeConfig } = await import('../../main.mjs')
        const { createServer: devServer } = await import('vite')
        if (!process.env.NATIVE_PORT) {
          const probe = createServer()
          probe.listen(0, 'localhost')
          await once(probe, 'listening')
          process.env.NATIVE_PORT = String(probe.address().port)
          probe.close()
          await once(probe, 'close')
        }
        const port = Number(process.env.NATIVE_PORT)
        const directory = join(homedir(), '.cache', 'cordis-ui-native')
        const roles = ['progress', 'operator', 'workspace', 'desktop', 'reader']
        if (
          existsSync(join(directory, 'session-' + port)) ||
          existsSync(join(directory, 'nsh', String(port))) ||
          roles.some(role => existsSync(join(directory, 'semantic-' + port + '-' + role)))
        )
          throw Error('Credential already exists')
        const config = nativeConfig({}, async () => app)
        const server = await devServer(config)
        try {
          await server.listen()
          server.printUrls()
          if (values.macos) {
            const { macos } = await import('./lab.mjs')
            await macos(home, server.config.server.port, true, values.design)
            if (simulated) assert.equal(calls, values.design ? 2 : 1)
            return
          }
          console.log(
            '在对话里输入：' +
              (values.design
                ? '请做一个配送联算工具，每次寄送一件商品，计入全部包装。让我选择商品编号、配送方式和保价，显示包裹总重和配送预览。'
                : request),
          )
          if (values.design) console.log('再输入：隐藏重量，把配送方式移到最前，其他计算规则保持不变。')
          await new Promise(resolve => {
            for (const name of ['SIGINT', 'SIGHUP', 'SIGTERM']) process.on(name, resolve)
          })
        } finally {
          await server.close()
        }
      }
    },
    values.design ? undefined : review,
    {
      persist: true,
      design: values.design,
      home: values.keep
        ? join(import.meta.dirname, '../../.state/design-chat', simulated ? 'fixture' : 'live')
        : undefined,
    },
  )
} finally {
  gateway.closeAllConnections()
  gateway.close()
}
