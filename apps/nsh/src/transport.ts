import { homedir } from 'os'
import { lstat, readFile } from 'fs/promises'
import { connect, type WebSocketConnection } from 'websocket'

type Payload = Record<string, unknown>
export type Entry = {
  implements: string[]
  title: string
  id: string
  sessionId?: string
  version: number
  ref: string
  kind: string
}
type Frame = {
  type: string
  requestId?: number
  protocol?: number
  role?: string
  ok?: boolean
  data?: unknown
  error?: string
  subscription?: string
  seq?: number
  value?: unknown
}
type Slot = { id: string; seq: number; receive: (data: unknown) => void; end: () => void }
export const credential = async (port: number) => {
  const root = homedir() + '/.cache/cordis-ui-native/nsh/'
  const read = async (path: string) => {
    const info = await lstat(path)
    if (!info.isFile() || info.size !== 36 || (info.mode & 63) !== 0) throw Error('credential')
    const value = await readFile(path, 'utf8')
    if (!/^[0-9a-f-]{36}$/.test(value)) throw Error('credential')
    return value
  }
  try {
    return { token: await read(root + String(port)), role: 'nsh' }
  } catch {
    if (port !== 5198) throw Error('credential')
    return { token: await read(root + 'legacy-5198'), role: 'desktop' }
  }
}
export class Channel {
  private socket?: WebSocketConnection
  private closed = false
  private serial = 0
  private writes = Promise.resolve()
  private calls = new Map<number, { accept: (v: unknown) => void; fail: (e: Error) => void }>()
  private subscriptions = new Map<string, Slot>()
  constructor(
    readonly port: number,
    private lost: () => void,
  ) {}
  private async read(): Promise<Frame> {
    const data = await this.socket?.read()
    if (typeof data !== 'string' || data.length > 1048576) throw Error('disconnected')
    return JSON.parse(data) as Frame
  }
  async open() {
    const { token, role } = await credential(this.port)
    const active = () => !this.closed
    if (!active()) throw Error('closed')
    const ws = await connect('ws://localhost:' + String(this.port) + '/semantic/v1')
    if (this.closed) {
      ws.dispose()
      throw Error('closed')
    }
    this.socket = ws
    await ws.write(
      JSON.stringify({
        op: 'hello',
        token,
        ...(role === 'nsh' ? { versions: [1], features: ['snapshot.v1', 'catalog.v1', 'plan.v1'] } : {}),
      }),
    )
    const response = await this.read()
    if (response.type !== 'ready' || response.protocol !== 1 || response.role !== role)
      throw Error('refused')
    void this.listen()
    return role
  }
  private async listen() {
    try {
      while (!this.closed) {
        const f = await this.read()
        if (f.type === 'result' && f.requestId) {
          const call = this.calls.get(f.requestId)
          this.calls.delete(f.requestId)
          if (f.ok) call?.accept(f.data)
          else call?.fail(Error(f.error ?? 'failed'))
        } else if (f.subscription) {
          const slot = this.subscriptions.get(f.subscription)
          if (!slot) continue
          if (f.type === 'end') {
            this.subscriptions.delete(slot.id)
            slot.end()
          } else if (f.type !== 'update' || f.seq !== slot.seq + 1) throw Error('gap')
          else {
            slot.seq++
            slot.receive(f.value)
          }
        }
      }
    } catch {
      this.close()
    }
  }
  call<T>(op: string, params: Payload = {}): Promise<T> {
    const socket = this.socket
    if (!socket || this.closed) return Promise.reject(Error('offline'))
    if (this.calls.size >= 32) return Promise.reject(Error('limit'))
    const requestId = ++this.serial
    const data = JSON.stringify({ ...params, op, requestId })
    if (new TextEncoder().encode(data).length > 65536) return Promise.reject(Error('limit'))
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(
        () => {
          if (this.calls.has(requestId)) this.close()
        },
        op === 'invoke' ? 180000 : 15000,
      )
      this.calls.set(requestId, {
        accept: (v) => {
          clearTimeout(timer)
          resolve(v as T)
        },
        fail: (e) => {
          clearTimeout(timer)
          reject(e)
        },
      })
      this.writes = this.writes
        .then(() => socket.write(data))
        .catch(() => {
          this.close()
        })
    })
  }
  async observe(ref: string, receive: Slot['receive'], end: Slot['end']) {
    const init = await this.call<{ subscription: string; seq: number; value: unknown }>('observe', {
      ref,
    })
    if (this.closed || !init.subscription || init.seq !== 0) throw Error('stale')
    const id = init.subscription
    this.subscriptions.set(id, { id, seq: 0, receive, end })
    receive(init.value)
    return () => {
      if (this.subscriptions.delete(id))
        void this.call('unobserve', { subscription: id }).catch(() => {})
    }
  }
  close() {
    if (this.closed) return
    this.closed = true
    this.socket?.dispose()
    for (const call of this.calls.values()) call.fail(Error('offline'))
    this.calls.clear()
    this.subscriptions.clear()
    this.lost()
  }
}
