import type { JSX } from 'nsh'
import type * as UI from './ui'
import type { Glyph } from './ui/icons'

/** API 1.0. Renderers receive one authorized resource and its bound command. */
export interface Presentation {
  payload(): unknown
  writable(): boolean
  changing(): boolean
  online(): boolean
  notice(): string
  sidebar(): boolean
  currentCopy(): { hidden?: string[] }
  updateCopy(changes: { hidden: string[] }): void
  invoke(input: Record<string, unknown>): Promise<boolean>
  close(): void
}

export interface Renderer {
  id: string
  title: string
  trait: string
  icon?: Glyph
  resource?: string
  render(session: Presentation): JSX.Element
}

export interface ExtensionAPI {
  ui: Pick<typeof UI, 'Label' | 'Icon' | 'Space' | 'Action' | 'Choice' | 'JointSlider' | 'Commands'>
  registerRenderer(renderer: Renderer): () => void
}
