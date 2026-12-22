import type { ActionReturn } from './ir'
export interface NativeTodo {
  content: string
  status: 'pending' | 'in_progress' | 'completed'
}
export interface ChatSnapshot {
  id: string
  title: string
  inputs: { label: string; value: string }[]
  results: { label: string; value: string }[]
}
export interface ChatForm {
  id: string
  review?: string[]
  dismiss(): void
  fields: { name: string; title: string; type: string; choices?: (string | number | boolean)[] }[]
  save(): Promise<string>
  run(input: Record<string, unknown>): Promise<ChatSnapshot>
}
export interface WorkspacePort {
  readonly card?: ChatForm
  readonly configurable?: boolean
  readonly hasModel?: boolean
  readonly canSend?: boolean
  readonly canStop?: boolean
  readonly preferences: {
    markdown: boolean
    large: boolean
    modifier: boolean
    theme?: number
    preferTodo?: boolean
    modelSetup?: boolean
    fontSize?: number
    hideTrace?: boolean
    summaryTrace?: boolean
    keepTrace?: boolean
  }
  readonly key: string
  readonly history: { key: string; title: string }[]
  readonly hasOlder?: boolean
  older?(): ActionReturn
  readonly trace: string[]
  start(): ActionReturn
  select(key: string): ActionReturn
  stop(): ActionReturn
}
export interface ConversationPort {
  readonly workspace?: WorkspacePort
  readonly summary: { messages: number; pending: boolean; hasError: boolean; model: string }
  readonly view: {
    messages: { role: 'user' | 'assistant' | 'system'; content: string; card?: ChatSnapshot }[]
    pending: string
    error: string
    model: string
  }
  readonly items?: NativeTodo[] | null
  reset(): ActionReturn
  send(text?: string): ActionReturn
}
declare module '@deepseek-ai/cordis' {
  interface Context {
    nativeSurface: Omit<ConversationPort, 'reset'> & {
      readonly workspace: WorkspacePort
      leaveChat(): void
      subscribe(callback: () => void): () => void
      inspect(): {
        reads: string[]
        actions: string[]
        invocations: Record<string, number>
        accepted: Record<string, number>
        closed: boolean
      }
    }
    conversation: ConversationPort
    todos: { readonly items: NativeTodo[] | null }
  }
  interface Events {
    'conversation/reset'(): void
    'conversation/turn-start'(): void
    'conversation/changed'(): void
    'todo/write'(snapshot: { todos: NativeTodo[] }): void
  }
}
