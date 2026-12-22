/** Explicit capability publications owned by the calling Cordis Fiber. */
import { z } from 'zod'
import { FiberState, type Context } from '@deepseek-ai/cordis'
import type { PeerScope } from '@deepseek-ai/dsh-typert-protocol'
import type { SemanticContribution } from './runtime.ts'

/** The Host authorizes this exact object. A replacement cannot inherit a grant by name. */
export interface SemanticExtension {
  readonly id: string
  readonly version: number
  readonly protocol: 1
  readonly title: string
  readonly contract: SemanticContribution['contract'] & Readonly<Record<string, unknown>>
  readonly read?: () => unknown
  readonly invoke?: NonNullable<SemanticContribution['invoke']>
  readonly guarded?: boolean
  /** Further restrict the Host grant. */
  visible(peer: PeerScope): boolean
}

// Only complete, flat schemas can become automatic forms. Providers still validate at commit.
const scalar = z.strictObject({
  type: z.enum(['string', 'integer', 'number', 'boolean']),
  title: z.string().optional(), description: z.string().optional(),
  minimum: z.number().optional(), maximum: z.number().optional(),
  enum: z.array(z.union([z.string(), z.number(), z.boolean()])).min(1).max(64).optional(),
})
const schema = z.strictObject({
  type: z.literal('object'), additionalProperties: z.literal(false),
  properties: z.record(z.string().regex(/^[a-zA-Z][\w-]{0,63}$/), scalar),
  required: z.array(z.string()), title: z.string().optional(), description: z.string().optional(),
})
interface ScalarField {
  name: string
  title: string
  type: z.infer<typeof scalar>['type']
  required: boolean
  minimum: number | undefined
  maximum: number | undefined
  choices: z.infer<typeof scalar>['enum']
}

/** Derive scalar controls without reading values or granting access.
 * @param input - a closed JSON object schema.
 * @param labels - optional labels supplied by the declaration or an overlay.
 * @returns a complete field list or undefined for unsupported input shapes.
 */
export function scalarFields(input: unknown, labels: Readonly<Record<string, string>> = {}): ScalarField[] | undefined {
  const parsed = schema.safeParse(input)
  if (!parsed.success) return
  const { properties, required } = parsed.data
  const names = Object.keys(properties)
  if (names.length > 16 || names.some(name => ['constructor', 'prototype'].includes(name)) ||
    required.some(name => !Object.hasOwn(properties, name))) return
  return Object.entries(properties).map(([name, field]) => ({
    name, title: (Object.hasOwn(labels, name) ? labels[name] : undefined) ?? field.title ?? field.description ?? name,
    type: field.type, required: required.includes(name),
    minimum: field.minimum, maximum: field.maximum, choices: field.enum,
  }))
}

function describeExtension(definition: SemanticExtension): SemanticExtension['contract'] {
  const contract = { ...structuredClone(definition.contract) }
  delete contract.basicFields
  if (!definition.guarded || !definition.invoke || typeof contract.target !== 'string') return contract
  const basicFields = scalarFields(contract.input)
  if (!basicFields || basicFields.some(field => field.name === 'revision' && field.type !== 'integer')) return contract
  return { ...contract, basicFields }
}

interface Activation {
  readonly definition: SemanticExtension
  readonly owner: Context
  readonly snapshots: Set<() => void>
}

/** Per-service activations. Never use this as a global catalog. */
export class Extensions {
  private readonly active = new Map<string, Map<SemanticExtension, Activation>>()
  constructor(private readonly changed: () => void) {}

  /** Install a caller-owned resource or action.
   * @param ctx - declaring plugin context.
   * @param definition - exact Host-approved declaration.
   * @returns an invalidator for a changed snapshot or visibility rule.
   */
  publish(ctx: Context, definition: SemanticExtension): (scope?: 'snapshot') => void {
    const { id, version, protocol, contract } = definition
    const key = id + '@' + String(version)
    const bucket = this.active.get(key) ?? new Map<SemanticExtension, Activation>()
    if (!Object.is(protocol, 1) || !/^plugin\.[a-z][a-z0-9.-]{0,87}$/.test(id) || !Number.isSafeInteger(version) || version < 1 ||
      !definition.title || !contract.implements.length || !!definition.read === !!definition.invoke ||
      typeof definition.visible !== 'function' || bucket.has(definition)) throw new Error('Invalid semantic extension')
    const activation = {
      owner: ctx, snapshots: new Set<() => void>(),
      definition: { ...definition, contract: describeExtension(definition) },
    }
    ctx.effect(() => {
      this.active.set(key, bucket)
      bucket.set(definition, activation)
      this.changed()
      return () => {
        bucket.delete(definition)
        if (!bucket.size) this.active.delete(key)
        this.changed()
      }
    })
    return (scope) => {
      if (bucket.get(definition) !== activation) return
      if (scope === 'snapshot') {
        for (const refresh of [...activation.snapshots]) refresh()
      } else this.changed()
    }
  }

  /** Filter before resolving replacements so an invisible overlay cannot suppress a visible provider.
   * @param peer - caller of the semantic session.
   * @param grants - exact definitions selected by the trusted Host.
   * @returns visible binding candidates without any private runtime data in their descriptions.
   */
  *sources(peer: PeerScope, grants: Pick<ReadonlySet<SemanticExtension>, 'has'>): Iterable<SemanticContribution> {
    const selected = (key: string) => {
      const bucket = this.active.get(key)
      if (!bucket) return
      let winner: Activation | undefined
      for (const [token, activation] of bucket) {
        try {
          if (grants.has(token) && activation.owner.fiber.state === FiberState.ACTIVE &&
            Object.is(activation.definition.visible(peer), true)) winner = activation
        } catch {
          // A failing visibility rule hides only its own publication.
        }
      }
      return winner
    }
    for (const key of this.active.keys()) {
      const activation = selected(key)
      if (!activation) continue
      const { definition, owner } = activation
      const { id, version, title, contract, read, invoke } = definition
      yield {
        subject: 'application', identity: activation, owner: owner.fiber.name, fiber: owner.fiber.uid,
        id, version, title, contract, access: invoke ? 'execute' : 'read',
        relation: invoke ? 'supports' : 'provides', guarded: !!definition.guarded,
        current: () => selected(key) === activation,
        onSnapshot(refresh, signal) {
          activation.snapshots.add(refresh)
          signal.addEventListener('abort', () => { activation.snapshots.delete(refresh) }, { once: true })
        },
        ...read ? { read } : {}, ...invoke ? { invoke } : {},
      }
    }
  }
}
