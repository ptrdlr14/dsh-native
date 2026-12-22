import { Context, Service } from '@deepseek-ai/cordis'
import semver from 'semver'
import { coverage, type AdapterManifest } from '../../src/compatibility.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    nativeAdapters: NativeAdapters
  }
  interface Events {
    'native/adapters'(): void
  }
}

export interface NativeAdapter extends AdapterManifest {
  name: string
  requires?: string[]
  /** Must read the actual provider, never the market's advertised version. */
  installedVersion(ctx: Context): string | undefined
  apply(ctx: Context): void
}
interface RecordEntry {
  definition: NativeAdapter
  version?: string
  attached: boolean
}

export class NativeAdapters extends Service {
  private records = new Map<string, RecordEntry>()
  constructor(ctx: Context) {
    super(ctx, 'nativeAdapters')
  }
  describe(packageName: string, version?: string) {
    const entry = this.records.get(packageName)
    const def = entry?.definition
    return {
      packageName,
      adapter: def?.name,
      range: def?.range,
      service: def?.service,
      installedVersion: entry?.version,
      active: entry?.attached ?? false,
      coverage: coverage(def, version ?? entry?.version),
    }
  }
  list() {
    return [...this.records.keys()].map(key => this.describe(key))
  }
  register(adapter: NativeAdapter) {
    const ctx = this.ctx
    const def = { ...adapter, controls: [...adapter.controls], platforms: adapter.platforms?.slice() }
    const key = def.packageName
    if (!key || !def.service || !semver.validRange(def.range) || this.records.has(key))
      throw Error('Invalid or duplicate adapter: ' + key)
    const record: RecordEntry = { definition: def, attached: false }
    const notify = () => {
      try {
        ctx.emit('native/adapters')
      } catch (e) {
        console.error('Adapter observer failed', e)
      }
    }
    ctx.effect(() => {
      this.records.set(key, record)
      return () => {
        this.records.delete(key)
        notify()
      }
    })
    notify()
    // Lifecycle and teardown are owned by Cordis, including the waiting state.
    return ctx.plugin({
      name: def.name,
      inject: [...new Set(['ui', def.service, ...(def.requires ?? [])])],
      apply(c: Context) {
        record.version = def.installedVersion(c)
        c.effect(() => () => {
          record.attached = false
          record.version = undefined
          notify()
        })
        // All three clients share a tree. Never silently mount a partly supported adapter.
        if (coverage(def, record.version).some(entry => entry.status !== 'ready')) {
          notify()
          return
        }
        def.apply(c)
        record.attached = true
        notify()
      },
    })
  }
}

export function adapterPlugin(def: NativeAdapter) {
  return {
    name: 'adapter-' + def.name,
    inject: ['nativeAdapters'],
    async apply(c: Context) {
      // Do not await pending activation: a backend can be installed later.
      await c.nativeAdapters.register(def)
    },
  }
}
