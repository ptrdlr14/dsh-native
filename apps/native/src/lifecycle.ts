import { Context, type FiberState, type Fiber } from '@deepseek-ai/cordis'
export const runtime = 'B'
const states = ['PENDING', 'LOADING', 'ACTIVE', 'FAILED', 'DISPOSED', 'UNLOADING']
function inRealm(ctx: Context, f: Fiber) {
  return f.ctx[Context.isolate].uiKernel === ctx[Context.isolate].uiKernel
}
export function inventory(ctx: Context) {
  return [...ctx.registry.values()]
    .flatMap(r => [...r.fibers])
    .filter(f => inRealm(ctx, f))
    .map(f => ({
      name: f.name,
      uid: f.uid,
      parent: f.parent.fiber.uid,
      state: states[f.state],
      provides: [...f.provisions].map(p => p.name),
      requires: Object.keys(f.inject).map(key => ({
        key,
        provider: f.committed?.[key]?.ctx.fiber.uid ?? null,
      })),
    }))
}
export function observeLifecycle(
  ctx: Context,
  record: (name: string, uid: number | null, from: string, to: string) => void,
) {
  const ids = new WeakMap<Fiber, number>()
  ctx.on('internal/status', (fiber, old) => {
    if (!inRealm(ctx, fiber)) return
    if (fiber.uid != null) ids.set(fiber, fiber.uid)
    record(fiber.name, fiber.uid ?? ids.get(fiber) ?? null, states[old] ?? 'NEW', states[fiber.state])
  })
}
// Published Cordis erases its const enum. Type-check the pinned value against the declaration.
const ACTIVE: FiberState.ACTIVE = 2
const LOADING: FiberState.LOADING = 1
export const canMount = (ctx: Context) => active(ctx) || ctx.fiber.state === LOADING
export const identity = (ctx: Context) => ({ plugin: ctx.fiber.name, uid: ctx.fiber.uid })
export const ownerOf = (ctx: Context) => ctx.fiber
export const active = (ctx: Context) => ctx.fiber.state === ACTIVE
export const boot = async (_ctx: Context) => {}
export const stopHost = (ctx: Context) => ctx.fiber.dispose()
