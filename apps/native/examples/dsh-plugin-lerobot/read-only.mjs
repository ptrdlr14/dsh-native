import { createRobotPlugin } from './index.mjs'

// Same business plugin, different admission policy. No control token is admitted to either UI.
export function createExtension() {
  return createReadOnly()
}

export function createReadOnly(instance) {
  const kit = createRobotPlugin(instance)
  const readers = kit.extensions.filter(item => item.read)
  return {
    ...kit,
    clients: { studio: readers, nsh: readers, preview: readers, planner: kit.clients.planner },
  }
}
