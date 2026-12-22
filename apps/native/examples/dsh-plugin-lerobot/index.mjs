import * as runtime from '@deepseek-ai/dsh-semantic-actions/runtime'
import { createSimulation } from './factory.mjs'

export { stateId, controlId } from './factory.mjs'

export function createExtension() {
  return createRobotPlugin()
}

export function createRobotPlugin(instance = '') {
  return createSimulation(runtime, instance)
}
