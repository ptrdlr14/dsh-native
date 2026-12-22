import { signal, View, Scroll } from 'nsh'
import {
  checkForPackage,
  downloadPackage,
  restartToPackage,
  runningPackage,
  shellInfo,
  type PackageUpdate,
} from 'nsh/updater'
import { Action, Label } from './ui'
import type { Store } from './store'

type Phase = 'idle' | 'checking' | 'available' | 'downloading' | 'ready'
type State = { phase: Phase; update?: PackageUpdate; message?: string }

// The updater retains the result of its last check. Keep the UI in sync across dialog changes.
export function createUpdates() {
  const state = signal<State>({ phase: 'idle' })
  async function check() {
    if (state().phase !== 'idle' && state().phase !== 'available') return
    state.set({ phase: 'checking', message: '正在检查更新…' })
    try {
      const update = await checkForPackage({ locale: 'zh' })
      state.set(
        update
          ? { phase: 'available', update }
          : { phase: 'idle', message: '没有适用于当前客户端的新界面包。' },
      )
    } catch {
      state.set({ phase: 'idle', message: '无法验证更新信息。请检查网络或稍后重试。' })
    }
  }
  async function download() {
    const { phase, update } = state()
    if (phase !== 'available' || !update) return
    state.set({ phase: 'downloading', update, message: '正在下载…' })
    try {
      await downloadPackage(({ received, total }) => {
        if (state().phase !== 'downloading') return
        const progress = total
          ? String(Math.floor((100 * received) / total)) + '%'
          : String(Math.round(received / 1024)) + ' KB'
        state.set({ phase: 'downloading', update, message: '正在下载 · ' + progress })
      })
      state.set({ phase: 'ready', update, message: '签名验证通过。下次启动客户端时生效。' })
    } catch {
      state.set({ phase: 'idle', message: '下载或签名验证失败，保留当前版本。请重新检查。' })
    }
  }
  async function restart(blocked: () => boolean) {
    if (state().phase !== 'ready' || blocked()) return
    try {
      await restartToPackage()
    } catch {
      state.set({ ...state(), message: '暂时无法重新启动。请保存草稿后手动重启客户端。' })
    }
  }
  return { state, check, download, restart }
}

export function Updates(p: { s: Store }) {
  const shell = shellInfo()
  const current = runningPackage()
  const { state, check, download, restart } = p.s.updates
  const blocked = () => p.s.hasDrafts() || p.s.sending() || p.s.changing() || !!p.s.detail().turn
  const version = (v: { version?: string | null; build?: number | null }) =>
    (v.version ?? '开发版') + (v.build == null ? '' : ' · Build ' + String(v.build))
  return (
    <Scroll class="flex-1" contentClass="gap-4 pb-4">
      <Label text="软件更新" size={20} weight={600} />
      <View class="rounded-2xl bg-secondary p-4 gap-2">
        <Label text={'Cordis Desktop ' + version(shell)} weight={600} />
        <Label text={'NSH ' + shell.nshVersion} tone="muted-foreground" />
        <Label text={current ? '当前界面包 ' + version(current) : '当前使用随应用安装的界面'} wrap />
      </View>
      <If
        when={shell.packages}
        else={
          <Label
            text="当前运行环境不支持 OTA。请使用带更新配置的 DMG 安装版。"
            wrap
            tone="muted-foreground"
          />
        }
      >
        <Label
          text="手动从 GitHub Releases 检查签名界面包。更新只重启客户端，本机宿主继续运行。原生运行时升级请下载新版 DMG。"
          tone="muted-foreground"
          wrap
        />
        <If when={state().update}>
          {update => (
            <View class="gap-2">
              <Label text={'可用界面包 ' + version(update())} weight={600} />
              <If when={update().notes}>{notes => <Label text={notes().slice(0, 320)} wrap />}</If>
            </View>
          )}
        </If>
        <If when={state().message}>{message => <Label text={message()} wrap />}</If>
        <If when={state().phase === 'idle' || state().phase === 'available'}>
          <Action
            kind="option"
            id="update-check"
            text="检查更新"
            label="检查更新"
            onPress={() => {
              void check()
            }}
          />
        </If>
        <If when={state().phase === 'available'}>
          <Action
            kind="primary"
            id="update-download"
            text="下载界面更新"
            label="下载界面更新"
            onPress={() => {
              void download()
            }}
          />
        </If>
        <If when={state().phase === 'ready'}>
          <If when={blocked()}>
            <Label text="请先处理未发送的草稿，并等待当前操作结束。" wrap tone="danger" />
          </If>
          <Action
            kind="primary"
            id="update-restart"
            text="重启客户端并应用"
            label="重启客户端并应用"
            disabled={blocked()}
            onPress={() => {
              void restart(blocked)
            }}
          />
        </If>
      </If>
    </Scroll>
  )
}
