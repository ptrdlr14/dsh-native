import { Context, Service } from '@deepseek-ai/cordis'
import { runtime, inventory, observeLifecycle } from '../lifecycle.ts'
import type { UiService } from './ui'

declare module '@deepseek-ai/cordis' {
  interface Context {
    inspector: InspectorService
  }
}

/** The recorder outlives UI reloads. Only the query binding depends on UiService. */
export class InspectorService extends Service {
  private readonly host: Context
  private ui?: UiService
  private history: { name: string; uid: number | null; from: string; to: string; time: number }[] = []
  constructor(ctx: Context) {
    super(ctx, 'inspector')
    this.host = ctx
    observeLifecycle(ctx, (name, uid, from, to) => {
      this.history.unshift({ name, uid, from, to, time: Date.now() })
      this.history.length = Math.min(80, this.history.length)
    })
    ctx.plugin({
      name: 'inspector-query',
      inject: ['ui'],
      apply: (c: Context) => {
        const ui = c.ui
        this.ui = ui
        return () => {
          if (this.ui === ui) this.ui = undefined
        }
      },
    })
  }
  read() {
    if (this.ctx[Context.isolate].uiKernel !== this.host[Context.isolate].uiKernel)
      throw Error('Inspector realm mismatch')
    const ui = this.ui
    return {
      runtime,
      plugins: inventory(this.host),
      history: this.history.map(event => ({ ...event })),
      ui: ui?.snapshot() ?? null,
      semantic: this.host.get('nativeSurface')?.inspect(),
      surfaces: ui?.surfaces() ?? [],
    }
  }
}
