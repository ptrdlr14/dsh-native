// Paths come exclusively from the local operator, never a client request.
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export async function mountExtension(ctx, kit) {
  return ctx.plugin({
    name: 'native-extension-' + kit.plugin.name,
    inject: ['semantic'],
    async apply(owner) {
      await owner.plugin(kit.plugin)
      owner.semantic.admit(kit.extensions, kit.clients)
    },
  })
}
export async function loadExtension(ctx, path) {
  const module = await import(pathToFileURL(resolve(path)).href)
  if (typeof module.createExtension !== 'function') throw Error('Missing createExtension in ' + path)
  return mountExtension(ctx, await module.createExtension())
}
