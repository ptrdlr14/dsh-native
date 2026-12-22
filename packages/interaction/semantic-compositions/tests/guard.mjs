// Preload only in the isolated example processes. Detect accidental shell
// imports and count roots even if an extra diagnostics root is later disposed.
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { Context } from '@deepseek-ai/cordis'

registerHooks({
  resolve(specifier, context, next) {
    const result = next(specifier, context)
    assert.doesNotMatch(result.url, /\/(?:apps\/(?:native|web)|cordis-ui-native)\//)
    return result
  },
})
let roots = 0
Object.defineProperty(Context.prototype, Context.root, {
  configurable: true,
  set(value) {
    Object.defineProperty(this, Context.root, { value, writable: true, enumerable: true, configurable: true })
    roots++
  },
})
process.on('exit', code => {
  if (!code) assert.equal(roots, 1)
})
