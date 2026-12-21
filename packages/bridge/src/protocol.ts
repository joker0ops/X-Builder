import { randomInt } from 'node:crypto'
import type { Socket } from 'node:net'
import { accepts, initialTools, record, tools } from './schema'
import type { BridgeOptions } from './index'

const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
const limits = { requestBytes: 512 * 1024, responseBytes: 512 * 1024, maxPageSize: 200, reportBytes: 256 * 1024 }
const failure = (code: string, message: string, action: string) => ({
  ok: false, error: { code, message, action, retryable: code === 'BUSY' },
})
const denied = failure('DENIED', '操作未获授权。', 'review')
const busy = failure('BUSY', '请等待当前操作完成后再试。', 'retry')
const tooLarge = failure('LIMIT_EXCEEDED', '内容超过 512 KiB，请缩小范围、分页或分批处理。', 'split')
const invalid = failure('INVALID_OPERATION', '工具参数与当前契约不符，请核对 tools/list。', 'review')
function result(value: unknown) {
  return { content: [{ type: 'text', text: JSON.stringify(value) }], isError: record(value) && value.ok === false }
}
function label(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 100 && !!value.trim() && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value)
}

export function throttle(burst: number, interval: number) {
  let remaining = burst, last = Date.now()
  return () => {
    const now = Date.now()
    remaining = Math.min(burst, remaining + (now - last) / interval)
    last = now
    if (remaining < 1) return false
    remaining--
    return true
  }
}

// MCP and the pairing state live on the host side of the pipe. An adapter or
// caller connecting directly to the local endpoint has no additional authority.
export function serve(socket: Socket, id: string, options: BridgeOptions, allowPrompt: () => boolean) {
  let identity: { name: string, version: string } | undefined
  let ready = false, paired = false
  let code = '', expires = 0
  let pending: unknown
  let advertised = initialTools
  const allowMessage = throttle(60, 100)
  const frame = Buffer.allocUnsafe(limits.requestBytes)
  const utf8 = new TextDecoder('utf-8', { fatal: true })
  let length = 0

  function rotate() {
    code = String(randomInt(1000000)).padStart(6, '0')
    expires = Date.now() + 300000
  }
  function send(message: Record<string, unknown>): void {
    if (socket.destroyed) return
    const encoded = JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n'
    if (Buffer.byteLength(encoded) > limits.responseBytes) return send({ id: message.id, result: result(tooLarge) })
    if (socket.writableLength > limits.responseBytes) { socket.destroy(); return }
    socket.write(encoded)
  }
  function changed() { send({ method: 'notifications/tools/list_changed' }) }
  function error(id: unknown, code: number, message: string) { send({ id, error: { code, message } }) }

  async function capabilities(notify: boolean) {
    if (!paired) {
      if (!code || Date.now() >= expires) rotate()
      return { ok: true, paired, contractVersion: 1, tools: initialTools, pairingCode: code, limits }
    }
    const reply = await options.call(id, 'xb_capabilities', { contractVersion: 1 })
    if (!record(reply) || reply.ok === false || !Array.isArray(reply.tools)) {
      advertised = initialTools
      return record(reply) && reply.ok === false ? reply : denied
    }
    const enabled = new Set([...initialTools, ...reply.tools])
    const names = tools.map(t => t.name).filter(name => enabled.has(name))
    if (notify && advertised.join() !== names.join()) changed()
    advertised = names
    return { ...reply, paired, contractVersion: 1, tools: names, limits: { ...limits, ...(record(reply.limits) ? reply.limits : {}) } }
  }

  async function call(name: string, input: unknown) {
    const tool = tools.find(t => t.name === name)
    if (!tool || (!paired && !initialTools.includes(name))) return denied
    if (!record(input) || !accepts(tool.inputSchema, input)) return invalid
    if (name === 'xb_capabilities') return capabilities(true)
    if (!paired) {
      // A comparison code belongs to one connection and one consent attempt.
      if (!identity || !code || Date.now() >= expires) return denied
      if (!allowPrompt()) return busy
      const challenge = code
      code = ''
      const approved = await options.pair({ ...identity, id, code: challenge })
      if (socket.destroyed || approved !== true) return { ...denied, cancelled: true }
      paired = true
      socket.setTimeout(30 * 60 * 1000)
    }
    if (name === 'xb_project_select') {
      try { return await options.call(id, name, input) }
      finally { changed() }
    }
    return options.call(id, name, input)
  }

  async function handle(value: unknown) {
    if (!record(value) || value.jsonrpc !== '2.0' || typeof value.method !== 'string') {
      error(null, -32600, 'Invalid request')
      return
    }
    const { method, params = {}, id: request } = value
    if (request === undefined) {
      if (method === 'notifications/initialized' && identity) ready = true
      if (method === 'notifications/cancelled' && pending !== undefined && record(params) && params.requestId === pending) {
        socket.destroy()
      }
      return
    }
    if (!Number.isSafeInteger(request) && !(typeof request === 'string' && request.length <= 128)) {
      return error(null, -32600, 'Invalid request')
    }
    if (!record(params)) return error(request, -32602, 'Invalid parameters')
    if (method === 'ping') return send({ id: request, result: {} })
    if (method === 'initialize' && !identity) {
      const client = params.clientInfo, version = params.protocolVersion
      if (!record(client) || !label(client.name) || !label(client.version) ||
          !record(params.capabilities) || typeof version !== 'string') return error(request, -32602, 'Invalid parameters')
      identity = { name: client.name, version: client.version }
      rotate()
      socket.setTimeout(300000)
      return send({ id: request, result: {
        protocolVersion: versions.includes(version) ? version : versions[0],
        capabilities: { tools: { listChanged: true } },
        serverInfo: { name: 'x-builder', version: '1.0.0' },
        instructions: '请核对 X-Builder 桌面连接码 ' + code + '，以 xb_capabilities 返回的最新配对码为准。',
      } })
    }
    if (!ready || method === 'initialize') return error(request, -32600, 'Invalid session state')
    if (method !== 'tools/list' && method !== 'tools/call') return error(request, -32601, 'Method not found')
    if (pending !== undefined) {
      if (method === 'tools/list') return error(request, -32000, 'BUSY')
      return send({ id: request, result: result(busy) })
    }
    pending = request
    const deadline = setTimeout(() => socket.destroy(), 90000).unref()
    try {
      if (method === 'tools/list') {
        if (params.cursor !== undefined) return error(request, -32602, 'Invalid cursor')
        if (paired) await capabilities(false)
        return send({ id: request, result: { tools: tools.filter(t => advertised.includes(t.name)) } })
      }
      if (typeof params.name !== 'string' || !tools.some(t => t.name === params.name) ||
          Object.keys(params).some(key => !['name', 'arguments', '_meta'].includes(key))) {
        return error(request, -32602, 'Invalid tool or parameters')
      }
      const value = await call(params.name, params.arguments)
      send({ id: request, result: result(value ?? denied) })
    } catch {
      if (method === 'tools/list') error(request, -32603, 'Unavailable')
      else send({ id: request, result: result(denied) })
    } finally {
      pending = undefined
      clearTimeout(deadline)
    }
  }

  socket.setTimeout(15000, () => socket.destroy())
  socket.on('data', (bytes: Buffer) => {
    for (let start = 0; start < bytes.length && !socket.destroyed;) {
      const end = bytes.indexOf(10, start)
      const next = end < 0 ? bytes.length : end
      if (length + next - start > frame.length) { socket.destroy(); return }
      length += bytes.copy(frame, length, start, next)
      if (end < 0) return
      start = end + 1
      if (!allowMessage()) { socket.destroy(); return }
      try {
        const message: unknown = JSON.parse(utf8.decode(frame.subarray(0, length)))
        void handle(message).catch(() => socket.destroy())
      } catch { error(null, -32700, 'Parse error') }
      length = 0
    }
  })
}
