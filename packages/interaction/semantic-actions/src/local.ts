/** Project explicit live DSH definitions without exposing their implementation. */
import type { SemanticResult } from './runtime.ts'

/** Host callbacks must delegate to the owning DSH runtime and preserve the caller scope. */
type Dispatch = (input: Record<string, unknown>, signal: AbortSignal) => Promise<SemanticResult>
interface Command {
  readonly name: string
  readonly description: string
}
interface Tool extends Command {
  readonly parameters: object
  readonly output: { readonly schema: object }
}

/** Declare the fields a service owner explicitly makes readable.
 * @param name - injected service name.
 * @param fields - public JSON field descriptions.
 * @param traits - additional consumer capabilities.
 * @returns detached presentation data, without a service object.
 */
export function serviceContract(name: string, fields: Record<string, unknown>, traits: readonly string[] = []): {
  implements: string[]
  service: string
  fields: Record<string, unknown>
} {
  return { implements: ['service.v1', ...traits], service: name, fields: structuredClone(fields) }
}

/** Derive an action from one exact command definition.
 * @param command - the published definition, resolved again at dispatch.
 * @param acceptsText - expose one bounded text field after the fixed slash name.
 * @returns the contract and a strict dispatch adapter.
 */
export function commandContract(command: Command, acceptsText = false): {
  contract: { implements: string[]; name: string; input: object; description: string; effect: string }
  line(value: Record<string, unknown>): string | undefined
} {
  const name = '/' + command.name
  const input = {
    type: 'object', additionalProperties: false,
    properties: acceptsText ? { text: { type: 'string', maxLength: 4096 } } : {},
  }
  return {
    contract: { implements: ['command'], name, input, description: command.description, effect: 'command-log' },
    line(value: Record<string, unknown>): string | undefined {
      if (Object.keys(value).length === 0) return name
      if (!acceptsText || Object.keys(value).length !== 1 || !Object.hasOwn(value, 'text') ||
        typeof value.text !== 'string' || value.text.length > 4096 || /[\r\n]/.test(value.text)) return
      return name + ' ' + value.text
    },
  }
}

/** Describe a tool and delegate calls to its registry pipeline. Never call a tool body directly.
 * @param tool - a live tool definition selected by trusted Host policy.
 * @param dispatch - scoped registry call including guards, cancellation and result validation.
 * @returns detached parameter and result schemas and a checked dispatcher.
 */
export function toolContract(tool: Tool, dispatch: Dispatch): {
  contract: { implements: string[]; effect: string; name: string; description: string; input: object; output: object }
  invoke(value: unknown, signal: AbortSignal): Promise<SemanticResult>
} {
  return {
    contract: {
      implements: ['action', 'tool.v1'], effect: 'tool-call', name: tool.name, description: tool.description,
      input: structuredClone(tool.parameters), output: structuredClone(tool.output.schema),
    },
    async invoke(value: unknown, signal: AbortSignal): Promise<SemanticResult> {
      if (signal.aborted) return { ok: false, error: 'retired' }
      if (!value || typeof value !== 'object' || Array.isArray(value)) return { ok: false, error: 'invalid' }
      return dispatch(value as Record<string, unknown>, signal)
    },
  }
}
