import { View, windowSize, cleanup } from 'nsh'
import { Menu } from 'nsh/desktop'
import { transition, motion } from './ui'
import { Sidebar } from './Sidebar'
import { CapabilityPage, installRenderers } from './renderers'
import type { ExtensionAPI } from './extension-api'
import { Chat } from './Chat'
import { Inspector } from './Inspector'
import { Panels, Directory } from './Panels'
import { workspace } from './store'
import { shortcuts } from './shortcuts'
export function Shell(p: {
  port?: number
  preview?: boolean
  welcome?: boolean
  initial?: string
  preferences?: boolean
  lab?: boolean
  activate?: (api: ExtensionAPI) => void
}) {
  const s = workspace(!p.preview && (!p.port || !!p.preferences), p.port ? 'lab' : 'desktop')
  const hidden = () => s.right() && (s.full() || windowSize().width < 850)
  const side = () => s.sidebar() && !hidden()
  const rightWidth = () =>
    hidden()
      ? windowSize().width
      : Math.min(
        windowSize().width - (s.sidebar() ? 280 : 0) - 360,
        Math.round(windowSize().width * 0.45),
      )
  if (p.preview) {
    s.online.set(true)
    s.status.set('已连接')
  } else {
    Menu.setApplicationMenu([
      {
        label: 'Cordis Desktop',
        submenu: [
          { role: 'about' },
          {
            label: '设置…',
            shortcut: 'mod+,',
            onSelect: () => {
              s.settings()
            },
          },
          { type: 'separator' },
          { role: 'hide' },
          { role: 'quit' },
        ],
      },
      {
        label: '文件',
        submenu: [
          {
            label: '新会话',
            shortcut: 'mod+n',
            onSelect: () => {
              s.select('')
            },
          },
          { role: 'close' },
        ],
      },
      {
        label: '编辑',
        submenu: [
          { role: 'undo' },
          { role: 'redo' },
          { type: 'separator' },
          { role: 'cut' },
          { role: 'copy' },
          { role: 'paste' },
          { role: 'selectAll' },
          {
            label: '搜索会话',
            shortcut: 'mod+k',
            onSelect: () => {
              s.sidebar.set(true)
              s.searching.set(true)
            },
          },
        ],
      },
      {
        label: '显示',
        submenu: [
          {
            label: '切换侧栏',
            shortcut: 'mod+b',
            onSelect: () => {
              s.sidebar.set(!s.sidebar())
            },
          },
          {
            label: '会话工具',
            shortcut: 'mod+shift+b',
            onSelect: () => {
              s.full.set(false)
              s.right.set(!s.right())
            },
          },
          { role: 'toggleFullScreen' },
        ],
      },
      { label: '窗口', submenu: [{ role: 'minimize' }, { role: 'zoom' }] },
    ])
  }
  installRenderers(s, p.activate)
  // Existing development launchers keep their generated entry until the window closes.
  const initial = p.initial ?? (p.lab ? shortcuts[0]?.resource : undefined)
  if (!p.preview) void s.start(p.port, initial, p.welcome)
  cleanup(s.close)
  return (
    <View class="flex-row flex-1 bg-background" testID="shell">
      <View class="overflow-hidden" style={{ width: side() ? 280 : 0, ...transition(motion.pane) }}>
        <If when={side()}>
          <Sidebar s={s} />
        </If>
      </View>
      <If when={!hidden()}>
        <If
          when={s.page() === 'chat'}
          else={
            <If when={s.page() === 'capability'} else={<Directory s={s} />}>
              <CapabilityPage s={s} />
            </If>
          }
        >
          <Chat s={s} />
        </If>
      </If>
      <View
        class="overflow-hidden"
        style={{ width: s.right() ? rightWidth() : 0, ...transition(motion.pane) }}
      >
        <If when={s.right()}>
          <Inspector s={s} />
        </If>
      </View>
      <Panels s={s} />
    </View>
  )
}
