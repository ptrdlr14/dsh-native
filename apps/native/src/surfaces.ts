export interface Observation {
  type: 'observed'
  platform: 'web' | 'macos' | 'tui'
  revision: number
  width: number
  height: number
  background?: boolean
  focus: string | null
  visible: string[]
  selection: string[]
  composerLength: number
}
export interface SurfaceInfo {
  id: string
  sent: number
  hostRevision: number
  sample?: Observation
  reportedAt?: number
  status: 'background' | 'waiting' | 'behind' | 'settled' | 'expired'
}

// Accept only renderer-owned identifiers from the latest tree. There is no text field in this contract.
export function report(value: unknown, revision: number, known: Set<string>): Observation | undefined {
  if (!value || typeof value !== 'object') return
  const v = value as Omit<Observation, 'type'> & { type: unknown }
  if (
    Object.keys(v).some(
      k =>
        ![
          'type',
          'platform',
          'revision',
          'width',
          'height',
          'focus',
          'visible',
          'selection',
          'composerLength',
          'background',
        ].includes(k),
    )
  )
    return
  const count = (x: number) => Number.isSafeInteger(x) && x >= 0 && x <= 1000000
  const node = (x: string) => typeof x === 'string' && known.has(x)
  const ids = (xs: string[]) => Array.isArray(xs) && xs.length <= 512 && xs.every(node)
  if (
    (v.background !== undefined && typeof v.background !== 'boolean') ||
    v.type !== 'observed' ||
    v.revision !== revision ||
    !['web', 'macos', 'tui'].includes(v.platform) ||
    !count(v.width) ||
    !count(v.height) ||
    !count(v.composerLength) ||
    (v.focus != null && !node(v.focus)) ||
    !ids(v.visible) ||
    !ids(v.selection)
  )
    return
  return {
    type: 'observed',
    background: v.background === true,
    platform: v.platform,
    revision,
    width: v.width,
    height: v.height,
    focus: v.focus ?? null,
    visible: [...new Set(v.visible)],
    selection: [...new Set(v.selection)],
    composerLength: v.composerLength,
  }
}
