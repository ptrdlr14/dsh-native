/** Lazy assembly of generated Remote definitions using caller-supplied Zod; no runtime imports. */

import type { z } from 'zod'
import type {
  InvocationDescriptor,
  RemoteResource,
  RemoteSelection,
  RemoteSemantic,
  TypertClientRemote,
  TypertRemoteCodecSpec,
  TypertRemoteInfo,
  TypertRemoteInputOptions,
  TypertRemoteMethod,
  TypertRemoteParameterSpec,
  TypertRemoteSpec,
  TypertRemoteValue,
} from './types.ts'

function fail(key: string): never {
  throw new TypeError(`typert: invalid Remote semantic.${key}`)
}

function record(value: unknown, key: string, allowed?: readonly string[]): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) fail(key)
  const prototype: unknown = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) fail(key)
  const entries = Reflect.ownKeys(value).map((field): [string, unknown] => {
    if (typeof field !== 'string' || !field.trim() || ['__proto__', 'prototype', 'constructor'].includes(field)
      || (allowed && !allowed.includes(field))) fail(key)
    const slot = Object.getOwnPropertyDescriptor(value, field)
    if (!slot || !('value' in slot) || !slot.enumerable) fail(key)
    return [field, slot.value]
  })
  if (!entries.length) fail(key)
  return Object.fromEntries(entries)
}

function text(value: unknown, key: string): string {
  if (typeof value !== 'string' || !value.trim()) fail(key)
  return value
}

/**
 * Validate and detach an annotation. No fallback to caller-owned mutable data.
 * @param value - literal semantic options or generated manifest data.
 * @param inputs - known wire names when a descriptor has been assembled.
 * @returns a frozen projection, with absent keys omitted.
 * @throws TypeError for unknown properties, invalid types or an unknown selection input.
 */
export function remoteSemantic(value: unknown, inputs?: ReadonlySet<string>): RemoteSemantic {
  const data = record(value, 'options', ['title', 'implements', 'fields', 'selection', 'resource'])
  const result: {
    title?: string
    implements?: readonly string[]
    fields?: Readonly<Record<string, string>>
    selection?: RemoteSelection
    resource?: RemoteResource
  } = {}
  if (Object.hasOwn(data, 'title')) result.title = text(data.title, 'title')
  if (Object.hasOwn(data, 'implements')) {
    const traits = data.implements
    if (!Array.isArray(traits) || !traits.length) fail('implements')
    const names = Array.from(traits, (item: unknown) => text(item, 'implements'))
    if (names.some(name => !/^[a-z][a-z0-9.-]*$/.test(name)) || new Set(names).size !== names.length) fail('implements')
    result.implements = Object.freeze(names)
  }
  if (Object.hasOwn(data, 'fields')) {
    const fields = record(data.fields, 'fields')
    result.fields = Object.freeze(Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, text(v, 'fields')])))
  }
  if (Object.hasOwn(data, 'selection')) {
    const link = record(data.selection, 'selection', ['from', 'collection', 'value', 'label', 'input', 'relation'])
    const input = text(link.input, 'selection.input')
    if (inputs && !inputs.has(input)) fail('selection.input')
    const from = text(link.from, 'selection.from')
    if (!/^[^#\s]+#[\w$.-]+\/[\w$.-]+$/.test(from)) fail('selection.from')
    const relation = Object.hasOwn(link, 'relation') ? text(link.relation, 'selection.relation') : undefined
    if (relation && !/^[a-z][a-z0-9.-]*$/.test(relation)) fail('selection.relation')
    result.selection = Object.freeze({
      from,
      ...(relation ? { relation } : {}),
      collection: link.collection === '' ? '' : text(link.collection, 'selection.collection'),
      value: text(link.value, 'selection.value'),
      label: text(link.label, 'selection.label'),
      input,
    })
  }
  if (Object.hasOwn(data, 'resource')) {
    const spec = record(data.resource, 'resource', ['kind', 'collection', 'key', 'label', 'observe'])
    const kind = text(spec.kind, 'resource.kind')
    const observe = text(spec.observe, 'resource.observe')
    if (!/^[a-z][a-z0-9.-]*$/.test(kind)) fail('resource.kind')
    if (!/^[\w$-][\w$.-]*$/.test(observe)) fail('resource.observe')
    if (inputs?.size) fail('resource.inputs')
    result.resource = Object.freeze({
      kind,
      observe,
      collection: spec.collection === '' ? '' : text(spec.collection, 'resource.collection'),
      key: text(spec.key, 'resource.key'),
      label: text(spec.label, 'resource.label'),
    })
  }
  return Object.freeze(result)
}

type Method = TypertRemoteMethod<object, unknown> | TypertRemoteMethod<object, unknown, 'stream', unknown>
type Parameter = TypertRemoteParameterSpec & { readonly wire: string }
type Index = Pick<TypertRemoteInfo, 'descriptors' | 'methods'>

/**
 * Retain one generated definition per endpoint without constructing parsers or projections.
 * The class instance builds its shared descriptor/method index on first access;
 * input schemas and JSON Schema projections are cached only when requested.
 * @param spec - compiler-produced method facts and Zod factories.
 * @param zod - the generated artifact's Zod runtime for named-input parsers.
 * @returns a lazy, mountable info instance with no registration or transport effects.
 */
export function createTypertRemoteInfo(spec: TypertRemoteSpec, zod: typeof z): TypertRemoteInfo {
  return new RemoteInfo(spec, zod)
}

class RemoteInfo implements TypertRemoteInfo {
  private index?: Index

  constructor(private readonly spec: TypertRemoteSpec, private readonly zod: typeof z) {}

  get package(): string { return this.spec.package }
  get descriptors(): readonly InvocationDescriptor[] { return this.resolve().descriptors }
  get methods(): TypertRemoteInfo['methods'] { return this.resolve().methods }

  private resolve(): Index {
    if (this.index !== undefined) return this.index
    const zod = this.zod
    const descriptors: InvocationDescriptor[] = []
    const methods = Object.create(null) as Record<string, Method>
    for (const [endpoint, definition] of Object.entries(this.spec.methods)) {
      const separator = endpoint.indexOf('/')
      const namespace = endpoint.slice(0, separator)
      const method = endpoint.slice(separator + 1)
      const parameters = definition.parameters.map(parameter => ({ ...parameter, wire: parameter.wire ?? parameter.name }))
      const descriptor = {
        ...definition,
        ...(definition.semantic === undefined ? {} : {
          semantic: remoteSemantic(definition.semantic, new Set(parameters.map(p => p.wire))),
        }),
        id: `${this.spec.package}#${endpoint}`,
        namespace,
        method,
        parameters,
        result: definition.result.description === undefined ? definition.result : new ResultValue(definition.result),
      }
      if (definition.invocation.kind === 'direct') {
        const inputs: [NamedInput?, NamedInput?] = []
        const direct = Object.assign(descriptor, {
          input(options?: TypertRemoteInputOptions) {
            const strict = options?.strict === true
            return inputs[strict ? 1 : 0] ??= new NamedInput(parameters, strict, zod)
          },
          invoke(remote: TypertClientRemote, input: object, signal?: AbortSignal) {
            const named = input as Readonly<Record<string, unknown>>
            const values = parameters.map(parameter => named[parameter.wire])
            if (definition.cancellation !== undefined) values.push(signal)
            // Namespace access retains the Gateway's mount checks and scoped receiver policy.
            const receiver = Reflect.get(remote, namespace) as object
            const call = Reflect.get(receiver, method) as (...args: unknown[]) => ReturnType<Method['invoke']>
            return call.apply(receiver, values)
          },
        })
        // The generated namespace return type is selected by this same descriptor's mode.
        methods[endpoint] = direct as Method
      }
      descriptors.push(descriptor)
    }
    return this.index = { descriptors, methods }
  }
}

/**
 * Narrow a Registry descriptor to its generated direct-method capabilities.
 * @param descriptor - a live descriptor, including possible source fallback or Context-only receivers.
 * @returns whether generated named input and direct invocation are available.
 */
export function isTypertRemoteMethod(descriptor: InvocationDescriptor): descriptor is Method {
  return descriptor.invocation.kind === 'direct' && descriptor.result.mode === 'strict'
    && 'input' in descriptor && typeof descriptor.input === 'function'
    && 'invoke' in descriptor && typeof descriptor.invoke === 'function'
}

function optional(parameter: Parameter): boolean {
  return parameter.source === 'json' && parameter.acceptsUndefined === true
}

class NamedInput implements TypertRemoteValue<object> {
  private schema?: z.ZodType<object>
  private projection?: Pick<TypertRemoteValue, 'jsonSchema' | 'jsonSchemaError'>

  constructor(
    private readonly parameters: readonly Parameter[],
    private readonly strict: boolean,
    private readonly zod: typeof z,
  ) {}

  private codec(parameter: Parameter): TypertRemoteCodecSpec {
    return this.strict ? parameter.strictCodec : parameter.codec
  }

  readonly create = (): z.ZodType<object> => this.schema ??= this.zod.strictObject(Object.fromEntries(this.parameters.map((parameter) => {
    const value = this.codec(parameter).create()
    return [parameter.wire, optional(parameter) ? value.optional() : value.nonoptional()]
  })))

  get jsonSchema(): TypertRemoteValue['jsonSchema'] { return this.project().jsonSchema }
  get jsonSchemaError(): string | undefined { return this.project().jsonSchemaError }

  private project(): NonNullable<NamedInput['projection']> {
    if (this.projection !== undefined) return this.projection
    const unavailable = this.parameters.find(parameter => this.codec(parameter).jsonSchema === undefined)
    if (unavailable !== undefined) {
      return this.projection = { jsonSchemaError: this.codec(unavailable).jsonSchemaError ?? `No JSON Schema for parameter ${unavailable.wire}` }
    }
    return this.projection = {
      jsonSchema: {
        type: 'object',
        properties: Object.fromEntries(this.parameters.map(parameter => [parameter.wire, {
          ...this.codec(parameter).jsonSchema,
          ...(parameter.description === undefined ? {} : { description: parameter.description }),
        }])),
        required: this.parameters.filter(parameter => !optional(parameter)).map(parameter => parameter.wire),
        additionalProperties: false,
      },
    }
  }
}

class ResultValue implements TypertRemoteCodecSpec {
  private projection?: { readonly value: TypertRemoteValue['jsonSchema'] }

  constructor(private readonly spec: TypertRemoteCodecSpec) {}

  get mode(): 'strict' { return this.spec.mode }
  get typeSymbol(): string { return this.spec.typeSymbol }
  get create(): TypertRemoteCodecSpec['create'] { return this.spec.create }
  get decode(): TypertRemoteCodecSpec['decode'] { return this.spec.decode }
  get encode(): TypertRemoteCodecSpec['encode'] { return this.spec.encode }
  get description(): string | undefined { return this.spec.description }
  get jsonSchemaError(): string | undefined { return this.spec.jsonSchemaError }
  get jsonSchema(): TypertRemoteValue['jsonSchema'] {
    if (this.projection === undefined) {
      const schema = this.spec.jsonSchema
      this.projection = { value: schema === undefined ? undefined : { ...schema, description: this.spec.description } }
    }
    return this.projection.value
  }
}
