import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { Peer } from '@deepseek-ai/dsh-client-connection'
import { Remote, TypertRemoteService, createTypertRemoteInfo, type TypertResource, type TypertLookup } from '@deepseek-ai/dsh-typert-protocol'
import Registry from '@deepseek-ai/dsh-typert-registry'
import Access, { type RemoteAccessCondition } from '@deepseek-ai/dsh-api-remote-access'
import Gateway from '@deepseek-ai/dsh-api-gateway'
import { z } from 'zod'
import SemanticActions from '../src/index.ts'
import { openSemanticSession, type SemanticEntry } from '../src/runtime.ts'

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface TypertLookupMap { sampleAccount: TypertLookup<{ caption: string }, string> }
  interface TypertResourceMap { 'sample-account': TypertResource<string> }
  interface PrincipalMap {
    'action-reader': { readonly kind: 'action-reader' }
  }
}

class TextFixture extends TypertRemoteService {
  rows = [{ key: 'one', caption: 'One' }]
  @Remote
  entries() { return this.rows }

  @Remote({ mode: 'stream' })
  async *changes(signal: AbortSignal) {
    signal.throwIfAborted()
    yield this.rows
  }

  constructor(ctx: Context) {
    super(ctx, 'fixtureText')
  }

  @Remote
  label(account: { caption: string }, text: string): string { return account.caption + text }

  @Remote
  format(text: string): string {
    return this.ctx.invocation!.peer.principal.kind + ':' + text.toUpperCase()
  }
}

const codec = {
  mode: 'strict' as const,
  typeSymbol: '@fixture/text#Value',
  create: () => z.string(),
  jsonSchema: { type: 'string' },
}
const endpoint = 'fixtureText/format'
const info = createTypertRemoteInfo({
  package: '@fixture/text',
  methods: {
    [endpoint]: {
      service: 'fixtureText',
      invocation: { kind: 'direct' },
      parameters: [{ name: 'text', source: 'json', codec, strictCodec: codec }],
      result: codec,
    },
  },
}, z)
const id = '@fixture/text#' + endpoint
const publication = new Set([id])
const contribution = {
  package: info.package,
  face: 'host' as const,
  schemas: [],
  model: { services: [], events: [], objects: [] },
  invocations: info.descriptors,
}

async function setup(ctx: Context) {
  await ctx.plugin(Registry)
  await ctx.plugin(Access)
  await ctx.plugin(Gateway)
  await ctx.plugin(SemanticActions)
  const peer = new Peer(ctx, { principal: { kind: 'action-reader' } })
  const list = () => ctx.semanticActions.list(peer, publication)
  const condition: RemoteAccessCondition<'global'> = ({ args }) =>
    args?.text === 'denied' ? { kind: 'deny', reason: 'restricted' } : { kind: 'allow' }
  const grant = () => ctx.remoteAccess.registerPolicy('action-reader', {
    bindings: () => [{
      resource: { kind: 'global' },
      role: { name: 'read', resource: 'global', actions: [endpoint] },
      condition,
    }],
  })
  return { peer, list, grant }
}

function only<T>(items: T[]): T {
  if (items.length !== 1 || items[0] === undefined) throw new Error('expected exactly one action')
  return items[0]
}

describe('Typert action projection without an application shell', () => {
  it('binds an authorized lookup to its Host subject and withdraws on provider removal', async () => {
    const ctx = new Context()
    try {
      const { peer } = await setup(ctx)
      await ctx.plugin(TextFixture)
      const method = 'fixtureText/label'
      const generated = createTypertRemoteInfo({
        package: '@fixture/account', methods: {
          [method]: {
            service: 'fixtureText', invocation: { kind: 'direct' },
            parameters: [
              { name: 'account', wire: 'accountId', source: 'lookup', lookup: 'sampleAccount', codec, strictCodec: codec },
              { name: 'text', source: 'json', codec, strictCodec: codec },
            ], result: codec,
          },
        },
      }, z)
      ctx.typert.register({ ...contribution, package: generated.package, invocations: generated.descriptors })
      const target = { subject: 'seen', resource: { kind: 'sample-account' as const, id: 'private' }, identity: {}, current: () => true }
      ctx.remoteAccess.registerPolicy('action-reader', {
        bindings: () => [{ resource: target.resource, role: { resource: 'sample-account', name: 'reader', actions: [method] } }],
      })
      const published = new Set([generated.package + '#' + method])
      const session = openSemanticSession(peer, { published, targets: () => [target], notify() {} })
      const entries = async () => {
        const result = await session.request({ op: 'discover' })
        if (!result.ok) throw new Error(result.error)
        return (result.data as { entries: SemanticEntry[] }).entries
      }
      expect(await entries()).toEqual([])
      const drop = ctx.typert.lookups.register('sampleAccount', {
        parameter: 'account', wire: 'accountId', resource: 'sample-account',
        hostTypeSymbol: '@fixture/account#Account', wireTypeSymbol: codec.typeSymbol,
        resolve: (value: string) => value === 'private' ? { caption: 'ok' } : undefined,
      })
      const { ref } = only(await entries())
      const desc = await session.request({ op: 'describe', ref })
      expect(JSON.stringify(desc)).not.toMatch(/accountId|private/)
      const call = (input: unknown) => session.request({ op: 'invoke', ref, input })
      expect((await call({ text: '!', accountId: 'other' })).ok).toBe(false)
      expect(await call({ text: '!' })).toEqual({ ok: true, data: 'ok!' })
      await drop()
      expect((await call({ text: '!' })).ok).toBe(false)
      expect(await entries()).toEqual([])
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('requires both grants, filters relation targets and validates stable keys on a root array', async () => {
    const ctx = new Context()
    try {
      const { peer } = await setup(ctx)
      await ctx.plugin(TextFixture)
      const read = 'fixtureText/entries'
      const watch = 'fixtureText/changes'
      const actions: Array<typeof read | typeof watch | typeof endpoint> = [read]
      ctx.remoteAccess.registerPolicy('action-reader', {
        bindings: () => [{ resource: { kind: 'global' }, role: { resource: 'global', name: 'fixture', actions } }],
      })
      const parser = z.array(z.object({ key: z.string(), caption: z.string() }))
      const result = { ...codec, typeSymbol: '@fixture/text#Rows', create: () => parser, jsonSchema: z.toJSONSchema(parser) }
      const method = { service: 'fixtureText', invocation: { kind: 'direct' } as const, parameters: [], result }
      const resource = { kind: 'fixture.rows.v1', collection: '', key: 'key', label: 'caption', observe: 'changes' }
      const methods = createTypertRemoteInfo({
        package: info.package,
        methods: {
          [read]: { ...method, semantic: { resource } },
          [watch]: { ...method, mode: 'stream', cancellation: { parameter: 'signal' } },
        },
      }, z)
      ctx.typert.register({ ...contribution, invocations: [...methods.descriptors, ...info.descriptors] })
      const reads = new Set([id, info.package + '#' + read, info.package + '#' + watch])
      const list = () => ctx.semanticActions.list(peer, reads)
      expect(only(list()).resource).toBeUndefined()
      actions.push(watch)
      const feed = only(list()).resource
      if (!feed) throw new Error('missing resource')
      const signal = new AbortController().signal
      expect((await feed.observe(signal)[Symbol.asyncIterator]().next()).value).toEqual([{ key: 'one', caption: 'One' }])
      actions.push(endpoint)
      const selection = {
        from: info.package + '#' + read, collection: '', value: 'key', label: 'caption', input: 'text', relation: 'display',
      }
      const remove = ctx.semanticActions.annotate(id, { title: 'Display', selection })
      const target = only(list().filter(item => item.id === id))
      expect(feed.relation(target)).toEqual({ name: 'display', target: id, field: 'key', input: 'text' })
      await remove()
      expect(feed.relation(target)).toBeUndefined()
      const fixture = ctx.get('fixtureText') as TextFixture
      fixture.rows.push({ key: 'one', caption: 'Repeated' })
      await expect(feed.observe(signal)[Symbol.asyncIterator]().next()).rejects.toThrow('Invalid resource identity')
      actions.splice(1)
      expect(feed.current()).toBe(false)
      await expect(feed.observe(signal)[Symbol.asyncIterator]().next()).rejects.toThrow('retired')
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('requires a publication, active receiver and grant, preserving the caller and strict codecs', async () => {
    const ctx = new Context()
    try {
      const { peer, list, grant } = await setup(ctx)
      ctx.typert.register(contribution)
      expect(list()).toHaveLength(0)
      const revoke = grant()
      expect(list()).toHaveLength(0)
      await ctx.plugin(TextFixture)
      expect(ctx.semanticActions.list(peer, new Set())).toHaveLength(0)
      const action = only(list())
      const signal = new AbortController().signal
      expect(action.input).toMatchObject({ required: ['text'], additionalProperties: false })
      await expect(action.invoke({ text: 'hello' }, signal)).resolves.toBe('action-reader:HELLO')
      await expect(action.invoke({ text: 'hello', extra: 1 }, signal)).rejects.toThrow()
      await expect(action.invoke({ text: 'denied' }, signal)).rejects.toMatchObject({ code: 'remote-access/denied' })
      revoke()
      expect(list()).toHaveLength(0)
      await expect(action.invoke({ text: 'hello' }, signal)).rejects.toThrow('retired')
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('retires sessions’ action references synchronously on same-turn revocation and regrant', async () => {
    const ctx = new Context()
    try {
      const { peer, grant } = await setup(ctx)
      await ctx.plugin(TextFixture)
      ctx.typert.register(contribution)
      const revoke = grant()
      const session = openSemanticSession(peer, { published: publication, notify() {} })
      const lookup = async () => {
        const result = await session.request({ op: 'discover' })
        if (!result.ok) throw new Error(result.error)
        return only((result.data as { entries: SemanticEntry[] }).entries).ref
      }
      const ref = await lookup()
      const invoke = (target: string) => session.request({ op: 'invoke', ref: target, input: { text: 'ok' } })
      expect(await invoke(ref)).toEqual({ ok: true, data: 'action-reader:OK' })
      revoke()
      grant()
      const next = await lookup()
      expect(next).not.toBe(ref)
      expect(await invoke(ref)).toMatchObject({ error: 'unavailable' })
      expect(await invoke(next)).toMatchObject({ data: 'action-reader:OK' })
      expect(await session.request({ op: 'inspect' })).toMatchObject({ error: 'unavailable' })
      expect(await session.request({ op: 'discover', principal: 'owner' })).toMatchObject({ error: 'invalid' })
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('retires old offers across overlays, receiver reloads and identical manifest re-registration', async () => {
    const ctx = new Context()
    try {
      const { list, grant } = await setup(ctx)
      grant()
      const service = await ctx.plugin(TextFixture)
      const unregister = ctx.typert.register(contribution)
      const plain = only(list())
      const overlay = await ctx.plugin({
        name: 'fixture-action-label',
        inject: ['semanticActions'],
        apply(c) { c.semanticActions.annotate(id, { title: 'Format' }) },
      })
      const enhanced = only(list())
      expect(enhanced.title).toBe('Format')
      expect(enhanced.input).toEqual(plain.input)
      expect(plain.current()).toBe(false)
      await overlay.dispose()
      const restored = only(list())
      expect(restored.title).toBe(endpoint)
      expect(plain.current()).toBe(false)
      expect(enhanced.current()).toBe(false)
      await unregister()
      ctx.typert.register(contribution)
      expect(restored.current()).toBe(false)
      const prior = only(list())
      await service.dispose()
      expect(list()).toHaveLength(0)
      await ctx.plugin(TextFixture)
      expect(prior.current()).toBe(false)
      expect(only(list()).current()).toBe(true)
    } finally {
      await ctx.fiber.dispose()
    }
  })
})
