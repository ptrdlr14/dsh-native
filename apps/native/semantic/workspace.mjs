import { z } from 'zod'
import { saveInputs, removeInput } from '@deepseek-ai/dsh-semantic-compositions/layout'
import { modelSettings, providerInput, routeFields, saveProvider } from './model-policy.mjs'
import { routes } from '../profile.mjs'
import { compileFlow, demandFor } from '@deepseek-ai/dsh-semantic-actions/views'

const route = z.strictObject(routeFields)
const refuse = reason => ({ accepted: false, reason })
function helpers(ctx, global, surfaceOnly = false) {
  function base(id, title, relation) {
    return {
      id,
      version: 1,
      title,
      workspace: true,
      surfaceOnly,
      global,
      relation,
      ...(global ? {} : { available: agent => ctx.conversation.owns(agent) }),
    }
  }
  return {
    resource(id, title, kind, read) {
      return ctx.semantic.define({
        ...base(id, title, 'provides'),
        contract: { read: { implements: [kind] } },
        read,
      })
    },
    action(id, title, input, effect, run) {
      return ctx.semantic.define({ ...base(id, title, 'supports'), action: { input, effect, run } })
    },
  }
}

// The per-session target is resolved by the registry. No client-supplied ID is
// used to reselect the agent during a send or a cancellation.
export const conversations = {
  name: 'semantic-conversations',
  inject: ['semantic', 'conversation', 'nativeModels', 'configEditor', 'agents'],
  apply(ctx) {
    const global = helpers(ctx, true),
      session = helpers(ctx, false)
    global.resource('conversation.list', '活跃会话', 'collection', () =>
      ctx.agents
        .list()
        .filter(agent => ctx.conversation.owns(agent))
        .map(agent => {
          const { title, model, turn } = ctx.conversation.readThread(agent)
          return { sessionId: agent.id, title, model, running: !!turn }
        }),
    )
    global.action(
      'conversation.create',
      '新会话',
      z.strictObject({ route: route.optional() }),
      'create-session',
      async (_, input, signal) => {
        const choice = input.route ?? ctx.nativeModels.route
        if (
          !choice ||
          !routes(ctx).some(r => r.provider === choice.provider && r.model === choice.model)
        )
          return refuse('missing-model')
        const agent = await ctx.conversation.createThread(choice, signal)
        return { sessionId: agent.id }
      },
    )
    session.resource('conversation.detail', '会话信息', 'conversation', agent => {
      const { title, model, turn, error, count } = ctx.conversation.readThread(agent)
      return { sessionId: agent.id, title, model, turn, error, count }
    })
    session.resource('conversation.history', '消息记录', 'timeline', agent => {
      return ctx.conversation.historyPage(agent)
    })
    session.action(
      'conversation.older',
      '读取历史',
      z.strictObject({ before: z.int().nonnegative() }),
      'read',
      (agent, { before }) => {
        return ctx.conversation.historyPage(agent, before)
      },
    )
    session.action(
      'conversation.card',
      '对话卡片',
      z.strictObject({
        token: z.uuid(),
        confirm: z.literal(true).optional(),
        input: z.record(z.string(), z.union([z.number(), z.boolean(), z.string().max(512)])).optional(),
      }),
      'read',
      (agent, args, signal, _resolve, _operation, peer) =>
        ctx.conversation.operateCard(agent, peer, args, signal),
    )
    session.action(
      'conversation.send',
      '发送消息',
      z.strictObject({ content: z.string().trim().min(1).max(16000) }),
      'model-request',
      (agent, { content }, _signal, _resolve, _operation, peer) =>
        ctx.conversation.sendTo(agent, content, peer),
    )
    session.action(
      'conversation.stop',
      '停止生成',
      z.strictObject({ turn: z.uuid() }),
      'cancel-turn',
      (agent, { turn }) => ctx.conversation.stopTurn(agent, turn),
    )
  },
}

// Only the local shared UI can change its selection. A paired client can
// still use its own independent selection and the same conversation actions.
export const shell = {
  name: 'semantic-native-shell',
  inject: [
    'semantic',
    'conversation',
    'nativeSession',
    'pluginManager',
    'loader',
    'semanticCompositions',
  ],
  apply(ctx) {
    const global = helpers(ctx, true, true)
    const session = helpers(ctx, false, true)
    ctx.semantic.service({
      id: 'conversation.focus',
      version: 1,
      title: '当前会话',
      relation: 'provides',
      workspace: true,
      global: true,
      surfaceOnly: true,
      service: 'nativeSession',
      traits: ['selection'],
      fields: { sessionId: ['string', 'null'] },
      select: session => ({ sessionId: session.agent?.id ?? null }),
    })
    global.action('conversation.new', '开始新会话', z.strictObject({}), 'select-session', () =>
      ctx.conversation.workspace.start(),
    )
    session.action(
      'conversation.keep',
      '保存本地组合',
      z.strictObject({ token: z.uuid() }),
      'profile-write',
      (agent, { token }, signal, _resolve, _operation, peer) =>
        ctx.conversation.operateCard(agent, peer, { token, keep: true }, signal),
    )
    session.action(
      'conversation.pin',
      '添加到工作台',
      z.strictObject({ token: z.uuid() }),
      'profile-write',
      (agent, { token }, signal, resolve, _operation, peer) =>
        ctx.conversation.operateCard(
          agent,
          peer,
          {
            token,
            save(id, title, lifetime, draft) {
              const part = { id, version: 1 }
              if (!draft && resolve(part)?.renderer !== 'form.v1') return refuse('retired')
              const { revision, layouts } = ctx.semanticCompositions.list('task-layout')
              const taken = new Set(layouts.map(l => l.title))
              const original = title
              let copy = 2
              while (taken.has(title)) {
                const suffix = ' · ' + copy++
                title = original.slice(0, 60 - suffix.length) + suffix
              }
              return ctx.semanticCompositions.save(
                'task-layout',
                { title, revision, parts: [part] },
                resolve,
                lifetime,
              )
            },
          },
          signal,
        ),
    )
    session.action('conversation.select', '切换会话', z.strictObject({}), 'select-session', agent =>
      ctx.conversation.selectThread(agent),
    )
    session.resource('conversation.trace', '运行轨迹', 'events', agent =>
      agent.session.snapshotEvents().map(event => event.type),
    )
    global.resource('plugins.catalog', '内置插件', 'collection', () => [
      ...[...ctx.loader.entries()]
        .filter(entry => entry.options.name.startsWith('cordis:') && entry.options.id !== 'include')
        .map(entry => ({ id: entry.options.id, loaded: !!entry.fiber })),
      ...(ctx.get('nativeKits')?.summary() ?? []),
    ])
    global.action('plugins.refresh', '检查插件', z.strictObject({}), 'read', async () => {
      const entries = await ctx.pluginManager.listPlugins()
      return { enabled: entries.filter(entry => entry.enabled).length }
    })
  },
}

// Keep application-only writes out of other workspace grants.
export const goalPanel = {
  name: 'semantic-goal-panel',
  inject: ['semantic', 'conversation', 'goals', 'sessionProjections'],
  apply(ctx) {
    const session = helpers(ctx, false, true)
    session.resource('conversation.goal', '会话与目标', 'goal', agent => {
      const goal = ctx.goals.get(agent)
      const stats = ctx.sessionProjections.getProjections(agent.session, ['sessionStats']).values
        .sessionStats
      return {
        turns: stats?.turns ?? 0,
        steps: stats?.steps ?? 0,
        goal: goal
          ? { id: goal.id, revision: goal.revision, phase: goal.phase, objective: goal.objective }
          : null,
      }
    })
    const current = z.strictObject({ id: z.string().min(1), revision: z.int().positive() })
    for (const operation of ['create', 'pause', 'resume', 'complete']) {
      const schema =
        operation === 'create'
          ? z.strictObject({ objective: z.string().trim().min(1).max(16000) })
          : current
      session.action(
        'goal.' + operation,
        '会话目标 · ' + operation,
        schema,
        'goal-write',
        (agent, input, signal) => {
          if (ctx.conversation.readThread(agent)?.turn) return refuse('busy')
          const goal = ctx.goals.get(agent)
          if (operation !== 'create' && (goal?.id !== input.id || goal.revision !== input.revision))
            return refuse('conflict')
          signal.throwIfAborted()
          ctx.goals[operation](agent, input)
          ctx.semantic.invalidate()
        },
      )
    }
  },
}

export const providers = {
  name: 'semantic-model-settings',
  inject: ['semantic', 'nativeModels', 'configEditor', 'settings', 'llm', 'loader'],
  apply(ctx) {
    const global = helpers(ctx, true)
    global.resource('settings.models', '模型提供商', 'form', () => modelSettings(ctx))
    global.action('settings.provider', '保存提供商', providerInput, 'profile-write', (_, input) =>
      saveProvider(ctx, input),
    )
    global.action('settings.select', '选择默认模型', route, 'select-model', (_, input) => {
      if (!routes(ctx).some(r => r.provider === input.provider && r.model === input.model))
        return refuse('missing-model')
      ctx.nativeModels.route = input
      ctx.emit('native/models-changed')
    })
  },
}

// The transport supplies the caller's current view resolver and grant lifetime.
// Storage, revision checks, graph validation and notifications belong to DSH.
export const compositions = {
  name: 'semantic-composition-bindings',
  inject: ['semantic', 'semanticCompositions'],
  apply(ctx) {
    const store = ctx.semanticCompositions
    const global = helpers(ctx, true)
    store.subscribe(() => ctx.semantic.invalidate())
    global.action(
      'task-layout.plan',
      '解析组合',
      z.strictObject({ id: z.uuid(), revision: z.int().nonnegative() }),
      'read',
      (_, input, _signal, resolve) => {
        const { revision, layouts } = store.list('task-layout')
        if (revision !== input.revision) return refuse('conflict')
        if (!layouts.some(item => item.id === input.id)) return refuse('missing')
        const graph = compileFlow(layouts, input.id, resolve)
        const demand = demandFor(graph)
        return {
          revision,
          order: graph.order.map(id => {
            const node = graph.nodes.get(id)
            const contexts = node.contexts
            return {
              id,
              contexts,
              view: node.view,
              renderer: node.spec?.renderer,
              conflict: graph.conflicts.has(id),
              required: [...node.required],
              active: demand.has(id),
              requires: node.spec?.requires ?? [],
              demanded: [...(demand.get(id) ?? [])],
              inputs: node.inputs.map(edge => ({
                from: edge.from.node,
                output: edge.from.port,
                input: edge.to.port,
              })),
            }
          }),
        }
      },
    )
    for (const namespace of ['composition', 'task-layout']) {
      global.resource(namespace + '.list', '已保存的组合', 'composition', () => store.list(namespace))
      global.action(
        namespace + '.save',
        '保存组合',
        saveInputs[namespace],
        'profile-write',
        (_, v, signal, resolve) => store.save(namespace, v, resolve, signal),
      )
      global.action(namespace + '.remove', '删除组合', removeInput, 'profile-write', (_, v, signal) =>
        store.remove(namespace, v, signal),
      )
    }
  },
}
