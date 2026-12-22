import { report, type Observation, type SurfaceInfo } from '../surfaces.ts'
import { randomUUID } from 'node:crypto'
import { WebSocket, WebSocketServer } from 'ws'
import type { Context } from '@deepseek-ai/cordis'
import type { Server } from 'node:http'
import type { UiKernel } from '../plugin'
import { encode, type Action, type Packet, type Receipt } from '../protocol.ts'
import { rejected } from '../actions.ts'

interface Client {
  socket: WebSocket
  id: string
  hostRevision: number
  sample?: Observation
  reportedAt?: number
  revision: number
  detach?: () => Promise<void>
}

// Transport lifetime is independent of a kernel generation. Revisions belong
// to the connection so a stale action can never match a replacement snapshot.
export class SurfaceTransport {
  constructor(private readonly onEmpty?: () => void) {}
  private clients = new Set<Client>()
  private kernel?: UiKernel

  snapshot(): SurfaceInfo[] {
    return Array.from(this.clients, c => ({
      id: c.id,
      sent: c.revision,
      hostRevision: c.hostRevision,
      reportedAt: c.reportedAt,
      sample: c.sample && structuredClone(c.sample),
      status: !c.sample
        ? 'waiting'
        : Date.now() - (c.reportedAt ?? 0) > 20000
          ? 'expired'
          : c.sample.background
            ? 'background'
            : c.sample.revision === c.revision
              ? 'settled'
              : 'behind',
    }))
  }
  bind(kernel: UiKernel) {
    kernel.observeSurfaces(() => this.snapshot())
    this.kernel = kernel
    for (const client of this.clients) this.attach(client, kernel)
    return () => {
      this.kernel = undefined
      for (const client of this.clients) {
        void client.detach?.()
        client.detach = undefined
      }
    }
  }
  private attach(client: Client, kernel: UiKernel) {
    client.detach = kernel.addSink({
      submit: (batch) => {
        if (kernel !== this.kernel) return
        const packet: Packet = {
          type: batch.reset ? 'snapshot' : 'delta',
          revision: ++client.revision,
          items: batch.items.map(encode),
        }
        client.hostRevision = kernel.revision
        this.send(client, packet)
      },
    })
  }
  private send({ socket }: Client, message: Packet | Receipt) {
    if (socket.readyState !== WebSocket.OPEN || socket.bufferedAmount > 2 ** 20) {
      socket.terminate()
      return
    }
    socket.send(JSON.stringify(message))
  }
  connect(socket: WebSocket) {
    const client: Client = { socket, id: randomUUID(), revision: 0, hostRevision: 0 }
    this.clients.add(client)
    socket.once('close', () => {
      this.clients.delete(client)
      if (!this.clients.size) this.onEmpty?.()
      void client.detach?.()
    })
    socket.on('error', () => {
      socket.terminate()
    })
    socket.on('message', (data, binary) => {
      let message: unknown
      try {
        if (!Buffer.isBuffer(data)) {
          socket.close(1007)
          return
        }
        message = JSON.parse(data.toString('utf8'))
      } catch {
        socket.close(1007)
        return
      }
      if (!message || typeof message !== 'object' || !('type' in message)) {
        socket.close(1008)
        return
      }
      if (message.type === 'observed' && !binary) {
        if (!this.kernel) return
        const sample = report(
          message,
          client.revision,
          new Set(this.kernel.listComponents().map(n => n.id)),
        )
        if (sample) {
          client.sample = sample
          client.reportedAt = Date.now()
        }
        return
      }
      const action = message as Record<string, unknown>
      if (
        binary ||
        action.type !== 'event' ||
        typeof action.id !== 'string' ||
        !Number.isSafeInteger(action.requestId) ||
        !Number.isSafeInteger(action.revision) ||
        (action.event !== 'click' && action.event !== 'input') ||
        (action.value !== undefined && typeof action.value !== 'string')
      ) {
        socket.close(1008)
        return
      }
      void this.receive(client, action as unknown as Action).catch(() => {
        socket.terminate()
      })
    })
    if (this.kernel) this.attach(client, this.kernel)
  }
  private async receive(client: Client, action: Action) {
    const kernel = this.kernel
    let outcome
    if (!kernel || action.revision !== client.revision) outcome = rejected('stale')
    else {
      try {
        outcome = await kernel.actions.dispatch(action.id, action.event, action.value)
      } catch {
        outcome = rejected('failed')
      }
      if (this.kernel !== kernel) outcome = rejected('retired')
    }
    if (this.clients.has(client))
      this.send(client, { type: 'result', requestId: action.requestId, ...outcome })
  }
}

export async function createTransport(ctx: Context) {
  const transport = new SurfaceTransport(() => ctx.get('nativeSurface')?.leaveChat())
  await ctx.plugin({
    name: 'surface-binding',
    inject: ['uiKernel'],
    apply(c: Context) {
      c.effect(() => transport.bind(c.uiKernel))
    },
  })
  return transport
}

export function serveSurfaces(server: Server, transport: SurfaceTransport, token: string, port: number) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 65536 })
  const upgrade: Parameters<Server['on']>[1] = (
    request: import('node:http').IncomingMessage,
    socket: import('node:stream').Duplex,
    head: Buffer,
  ) => {
    if (request.url !== '/cordis') return
    const { origin, host, authorization } = request.headers
    const local = ['::1', '127.0.0.1', '::ffff:127.0.0.1'].includes(request.socket.remoteAddress ?? '')
    const validHost = ['localhost', '127.0.0.1', '[::1]'].some(
      name => host === name + ':' + String(port),
    )
    if (
      !local ||
      !validHost ||
      (origin ? origin !== 'http://' + String(host) : authorization !== 'Bearer ' + token)
    ) {
      socket.destroy()
      return
    }
    wss.handleUpgrade(request, socket, head, (client) => {
      transport.connect(client)
    })
  }
  server.on('upgrade', upgrade)
  return () => {
    server.off('upgrade', upgrade)
    for (const client of wss.clients) client.terminate()
    wss.close()
  }
}
