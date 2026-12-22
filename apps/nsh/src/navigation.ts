import { computed, signal, type Accessor } from 'nsh'
import type { Entry } from './transport'
import type { Renderer } from './extension-api'

export type FormField = {
  name: string
  type: string
  title: string
  required: boolean
  minimum?: number
  maximum?: number
  choices?: Array<string | number | boolean>
}
export interface OutputSchema {
  description?: string
  properties?: Record<string, OutputSchema>
  items?: OutputSchema
}
export type ReadForm = {
  id: string
  ref: string
  title: string
  action?: Entry
  fields?: FormField[]
  output?: OutputSchema
}
export type Collection = {
  id: string
  ref: string
  title: string
  key: string
  label: string
  collection?: string
  fields: Record<string, { type: string; description?: string }>
}
type Contract = {
  resource?: { key: string; label: string; collection?: string }
  output?: OutputSchema
  workspace?: { panels: { source: string; view: string }[] }
  basicFields?: FormField[]
  entry?: { title: string; intent?: string; badge?: string; preferred?: string }
  target?: string
  view?: {
    output?: OutputSchema
    controls?: FormField[]
    renderer: string
    requires?: string[]
    order: number
    instrument?: Instrument
  }
}
export interface Instrument {
  read?: { id: string; version: number }
  command?: { id: string; version: number }
  kind: string
  dimensions: string
  values: string
  revision: string
  active: string
  series: string
  controls?: Record<string, string>
  presets?: { title: string; name: string }[]
}
export function createNavigation(
  entries: Accessor<Entry[]>,
  saved: Accessor<{ id: string; title: string }[]>,
) {
  const installed = signal<Renderer[]>([])
  const contracts = signal(new Map<string, Contract>())
  let generation = 0
  function register(renderer: Renderer) {
    if (
      !renderer.id ||
      ['basic', 'panels'].includes(renderer.id) ||
      !renderer.trait ||
      typeof renderer.render !== 'function' ||
      installed().some(r => r.id === renderer.id)
    )
      throw Error('Invalid or duplicate renderer')
    installed.update(list => [...list, renderer])
    return () => {
      installed.update(list => list.filter(r => r !== renderer))
    }
  }
  const visibleEntry = (e: Entry) =>
    !e.sessionId &&
    e.version === 1 &&
    (e.id.startsWith('plugin.') || (e.id.startsWith('form:') && e.implements.includes('form.v1')))
  async function refresh(describe: (ref: string) => Promise<{ contract: Contract }>) {
    const serial = ++generation
    const visible = entries().filter(e => visibleEntry(e) || e.implements.includes('typert-resource.v1'))
    const next = new Map<string, Contract>()
    for (const item of visible) {
      if (serial !== generation) return
      try {
        const spec = contracts().get(item.ref) ?? (await describe(item.ref)).contract
        next.set(item.ref, spec)
      } catch {
        /* Missing descriptions cannot confer a binding. */
      }
    }
    if (serial === generation) contracts.set(next)
  }
  const choices = computed(() => {
    const all = entries().filter(visibleEntry)
    const specs = contracts()
    const live = all
      .filter(
        e =>
          e.kind === 'resource' &&
          (!e.implements.includes('view.v1') || e.implements.includes('form.v1')),
      )
      .map((entry) => {
        const contract = specs.get(entry.ref)
        const hints = contract?.entry
        const query: ReadForm | undefined = entry.implements.includes('form.v1')
          ? {
            id: entry.id,
            ref: entry.ref,
            title: entry.title,
            fields: contract?.view?.controls,
            output: contract?.view?.output,
            action: entries().find(
              a =>
                a.kind === 'command' &&
                  a.ref === contract?.target &&
                  (a.implements.includes('typert-action.v1') ||
                    a.implements.includes('composed-read.v1')) &&
                  !a.sessionId,
            ),
          }
          : undefined
        const matches = installed().filter(
          r => (!r.resource || r.resource === entry.id) && entry.implements.includes(r.trait),
        )
        const primary = matches.find(r => r.id === hints?.preferred)
        const panels = all
          .flatMap((item) => {
            const view = specs.get(item.ref)?.view
            const spec = view?.instrument
            if (
              !item.implements.includes('view.v1') ||
              view?.renderer !== 'instrument.v1' ||
              !spec ||
              spec.read?.id !== entry.id ||
              spec.read.version !== entry.version ||
              !view.requires?.every(t => entry.implements.includes(t))
            )
              return []
            const command = all.find(
              a =>
                a.kind === 'command' &&
                a.id === spec.command?.id &&
                a.version === spec.command.version &&
                specs.get(a.ref)?.target === entry.id,
            )
            return [{ id: item.id, ref: item.ref, title: item.title, order: view.order, spec, command }]
          })
          .sort((a, b) => a.order - b.order)
        const forms = all.flatMap((action) => {
          const contract = specs.get(action.ref)
          return action.kind === 'command' && contract?.target === entry.id && contract.basicFields
            ? [{ action, fields: contract.basicFields }]
            : []
        })
        const commands = new Set(panels.map(p => p.command).filter(Boolean))
        return {
          id: entry.id,
          ref: entry.ref,
          title: hints?.title ?? entry.title,
          intent: hints?.intent ?? entry.id,
          icon: primary?.icon ?? 'tools',
          available: true,
          badge: hints?.badge,
          primary,
          query,
          layout: specs
            .get(entry.ref)
            ?.workspace?.panels.map((part, i) => ({ ...part, key: 'p' + String(i) })),
          matches,
          panels,
          forms,
          command: commands.size === 1 ? [...commands][0] : undefined,
        }
      })
    // Saved groups stay navigable when their template disappears. Only live child refs can read data.
    for (const item of saved())
      if (!live.some(v => v.id === item.id)) {
        live.push({
          ...item,
          ref: '',
          intent: item.id,
          icon: 'panel',
          available: true,
          badge: '本地',
          primary: undefined,
          query: undefined,
          layout: undefined,
          matches: [],
          panels: [],
          forms: [],
          command: undefined,
        })
      }
    return live
  })
  const collections = computed(() =>
    entries().flatMap((e): Collection[] => {
      if (e.sessionId || e.version !== 1 || !e.implements.includes('typert-resource.v1')) return []
      const contract = contracts().get(e.ref)
      if (!contract?.resource) return []
      const { key, label, collection } = contract.resource
      const rows = collection ? contract.output?.properties?.[collection] : contract.output
      const fields = rows?.items?.properties as Collection['fields'] | undefined
      return fields ? [{ id: e.id, ref: e.ref, title: e.title, key, label, collection, fields }] : []
    }),
  )
  return { register, choices, refresh, collections }
}
