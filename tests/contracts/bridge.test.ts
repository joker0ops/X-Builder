import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { lstat, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { createConnection } from 'node:net'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { test, type TestContext } from 'node:test'
import { pathToFileURL } from 'node:url'
import { startBridge, type BridgeOptions } from '../../packages/bridge/src'
import { readEndpoint } from '../../packages/bridge/src/endpoint'

const base = { contractVersion: 1, projectId: 'p', contextEpoch: 7 }
const select = { contractVersion: 1, action: 'current', purpose: '核对订单', requestId: 'request-1' }
const init = { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '1' } }
const initial = ['xb_capabilities', 'xb_project_select']
const enabled = [...initial, 'xb_context', 'xb_document_read', 'xb_propose', 'xb_report']
const contract = { contractVersion: 1 }

async function host(t: TestContext, overrides: Partial<BridgeOptions> = {}) {
  const parent = await realpath(tmpdir())
  const directory = await mkdtemp(join(parent, 'xb-test-bridge-'))
  const calls: string[] = [], ended: string[] = []
  const prompts: Parameters<BridgeOptions['pair']>[0][] = []
  const bridge = await startBridge({
    directory,
    async pair(client) { prompts.push(client); return true },
    async call(id, name, input) {
      calls.push(name)
      if (name === 'xb_capabilities') return { ok: true, tools: [...enabled, 'shell'] }
      if (name === 'xb_project_select') return { ok: true, ...base }
      if (name === 'xb_document_read' && input.docId === 'error') throw Error('private-sentinel')
      if (name === 'xb_document_read' && input.docId === 'large') return { text: '字'.repeat(200000) }
      return { ok: true, text: '中文 📘', projectId: input.projectId }
    },
    disconnect(id) { ended.push(id) },
    ...overrides,
  })
  t.after(async () => {
    bridge.close()
    assert.equal(dirname(directory), parent)
    assert.match(basename(directory), /^xb-test-bridge-\w+$/)
    await rm(directory, { recursive: true, force: true, maxRetries: 4 })
  })
  const args = ['--import', 'tsx', resolve('packages/bridge/src/stdio.ts'), '--directory', directory]
  return { directory, args, calls, ended, prompts, ...bridge }
}

function client(t: TestContext, args: string[]) {
  const child = spawn(process.execPath, args, { windowsHide: true })
  const exit = once(child, 'exit')
  t.after(() => { if (child.exitCode === null) child.kill() })
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  const write = (message: object) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')
  let count = 0
  async function read() {
    const line = await lines.next()
    assert.ok(!line.done)
    const reply = JSON.parse(line.value)
    assert.equal(reply.jsonrpc, '2.0')
    return reply
  }
  async function request(method: string, params: object = {}) {
    const id = ++count
    write({ id, method, params })
    let reply = await read()
    while (reply.method === 'notifications/tools/list_changed') reply = await read()
    assert.equal(reply.id, id)
    return reply
  }
  async function initialize() {
    const { result } = await request('initialize', init)
    assert.equal(result.protocolVersion, init.protocolVersion)
    assert.equal(result.capabilities.tools.listChanged, true)
    write({ method: 'notifications/initialized' })
  }
  async function call(name: string, args: object) {
    const { result } = await request('tools/call', { name, arguments: args })
    const data = JSON.parse(result.content[0].text)
    assert.equal(result.isError, data.ok === false)
    return data
  }
  return { child, exit, request, write, initialize, call, read }
}

test('bridge binds pairing, limits and revocation to each MCP stdio connection', { timeout: 20000 }, async t => {
  const h = await host(t)
  const a = client(t, h.args), b = client(t, h.args)
  assert.equal((await a.request('tools/list')).error.code, -32600)
  await Promise.all([a.initialize(), b.initialize()])
  assert.equal((await a.request('initialize', init)).error.code, -32600)
  assert.deepEqual((await a.request('ping')).result, {})
  assert.equal((await a.request('shell')).error.code, -32601)
  assert.equal((await a.request('tools/call', { name: 'shell', arguments: {} })).error.code, -32602)
  const names = async (c: typeof a) => (await c.request('tools/list')).result.tools.map((t: { name: string }) => t.name)
  assert.deepEqual(await names(a), initial)
  const caps = await a.call('xb_capabilities', contract)
  assert.match(caps.pairingCode, /^\d{6}$/)
  assert.equal(caps.paired, false)
  assert.equal((await a.call('xb_project_select', { ...select, root: '/tmp' })).error.code, 'INVALID_OPERATION')
  assert.equal((await a.call('xb_project_select', { ...select, contractVersion: 2 })).ok, false)
  assert.equal(h.prompts.length, 0)
  assert.equal((await a.call('xb_context', base)).error.code, 'DENIED')
  assert.deepEqual(h.calls, [])
  assert.equal((await a.call('xb_project_select', select)).projectId, 'p')
  assert.equal(h.prompts[0].code, caps.pairingCode)
  assert.deepEqual(await names(a), enabled)
  assert.deepEqual(await names(b), initial)
  assert.equal((await b.call('xb_context', base)).error.code, 'DENIED')
  assert.equal((await a.call('xb_capabilities', contract)).paired, true)
  assert.equal((await a.call('xb_document_read', { ...base, docId: '1' })).text, '中文 📘')
  assert.equal((await a.call('xb_document_read', { ...base, docId: 'error' })).error.code, 'DENIED')
  assert.equal((await a.call('xb_document_read', { ...base, docId: 'large' })).error.code, 'LIMIT_EXCEEDED')
  const count = h.calls.length
  for (const extra of [{ limit: 201 }, { clientId: h.prompts[0].id }, { contextEpoch: -1 }, { path: '/tmp' }]) {
    assert.equal((await a.call('xb_document_read', { ...base, docId: 'a', ...extra })).error.code, 'INVALID_OPERATION')
  }
  assert.equal((await a.call('xb_propose', { ...base, requestId: '1', reason: 'r', documents: [{
    docId: 'a', diskHash: 'a'.repeat(64), operations: [{ op: 'shell', target: {}, args: {}, group: 'g' }],
  }] })).error.code, 'INVALID_OPERATION')
  const report = {
    ...base, handoffId: 'h', requestId: 'report-1', candidateCommit: 'a'.repeat(40), specHash: 'a'.repeat(64),
    config: 'unit', environment: 'local', results: [], evidence: [],
  }
  assert.equal((await a.call('xb_report', { ...report, evidence: [{ command: 'shell' }] })).error.code, 'INVALID_OPERATION')
  assert.equal(h.calls.length, count)
  assert.equal((await a.call('xb_report', report)).ok, true)
  assert.equal((await b.call('xb_project_select', select)).ok, true)
  assert.notEqual(h.prompts[0].id, h.prompts[1].id)
  h.disconnect(h.prompts[0].id)
  await a.exit
  assert.equal((await b.call('xb_context', base)).ok, true)
  b.child.stdin.end()
  await b.exit
  assert.deepEqual(h.ended, h.prompts.map(p => p.id))
})

test('bridge rejects stale consent and drops a disconnected in-flight request', { timeout: 15000 }, async t => {
  const consent = Promise.withResolvers<boolean>()
  const pairing = Promise.withResolvers<void>()
  let attempts = 0
  const h = await host(t, { async pair() { if (!attempts++) return false; pairing.resolve(); return consent.promise } })
  const c = client(t, h.args)
  await c.initialize()
  assert.equal((await c.call('xb_project_select', select)).cancelled, true)
  assert.equal((await c.call('xb_project_select', select)).ok, false)
  assert.equal(attempts, 1)
  assert.match((await c.call('xb_capabilities', contract)).pairingCode, /^\d{6}$/)
  c.write({ id: 99, method: 'tools/call', params: { name: 'xb_project_select', arguments: select } })
  await pairing.promise
  assert.equal((await c.call('xb_project_select', select)).error.code, 'BUSY')
  c.write({ method: 'notifications/cancelled', params: { requestId: 99 } })
  await c.exit
  consent.resolve(true)
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(h.calls, [])
  assert.equal(h.ended.length, 1)
})

test('bridge bounds raw IPC and never treats a descriptor as a remote address', { timeout: 15000 }, async t => {
  const h = await host(t)
  const path = await readEndpoint(h.directory)
  if (process.platform !== 'win32') assert.equal((await lstat(path)).mode & 0o777, 0o600)
  for (const body of ['x'.repeat(524289), '{}\n'.repeat(100)]) {
    const socket = createConnection({ path })
    socket.on('error', () => socket.destroy())
    const closed = new Promise<void>(resolve => socket.once('close', () => resolve()))
    socket.resume()
    socket.write(body)
    await closed
  }
  assert.deepEqual(h.calls, [])
  h.close()
  await assert.rejects(readEndpoint(h.directory))
  await writeFile(join(h.directory, 'xb-bridge', 'endpoint'), '\\\\other\\pipe\\remote'.padEnd(32), { mode: 0o600 })
  await assert.rejects(readEndpoint(h.directory))
  await assert.rejects(readEndpoint('//other/remote'))
  const offline = client(t, h.args)
  let diagnostics = ''
  offline.child.stderr.on('data', bytes => { diagnostics += bytes })
  assert.equal((await offline.exit)[0], 1)
  assert.equal(diagnostics.trim(), 'HOST_OFFLINE')
})

// Opt-in real SDK interop, independent of project dependencies. See docs/r3-bridge.md.
const sdk = process.env.XB_MCP_SDK
if (sdk) test('official MCP SDK interoperates over two stdio sessions', { timeout: 30000 }, async t => {
  const load = (path: string) => import(pathToFileURL(join(sdk, 'dist', 'esm', path)).href)
  const { Client } = await load('client/index.js')
  const { StdioClientTransport } = await load('client/stdio.js')
  const { ToolListChangedNotificationSchema } = await load('types.js')
  const { version } = JSON.parse(await readFile(join(sdk, 'package.json'), 'utf8'))
  const protocols: string[] = []
  const h = await host(t)
  async function connect() {
    const c = new Client({ name: 'xb-sdk-client', version: '1' }, { capabilities: {} })
    t.after(() => c.close())
    const transport = new StdioClientTransport({ command: process.execPath, args: h.args })
    transport.setProtocolVersion = (value: string) => { protocols.push(value) }
    let changes = 0
    c.setNotificationHandler(ToolListChangedNotificationSchema, () => { changes++ })
    await c.connect(transport)
    assert.equal(c.getServerVersion().name, 'x-builder')
    const list = async () => (await c.listTools()).tools.map((tool: { name: string }) => tool.name)
    const call = async (name: string, args: object) => {
      const result = await c.callTool({ name, arguments: args })
      const data = JSON.parse(result.content[0].text)
      assert.equal(result.isError, data.ok === false)
      return data
    }
    return { c, list, call, changes: () => changes }
  }
  const [a, b] = await Promise.all([connect(), connect()])
  assert.deepEqual(protocols, [init.protocolVersion, init.protocolVersion])
  await a.c.ping()
  assert.deepEqual(await a.list(), initial)
  const caps = await a.call('xb_capabilities', contract)
  assert.ok(a.c.getInstructions().includes(caps.pairingCode))
  assert.equal((await a.call('xb_project_select', select)).ok, true)
  assert.equal(h.prompts[0].code, caps.pairingCode)
  assert.deepEqual(await a.list(), enabled)
  assert.equal(a.changes(), 1)
  assert.equal((await a.call('xb_propose', { ...base, requestId: 'test-1', reason: '修改文字', documents: [{
    docId: 'a', diskHash: 'a'.repeat(64), operations: [{ op: 'diagram.setText', target: { pageId: 'p', nodeId: 'n' },
      args: { text: '可售库存' }, expect: { text: '库存' }, group: '库存文字' }],
  }] })).ok, true)
  assert.equal((await b.call('xb_context', base)).error.code, 'DENIED')
  assert.equal((await b.call('xb_project_select', select)).ok, true)
  assert.equal((await b.call('xb_document_read', { ...base, docId: 'test' })).text, '中文 📘')
  await a.c.close()
  assert.deepEqual(h.ended, [h.prompts[0].id])
  assert.equal((await b.call('xb_context', base)).ok, true)
  await b.c.close()
  assert.deepEqual(h.ended, h.prompts.map(p => p.id))
  t.diagnostic(JSON.stringify({ sdk: version, node: process.version, platform: process.platform, protocols,
    prompts: h.prompts.length, disconnected: h.ended.length, deniedBeforePair: true, initial, enabled, calls: h.calls }))
})
