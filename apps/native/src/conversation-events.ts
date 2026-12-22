import { Context } from '@deepseek-ai/cordis'

// Each mounted application has its own uiKernel realm. Cordis's service
// isolation does not filter bare emits. Route lookups and writes identically.
export function conversationScope(ctx: Context) {
  return {
    [Context.filter](listener: Context) {
      return ctx[Context.isolate].uiKernel === listener[Context.isolate].uiKernel
    },
  }
}
