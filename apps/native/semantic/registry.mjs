import { z } from 'zod'
import { readAction } from './read-plan.mjs'
import { ToolStep } from '@deepseek-ai/dsh-tools/pipeline'
import {
  openSemanticSession,
  commandContract,
  serviceContract,
  toolContract,
} from '@deepseek-ai/dsh-semantic-actions/runtime'
import { randomUUID } from 'node:crypto'
import { Service, FiberState, symbols } from '@deepseek-ai/cordis'
import { NamedEntries, ScopedLayers } from '@deepseek-ai/dsh-scope'
import { Peer } from '@deepseek-ai/dsh-client-connection'

// Trusted host compositions reuse the caller's existing bindings and per-input policy.
const sessions = new WeakMap()
export function requestForPeer(peer, request, guard) {
  const session = sessions.get(peer)
  if (!session || peer.signal.aborted) return Promise.resolve({ ok: false, error: 'retired' })
  return session.request(request, guard)
}

const principalKind = 'native-semantic'
const rights = {
  progress: ['semantic/summary'],
  operator: ['semantic/summary', 'semantic/read', 'semantic/execute'],
  workspace: ['semantic/summary', 'semantic/read', 'semantic/execute', 'semantic/workspace'],
}
// Signal withdrawal synchronously. Isolate optional provider failures, including
// missing projections while a provider is being installed or torn down.
function available(record, agent) {
  try {
    return !record.available || record.available(agent)
  } catch {
    return false
  }
}
const live = fiber => fiber.state === FiberState.ACTIVE && fiber.uid !== null

// Only the host mints grants. Resource identity is the original DSH SessionId.
// Observers never supply principals, scopes, DSH endpoint names or grant lists.
export class SemanticRegistry extends Service {
  static inject = ['agents', 'remoteAccess', 'commands', 'sessionProjections']
  constructor(ctx, { reads = [], studioReads = [], studioRelations = [], semanticReads = [] } = {}) {
    super(ctx, 'semantic')
    this.readPlans = new Map()
    this.portable = new Set(semanticReads)
    this.portableCollections = new Set()
    this.designReads = new Set()
    this.designing = (grant, id) => grant?.planner && this.designReads.has(id)
    this.published = new Set([...reads, ...semanticReads])
    const canRead = (grant, id) =>
      !!grant &&
      !grant.reader &&
      !grant.desktop &&
      !grant.sessions &&
      !grant.preview &&
      !grant.management &&
      !grant.workflow &&
      (this.readPlans.get(id)?.audiences
        ? (grant.studio &&
            grant.relations &&
            !grant.actionIds &&
            !grant.resourceIds &&
            this.readPlans.get(id).audiences.has('web')) ||
          (grant.nsh &&
            grant.surface &&
            grant.actionIds?.has('conversation.keep') &&
            this.readPlans.get(id).audiences.has('nsh'))
        : ((grant.nsh || grant.chatSurface) &&
            grant.surface &&
            grant.resourceIds?.has('form:' + id) &&
            grant.actionIds?.has(readAction(id))) ||
          (grant.studio && grant.relations && !grant.actionIds && !grant.resourceIds))
    this.canRead = canRead
    const names = ids => ids.filter(id => this.published.has(id)).map(id => id.split('#')[1])
    const endpoints = names(reads)
    this.standard = new Set(reads)
    this.studioReads = new Set(studioReads.filter(id => this.published.has(id)))
    const collections = names(studioReads)
    this.related = new Set(studioRelations.filter(id => this.published.has(id)))
    const relationEndpoints = names(studioRelations)
    this.host = ctx
    this.observers = new Set()
    this.publications = new Set()
    this.access = new Map()
    this.layers = new ScopedLayers(
      () => new NamedEntries(key => Error('Duplicate semantic definition ' + key)),
      () => this.invalidate(),
    )
    ctx.remoteAccess.registerPolicy(principalKind, {
      bindings: principal => {
        const grant = this.access.get(principal.id)
        if (!grant) return []
        const bindings = ctx.agents
          .list()
          .filter(agent => !grant.sessions || grant.sessions.has(agent.id))
          .map(agent => ({
            resource: { kind: 'session', id: agent.id },
            role: { name: grant.role, resource: 'session', actions: rights[grant.role] },
          }))
        if (grant.role === 'workspace' && !grant.sessions)
          bindings.push({
            resource: { kind: 'global' },
            role: {
              name: 'workspace',
              resource: 'global',
              actions: [
                'semantic/workspace',
                ...(!grant.taskOnly && !grant.actionIds ? endpoints : []),
                ...(grant.studio ? collections : []),
                ...(grant.relations ? relationEndpoints : []),
                ...names(semanticReads.filter(id => canRead(grant, id) || this.designing(grant, id))),
              ],
            },
          })
        return bindings
      },
    })
    for (const event of [
      'commands/change',
      'tools/change',
      'internal/service',
      'agent/created',
      'agent/disposed',
      'agent/status',
      'conversation/changed',
      'settings/document-updated',
      'native/models-changed',
      'internal/status',
    ]) {
      ctx.on(event, () => this.invalidate())
    }
    ctx.sessionProjections.onChanged((session, key) => {
      if (['todos', 'goal', 'sessionStats'].includes(key)) this.invalidate()
    })
    ctx.effect(() => () => {
      for (const observer of [...this.observers]) observer.close()
    })
  }

  // The declaring plugin injects the service. Its selector is the public projection.
  service({ service, fields, traits, select, ...definition }) {
    const owner = this.ctx
    const receiver = () => owner.get(service)
    const original = value => value?.[symbols.original] ?? value
    const initial = original(receiver())
    if (!initial || typeof select !== 'function') throw Error('Unavailable service projection')
    return this.define({
      ...definition,
      available: agent =>
        original(receiver()) === initial && (!definition.available || definition.available(agent)),
      contract: { read: serviceContract(service, fields, traits) },
      read: agent => select(receiver(), agent),
    })
  }

  // Register in the caller's scope. Withdrawal removes only this contribution.
  define(definition) {
    const owner = this.ctx.fiber
    const { id, version, title } = definition
    if (
      typeof id !== 'string' ||
      !/^[a-z][a-z0-9.-]*$/.test(id) ||
      !Number.isSafeInteger(version) ||
      version < 1 ||
      typeof title !== 'string' ||
      !title
    )
      throw Error('Invalid semantic definition')
    const key = id + '@' + version
    if (definition.tool) {
      if (
        definition.global ||
        definition.workspace ||
        definition.action ||
        definition.command ||
        definition.read ||
        definition.summary ||
        !definition.tool.name
      )
        throw Error('Invalid scoped tool')
    }
    if (definition.command && !definition.contract) {
      definition = {
        ...definition,
        contract: {
          execute: commandContract(definition.command, definition.acceptsText === true).contract,
        },
      }
    }
    if (definition.action) {
      if (
        !definition.workspace ||
        definition.command ||
        definition.read ||
        definition.summary ||
        typeof definition.action.run !== 'function'
      )
        throw Error('Invalid workspace action')
      const { input, effect } = definition.action
      definition = {
        ...definition,
        action: Object.freeze({ ...definition.action }),
        contract: {
          read: {
            implements: ['action'],
            effect,
            ...(definition.action.guarded && { guarded: true }),
            input: z.toJSONSchema(input, { io: 'input' }),
          },
        },
      }
    }
    if (definition.global && !definition.workspace)
      throw Error('Application resources require workspace access')
    if (
      !definition.tool &&
      (!definition.contract ||
        (!definition.read && !definition.summary && !definition.command && !definition.action))
    )
      throw Error('Missing semantic contract or operation')
    for (const field of ['read', 'summary', 'command']) {
      if (!definition[field]) continue
      const command = field === 'command'
      if (
        !definition.contract[command ? 'execute' : field] ||
        typeof (command ? definition.command.handler : definition[field]) !== 'function'
      )
        throw Error('Invalid semantic ' + field)
    }
    const record = Object.freeze({
      ...definition,
      contract: structuredClone(definition.contract),
      command: definition.command && Object.freeze({ ...definition.command }),
      owner,
      key,
    })
    return this.layers.effect(this.ctx, layer => layer.insert(key, record), {
      label: 'semantic.define(' + key + ')',
    })
  }

  invalidate() {
    for (const observer of this.observers) {
      try {
        observer.invalidate()
      } catch {
        observer.close()
      }
    }
  }

  // Admission belongs to the local assembly. Only exact declarations can be published.
  admit(extensions, clients = {}) {
    const declared = new Set(extensions)
    const group = new Map()
    const replace = next => {
      const validated = new Map()
      for (const [name, items] of Object.entries(next)) {
        if (
          !['nsh', 'studio', 'preview', 'planner', 'workflow'].includes(name) ||
          items.some(token => !declared.has(token))
        )
          throw Error('Invalid presentation grant')
        validated.set(name, new Set(items))
      }
      group.clear()
      for (const [name, tokens] of validated) group.set(name, tokens)
      if (this.publications.has(group)) this.invalidate()
    }
    replace(clients)
    const revoke = this.ctx.effect(() => {
      this.publications.add(group)
      this.invalidate()
      return () => {
        this.publications.delete(group)
        this.invalidate()
      }
    })
    return { revoke, replace }
  }

  addReadPlan(plan) {
    if (this.portable.has(plan.id)) throw Error('Duplicate read plan')
    this.readPlans.set(plan.id, plan)
    this.portable.add(plan.id)
    this.invalidate()
    return this.ctx.effect(() => () => {
      this.portable.delete(plan.id)
      this.readPlans.delete(plan.id)
      this.invalidate()
    })
  }

  // This API is for trusted in-process transports, never exported over RPC.
  connect(grant, notify) {
    const principal = { kind: principalKind, id: randomUUID() }
    const peer = new Peer(this.host, { principal, interactions: 'none' })
    const projection = new NativeProjection(this, peer)
    const access = () => this.access.get(principal.id)
    const observer = openSemanticSession(peer, {
      published: this.published,
      extensions: {
        has: token => {
          const grant = access()
          if (!grant || !projection.allows(undefined, 'workspace')) return false
          const audience =
            grant.workflow && grant.surface
              ? 'workflow'
              : grant.nsh && grant.surface
                ? 'nsh'
                : !grant.studio
                  ? undefined
                  : grant.preview
                    ? 'preview'
                    : grant.actionIds
                      ? 'planner'
                      : 'studio'
          if (
            audience &&
            !grant.sessions &&
            !grant.desktop &&
            !grant.reader &&
            [...this.publications].some(group => group.get(audience)?.has(token))
          ) {
            if (audience === 'planner')
              return !!token.read && token.contract.implements.includes('view.v1')
            if (audience === 'preview') return !!token.read
            return (
              audience === 'workflow' || audience === 'nsh' || (!grant.resourceIds && !grant.actionIds)
            )
          }
          return (
            !grant.taskOnly &&
            !grant.desktop &&
            !grant.sessions &&
            grant.extensions.has(token) &&
            (grant.surface
              ? (token.invoke ? grant.actionIds : grant.resourceIds)?.has(token.id) === true
              : !grant.actionIds && !grant.resourceIds) &&
            projection.allows(undefined, 'workspace')
          )
        },
      },
      notify,
      contributions: () => projection.contributions(),
      composeReads: offers => {
        const grant = access()
        if (!grant || !projection.allows(undefined, 'workspace')) return []
        const reads = []
        for (const plan of this.readPlans.values()) {
          if (!this.canRead(grant, plan.id) || !plan.methods.every(id => this.canRead(grant, id)))
            continue
          const read = plan.bind(
            offers,
            (req, guard) => requestForPeer(peer, req, guard),
            this.readRevision,
          )
          if (read) {
            const current = read.current
            read.current = () =>
              this.readPlans.get(plan.id) === plan &&
              plan.methods.every(id => this.canRead(access(), id)) &&
              current()
            reads.push(read)
          }
        }
        return reads
      },
      permit: (entry, input) => {
        const grant = access()
        return !!grant && (!grant.permit || grant.permit(entry, input) === true)
      },
      formTitle: (id, title, description) =>
        this.portable.has(id) && (this.canRead(access(), id) || this.designing(access(), id))
          ? description && description.length <= 40
            ? description
            : title
          : this.studioReads.has(id)
            ? '操作 · ' + title
            : undefined,
      visible: (kind, id) => {
        const grant = access()
        if (!grant || !projection.allows(undefined, 'workspace')) return false
        if (this.designing(grant, id))
          return kind === 'form' || (kind === 'collection' && this.portableCollections.has(id))
        if (this.portable.has(id) && this.canRead(grant, id) && kind !== 'collection') return true
        if (kind === 'collection' && this.portableCollections.has(id) && this.canRead(grant, id))
          return !!grant.studio || !!(grant.nsh && grant.resourceIds?.has('resource:' + id))
        if (grant.surface || (this.portable.has(id) && !this.standard.has(id))) return false
        if (kind === 'action' && grant.actionIds && !grant.actionIds.has('typert:' + id)) return false
        if (!grant.taskOnly) return true
        if (!grant.studio) return false
        return kind === 'action'
          ? grant.relations && (this.related.has(id) || this.studioReads.has(id))
          : this.studioReads.has(id)
      },
      observeStreams: () => !(access()?.studio && access()?.actionIds),
      inspectRole: () => {
        const grant = access()
        if (!grant || grant.reader || grant.surface || !projection.allows(undefined, 'workspace')) return
        return grant.preview
          ? 'preview'
          : grant.studio
            ? 'studio'
            : grant.taskOnly
              ? 'board'
              : 'workspace'
      },
      onClose: () => {
        sessions.delete(peer)
        this.access.delete(principal.id)
        this.observers.delete(observer)
        void peer.dispose()
      },
    })
    sessions.set(peer, observer)
    this.observers.add(observer)
    const setGrant = ({
      role,
      sessions,
      commands = ['dsh.command.progress'],
      tools = [],
      extensions = [],
      taskOnly = false,
      studio = false,
      relations = false,
      preview = false,
      desktop = false,
      nsh = false,
      chatSurface = false,
      planner = false,
      workflow = false,
      management = false,
      reader = false,
      surface = false,
      resourceIds,
      permit,
      actionIds,
    }) => {
      if (!Object.hasOwn(rights, role) || peer.signal.aborted) throw Error('Invalid semantic grant')
      this.access.set(principal.id, {
        role,
        planner:
          planner &&
          studio &&
          !preview &&
          actionIds?.length === 1 &&
          actionIds[0] === 'task-layout.save',
        reader,
        permit,
        desktop,
        nsh,
        chatSurface,
        workflow,
        management,
        surface: surface && role === 'workspace' && !taskOnly && !studio && !preview,
        resourceIds: resourceIds === undefined ? undefined : new Set(resourceIds),
        taskOnly: taskOnly || studio || preview,
        studio: studio || preview,
        relations: studio && relations && !preview && actionIds === undefined,
        preview,
        actionIds: actionIds === undefined ? undefined : new Set(actionIds),
        commands: new Set(commands),
        tools: new Set(tools),
        extensions: new Set(extensions),
        sessions: sessions === undefined ? undefined : new Set(sessions),
      })
      this.host.remoteAccess.invalidate(principal)
    }
    const close = observer.close
    try {
      setGrant(grant)
    } catch (error) {
      close()
      throw error
    }
    return {
      request: (request, guard) => observer.request(request, guard),
      close,
      setGrant,
      signal: peer.signal,
    }
  }
}

const failure = code => ({ ok: false, error: code })
const ok = data => ({ ok: true, data })

// Native decides which session projections and commands are visible. The
// shared runtime owns connection identities, observation and dispatch guards.
class NativeProjection {
  constructor(service, peer) {
    this.service = service
    this.peer = peer
    this.subjects = new WeakMap()
  }

  allows(agent, action, id, tool = false) {
    const grant = this.service.access.get(this.peer.principal.id)
    if (!grant || (action === 'execute' && !(tool ? grant.tools : grant.commands).has(id))) return false
    return (
      this.service.host.remoteAccess.decide({
        principal: this.peer.principal,
        action: 'semantic/' + action,
        resources: [agent ? { kind: 'session', id: agent.id } : { kind: 'global' }],
        args: {},
      }).kind === 'allow'
    )
  }

  // Additional host-imposed narrowing for the board connection. A matching
  // read trait never grants execution access to unrelated workspace actions.
  disclosed(record, level) {
    const grant = this.service.access.get(this.peer.principal.id)
    if (!grant) return false
    if (grant.reader)
      return (
        !record.action &&
        !record.command &&
        record.contract[level]?.implements.includes('tasks.v1') === true
      )
    if (record.tool)
      return !grant.taskOnly && !grant.desktop && !grant.surface && grant.tools.has(record.id)
    if (record.management && !grant.management) return false
    if (record.surfaceOnly && !grant.surface) return false
    if (record.id === 'conversation.keep' && !grant.nsh) return false
    if (record.id === 'conversation.pin' && !grant.chatSurface) return false
    if (!record.action && grant.resourceIds && !grant.resourceIds.has(record.id)) return false
    if (record.action && grant.actionIds && !grant.actionIds.has(record.id)) return false
    if (
      record.composeAccess &&
      (grant.role !== 'workspace' || grant.taskOnly || grant.sessions || grant.actionIds)
    )
      return false
    if (grant.desktop) {
      if (record.action) return grant.actionIds?.has(record.id) === true
      const traits = record.contract[level]?.implements ?? []
      return (
        !record.command &&
        ([
          'conversation.list',
          'conversation.detail',
          'conversation.history',
          'settings.models',
          'task-layout.list',
        ].includes(record.id) ||
          traits.includes('view.v1') ||
          traits.includes('tasks.v1'))
      )
    }
    if (!grant.taskOnly) return true
    if (grant.preview && (record.action || record.id === 'task-layout.list')) return false
    if (grant.studio && record.global && record.workspace) {
      if (
        record.version === 1 &&
        ['task-layout.list', 'task-layout.save', 'task-layout.remove'].includes(record.id)
      )
        return true
      if (
        !record.action &&
        record.contract[level]?.implements?.some(t => t === 'view.v1' || t === 'task-view.v1')
      )
        return true
    }
    if (record.action)
      return record.action.effect === 'task-transition' && record.relation === 'transition'
    return !record.command && record.contract[level]?.implements?.includes('tasks.v1') === true
  }

  *contributions() {
    const { host, layers } = this.service
    for (const agent of [undefined, ...host.agents.list()]) {
      if (!this.allows(agent, agent ? 'summary' : 'workspace')) continue
      if (agent && !this.subjects.has(agent)) this.subjects.set(agent, randomUUID())
      const subject = agent ? this.subjects.get(agent) : 'application'
      const records = [...layers.merge(agent, layer => layer).values()]
      for (const record of records) {
        if (!live(record.owner) || !!record.global !== !agent) continue
        if (record.workspace && !this.allows(agent, 'workspace')) continue
        const level = record.workspace
          ? 'read'
          : record.command || record.tool
            ? 'execute'
            : record.read && this.allows(agent, 'read')
              ? 'read'
              : 'summary'
        if (
          !record.workspace &&
          (!this.allows(agent, level, record.id, !!record.tool) ||
            (!record.command && !record.tool && !record[level]))
        )
          continue
        if (!this.disclosed(record, level) || !available(record, agent)) continue
        const tools = record.tool && host.get('tools')
        const tool = tools?.get(record.tool.name, agent)
        if (record.tool && (!tool || tool !== record.tool)) continue
        const command = record.command && host.commands.find(agent, record.command.name)
        if (record.command && (!command || command.handler !== record.command.handler)) continue
        const current = () =>
          live(record.owner) &&
          this.disclosed(record, level) &&
          (!agent || host.agents.get(agent.id) === agent) &&
          this.allows(agent, record.workspace ? 'workspace' : level, record.id, !!record.tool) &&
          layers.merge(agent, layer => layer).get(record.key) === record &&
          available(record, agent) &&
          (!tool || host.get('tools')?.get(tool.name, agent) === tool) &&
          (!command || host.commands.find(agent, record.command.name) === command)
        const projected =
          tool &&
          toolContract(tool, async (args, signal) => {
            const toolStep = ToolStep.capture(tools, agent)
            if (!toolStep.declares(tool) || !current() || signal.aborted) return failure('retired')
            const callId = randomUUID()
            const batch = await tools.execute({
              agent,
              signal,
              toolStep,
              calls: [
                { type: 'tool-call', id: callId, name: tool.name, arguments: JSON.stringify(args) },
              ],
            })
            const item = batch.results[0]
            if (item?.callId !== callId || item.result.isError) return failure('tool-refused')
            return ok(item.result.value)
          })
        const invoke = async (input, signal, resolve, operation) => {
          if (projected) return projected.invoke(input, signal)
          if (record.action) {
            const parsed = record.action.input.safeParse(input)
            if (!parsed.success) return failure('invalid')
            if (!current() || signal.aborted) return failure('retired')
            try {
              const data = await record.action.run(
                agent,
                parsed.data,
                signal,
                resolve,
                operation,
                this.peer,
              )
              if (data?.accepted === false) return failure(data.reason)
              return ok(data ?? null)
            } catch (error) {
              return failure(error?.name === 'SettingsConflictError' ? 'conflict' : 'failed')
            }
          }
          if (!input || typeof input !== 'object' || Array.isArray(input)) return failure('invalid')
          const line = commandContract(command, record.acceptsText === true).line(input)
          if (!line) return failure('invalid')
          if (!current() || signal.aborted) return failure('retired')
          const result = await host.commands.execute(agent, line, [], signal)
          if (!result) return failure('retired')
          return result.result.kind === 'success'
            ? ok({ commandId: result.commandId, text: result.result.text ?? '' })
            : failure('failed')
        }
        yield {
          subject,
          ...(agent && record.workspace && !this.service.access.get(this.peer.principal.id)?.taskOnly
            ? { sessionId: agent.id }
            : {}),
          id: record.id,
          version: record.version,
          title: record.title,
          access: record.action ? 'execute' : level,
          relation: record.relation,
          owner: record.owner.name,
          fiber: record.owner.uid,
          identity: record,
          handler: command || tool,
          guarded: record.action?.guarded === true,
          contract: projected?.contract ?? record.contract[level],
          current,
          ...(command || tool || record.action ? { invoke } : { read: () => record[level](agent) }),
        }
      }
    }
  }
}
