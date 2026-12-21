// Local integration only. A fresh profile carries one MCP registration.
// Never invoke a model turn or load the user's Codex credentials/configuration.
import { spawn, execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, realpath, writeFile } from 'node:fs/promises'
import { delimiter, isAbsolute, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'

function executable() {
  // Launch the executable directly, including for npm's .cmd installation.
  const cpu = process.arch === 'arm64' ? 'aarch64' : 'x86_64'
  for (const dir of process.env.PATH.split(delimiter).filter(isAbsolute)) {
    if (process.platform !== 'win32') {
      if (existsSync(join(dir, 'codex'))) return join(dir, 'codex')
      continue
    }
    const npm = join(dir, 'node_modules', '@openai', 'codex', 'node_modules', '@openai',
      'codex-win32-' + process.arch, 'vendor', cpu + '-pc-windows-msvc', 'bin', 'codex.exe')
    if (existsSync(npm)) return npm
    const native = join(dir, 'codex.exe')
    if (existsSync(native)) return native
  }
  return undefined
}

export const hasCodex = () => Boolean(executable())

export async function startCodex({ root, command, args }) {
  const profile = await mkdtemp(join(await realpath(root), 'xb-codex-'))
  const home = join(profile, 'codex'), cwd = join(profile, 'work'), tmp = join(profile, 'tmp')
  await Promise.all([home, cwd, tmp].map(p => mkdir(p, { mode: 0o700 })))
  const blocked = 'http://127.0.0.1:1'
  const env = {
    PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, SystemDrive: process.env.SystemDrive,
    HOME: profile, USERPROFILE: profile, APPDATA: profile, LOCALAPPDATA: profile,
    CODEX_HOME: home, TEMP: tmp, TMP: tmp, TMPDIR: tmp, XDG_CONFIG_HOME: profile,
    HTTPS_PROXY: blocked, HTTP_PROXY: blocked, ALL_PROXY: blocked, NO_PROXY: '',
  }
  const server = 'x-builder'
  await writeFile(join(home, 'config.toml'), `
check_for_update_on_startup = false
cli_auth_credentials_store = "file"
mcp_oauth_credentials_store = "file"
chatgpt_base_url = "${blocked}"
web_search = "disabled"
model_provider = "offline_test"
model = "offline"
[model_providers.offline_test]
name = "Offline test"
base_url = "${blocked}"
wire_api = "responses"
[analytics]
enabled = false
[feedback]
enabled = false
[mcp_servers.${server}]
command = ${JSON.stringify(command)}
args = ${JSON.stringify(args)}
startup_timeout_sec = 15
tool_timeout_sec = 100
`, { flag: 'wx', mode: 0o600 })
  const bin = executable()
  if (!bin) throw Error('Codex CLI executable unavailable')
  const options = { env, cwd, windowsHide: true }
  const { stdout } = await promisify(execFile)(bin, ['--version'], { ...options, timeout: 10000 })
  const version = stdout.trim()
  const child = spawn(bin, ['app-server', '--stdio'], options)
  const pending = new Map()
  let counter = 0, closed = false
  const exited = new Promise(resolve => child.once('close', () => {
    closed = true
    for (const wait of pending.values()) wait.reject(Error('Codex client exited'))
    resolve()
  }))
  child.on('error', () => child.kill())
  child.stdin.on('error', () => child.kill())
  child.stderr.resume()
  function send(message) {
    child.stdin.write(JSON.stringify(message) + '\n')
  }
  createInterface({ input: child.stdout }).on('line', line => {
    let item
    try { item = JSON.parse(line) } catch { child.kill(); return }
    if (item.method) {
      if (item.id !== undefined) send({ id: item.id, error: { code: -32601, message: 'Unsupported' } })
      return
    }
    const wait = pending.get(item.id)
    if (!wait) return
    if (item.error) wait.reject(Error(`Codex ${wait.method} failed (${item.error.code})`))
    else wait.resolve(item.result)
  })
  async function request(method, params) {
    if (closed) throw Error('Codex client closed')
    const id = ++counter
    const wait = Promise.withResolvers()
    pending.set(id, { ...wait, method })
    const timeout = setTimeout(() => wait.reject(Error('Codex timeout ' + method)),
      method === 'mcpServer/tool/call' ? 105000 : 25000)
    try {
      send({ method, id, params })
      return await wait.promise
    } finally {
      clearTimeout(timeout)
      pending.delete(id)
    }
  }
  async function close() {
    if (closed) return
    child.stdin.end()
    const timeout = setTimeout(() => child.kill(), 5000)
    try { await exited } finally { clearTimeout(timeout) }
  }
  try {
    const initialized = await request('initialize', {
      clientInfo: { name: 'xb_mcp_test', title: 'X-Builder local MCP test', version: '1.0.0' },
      capabilities: { experimentalApi: true, requestAttestation: false },
    })
    if (resolve(initialized.codexHome) !== resolve(home)) throw Error('Unexpected Codex profile')
    send({ method: 'initialized', params: {} })
    const { thread } = await request('thread/start', {
      cwd, ephemeral: true, sandbox: 'read-only', approvalPolicy: 'never',
    })
    const threadId = thread.id
    const status = await request('mcpServerStatus/list', { threadId, serverName: server, detail: 'toolsAndAuthOnly' })
    if (!status.data.some(s => s.name === server && s.tools?.xb_capabilities)) throw Error('Missing X-Builder MCP tools')
    async function call(name, input) {
      const result = await request('mcpServer/tool/call', { threadId, server, tool: name, arguments: input })
      return result.structuredContent ?? JSON.parse(result.content[0].text)
    }
    return { call, close, version }
  } catch (error) {
    await close()
    throw error
  }
}
