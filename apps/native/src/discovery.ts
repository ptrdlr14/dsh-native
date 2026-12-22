import type { Context } from '@deepseek-ai/cordis'
import { active, identity } from './lifecycle.ts'

export function ownerInfo(ctx: Context) {
  return { ...identity(ctx), active: active(ctx) }
}

export interface Region {
  id: string
  role: string
  label: string
}
export interface Command {
  id: string
  node: string
  label: string
  description: string
  affects: string[]
  input?: 'text'
  destructive?: boolean
  external?: boolean
  allowAgent?: boolean
}
export type Field = 'count' | 'flag' | readonly string[]
export type Projection = { fields: Record<string, Field>; read: () => Record<string, unknown> }
export function project({ fields, read }: Projection) {
  try {
    const values = read()
    return Object.fromEntries(
      Object.entries(fields).map(([key, type]) => {
        const v = values[key]
        const ok =
          type === 'count'
            ? typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
            : type === 'flag'
              ? typeof v === 'boolean'
              : typeof v === 'string' && type.includes(v)
        return [key, ok ? v : null]
      }),
    )
  } catch {
    return null
  }
}

export function describeCommand(c: Command) {
  return {
    id: c.id,
    node: c.node,
    label: c.label,
    description: c.description,
    affects: [...c.affects],
    input: c.input === 'text' ? { type: 'string', minLength: 1, maxLength: 16000 } : { type: 'null' },
    output: {
      type: 'object',
      required: ['accepted'],
      properties: { accepted: { type: 'boolean' }, reason: { type: 'string' } },
    },
    external: !!c.external,
    destructive: !!c.destructive,
    allowAgent: c.allowAgent === true && !c.destructive && !c.external,
  }
}
export interface Description {
  actions?: Command[]
  projection?: Projection
  purpose?: string
  keywords?: string[]
  regions?: Region[]
}

export function describeEntry(d: Description) {
  return {
    actions: (d.actions ?? []).map(describeCommand),
    purpose: d.purpose ?? '',
    keywords: [...(d.keywords ?? [])],
    regions: (d.regions ?? []).map(({ id, role, label }) => ({ id, role, label })),
  }
}
