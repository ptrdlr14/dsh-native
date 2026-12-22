import { FiberState } from '@deepseek-ai/cordis'

// A single host-owned demonstration, never a path or package supplied by a peer.
export function exampleControl(ctx, load) {
  let current,
    disposed = false
  let tail = Promise.resolve()
  ctx.effect(() => () => {
    disposed = true
  })
  async function change(operation) {
    if (disposed) return { ok: false, error: 'retired' }
    if (operation === 'unload' && current) {
      await current.dispose()
      current = undefined
    } else if (operation === 'load' && !current) {
      const definition = await load()
      if (disposed) return { ok: false, error: 'retired' }
      const fiber = ctx.plugin(definition)
      try {
        await fiber
        if (fiber.state !== FiberState.ACTIVE) throw Error('Example was not activated')
        current = fiber
      } catch (error) {
        await fiber.dispose()
        throw error
      }
    } else if (!['load', 'unload', 'status'].includes(operation)) return { ok: false, error: 'invalid' }
    return { ok: true, data: { loaded: current?.state === FiberState.ACTIVE } }
  }
  return (operation) => {
    const result = tail
      .then(() => change(operation))
      .catch((error) => {
        ctx.logger.warn('Example lifecycle failed', error)
        return { ok: false, error: 'example-failed' }
      })
    tail = result
    return result
  }
}
