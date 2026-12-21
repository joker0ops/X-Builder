import { randomUUID } from 'node:crypto'
import { createServer, type Socket } from 'node:net'
import { createEndpoint } from './endpoint'
import { serve, throttle } from './protocol'

export type BridgeOptions = {
  directory: string
  pair: (client: { id: string, name: string, version: string, code: string }) => Promise<boolean>
  call: (clientId: string, name: string, input: Record<string, unknown>) => Promise<unknown>
  disconnect: (clientId: string) => void
}

export async function startBridge(options: BridgeOptions) {
  const endpoint = await createEndpoint(options.directory)
  const clients = new Map<string, Socket>()
  const allowPrompt = throttle(8, 5000)
  const allowConnection = throttle(32, 500)
  let running = false, closed = false

  function disconnect(id: string) {
    const socket = clients.get(id)
    if (!socket) return
    clients.delete(id)
    socket.destroy()
    options.disconnect(id)
  }
  const server = createServer(socket => {
    socket.on('error', () => socket.destroy())
    if (!running) {
      // The Windows ACL helper connects before publication. Never promote
      // these setup connections into active client sessions.
      socket.setTimeout(5000, () => socket.destroy())
      socket.resume()
      return
    }
    if (!allowConnection()) { socket.destroy(); return }
    const id = randomUUID()
    clients.set(id, socket)
    socket.once('close', () => disconnect(id))
    socket.once('end', () => disconnect(id))
    serve(socket, id, options, allowPrompt)
  })
  server.maxConnections = 16
  function close() {
    if (closed) return
    closed = true
    running = false
    server.close()
    endpoint.dispose()
    for (const id of clients.keys()) disconnect(id)
  }
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen({ path: endpoint.path, exclusive: true }, () => {
        server.off('error', reject)
        server.on('error', close)
        resolve()
      })
    })
    await endpoint.publish()
    if (closed) throw Error()
    running = true
    return { close, disconnect }
  } catch {
    close()
    throw Error('无法启用本机连接，请检查私有目录与管道权限。')
  }
}
