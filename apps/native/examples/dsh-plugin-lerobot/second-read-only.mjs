import { createReadOnly } from './read-only.mjs'

export function createExtension() {
  return createReadOnly('second')
}
