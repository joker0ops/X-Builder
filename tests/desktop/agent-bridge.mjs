import { _electron as electron } from 'playwright-core'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { release, tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import { hasCodex, startCodex } from './codex-client.mjs'

const platform = process.platform
const executablePath = process.env.XB_TEST_APP || [
  'win-unpacked/X-Builder.exe', 'linux-unpacked/x-builder',
  ...['mac-arm64', 'mac', 'mac-universal'].map(x => x + '/X-Builder.app/Contents/MacOS/X-Builder'),
].map(x => resolve('release', x)).find(existsSync)
assert(executablePath && existsSync(executablePath), 'Run npm run pack before the R3 MCP test')
await mkdir('reports', { recursive: true })
const parent = await realpath(tmpdir())
const root = await mkdtemp(join(parent, 'xb-r3-bridge-'))
const profile = join(root, 'profile'), project = join(root, '订单项目')
const filename = '交付流程.xdiagram'
const file = join(project, filename)
const env = { ...process.env }
for (const key of Object.keys(env)) {
  if (/^(ELECTRON_RUN_AS_NODE|NODE_OPTIONS|NODE_PATH|GITHUB_TOKEN|GIT_.*|CODEX_.*|OPENAI_.*)$/i.test(key)) delete env[key]
}
const realClient = process.env.XB_TEST_CODEX === '1' || (process.env.XB_TEST_CODEX !== '0' && hasCodex())
const report = {
  date: new Date().toISOString(), os: platform, release: release(), arch: process.arch, node: process.version,
  clientMode: realClient ? 'Codex CLI app-server, ephemeral local threads' : 'synthetic JSON-RPC stdio only',
  modelTurns: 0, simulated: ['native file pickers', 'desktop pairing confirmations', 'delayed first proposal receipt'],
  clients: [], checks: [], errors: [],
}
const hash = data => createHash('sha256').update(data).digest('hex')
const pass = label => { report.checks.push(label); console.log('PASS', label) }
const contract = { contractVersion: 1 }
const initialTools = ['xb_capabilities', 'xb_project_select']
const grantedTools = [...initialTools, 'xb_context', 'xb_inventory', 'xb_document_read', 'xb_find',
  'xb_links', 'xb_propose', 'xb_proposal_status']
const anchor = { pageId: 'delivery', nodeId: 'stock' }
const original = '库存充足？', accepted = '可售库存 ≥ 购买数量？'
const clients = []
let app, page, config, baseline, docId, hiddenId, base

// For CI runners without Codex. A real-client failure is never retried with a
// synthetic client. Both modes use the same packaged adapter and desktop APIs.
async function synthetic({ command, args }) {
  const proc = spawn(command, args, { cwd: root, env, windowsHide: true })
  const lines = createInterface({ input: proc.stdout })[Symbol.asyncIterator]()
  proc.stderr.resume()
  proc.stdin.on('error', () => proc.kill())
  const exited = new Promise(resolve => proc.once('close', resolve))
  const send = obj => proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...obj }) + '\n')
  let nextId = 0
  async function request(method, params) {
    const id = ++nextId
    const timeout = setTimeout(() => proc.kill(), 30000)
    try {
      send({ id, method, params })
      for (;;) {
        const line = await lines.next()
        assert(!line.done, 'MCP stream closed unexpectedly')
        const item = JSON.parse(line.value)
        if (item.method === 'notifications/tools/list_changed') continue
        assert.equal(item.id, id)
        assert.equal(item.error, undefined)
        return item.result
      }
    } finally { clearTimeout(timeout) }
  }
  async function close() {
    proc.stdin.end()
    const timeout = setTimeout(() => proc.kill(), 3000)
    try { await exited } finally { clearTimeout(timeout) }
  }
  try {
    const protocolVersion = '2025-11-25'
    const clientInfo = { name: 'xb-synthetic', version: '1' }
    const init = await request('initialize', { protocolVersion, capabilities: {}, clientInfo })
    assert.equal(init.protocolVersion, protocolVersion)
    send({ method: 'notifications/initialized' })
    assert.deepEqual((await request('tools/list', {})).tools.map(t => t.name), initialTools)
    async function call(name, input) {
      const reply = await request('tools/call', { name, arguments: input })
      const data = JSON.parse(reply.content[0].text)
      assert.equal(reply.isError, data.ok === false)
      return data
    }
    return { call, close, version: 'synthetic ' + protocolVersion }
  } catch (e) { await close(); throw e }
}

const invoke = (action, data = {}) => page.evaluate(({ action, data }) => window.desktop.agent(action, data), { action, data })
async function desktop(action, data) {
  const reply = await invoke(action, data)
  assert.equal(reply.ok, true, action + ' ' + (reply.error || ''))
  return reply.value
}
async function start() {
  app = await electron.launch({ executablePath, args: ['--user-data-dir=' + profile], env,
    cwd: root, chromiumSandbox: true, timeout: 25000 })
  page = await app.firstWindow({ timeout: 12000 })
  page.setDefaultTimeout(15000)
  page.on('pageerror', error => report.errors.push(error.message))
  page.on('dialog', async dialog => { report.errors.push(dialog.type()); await dialog.dismiss() })
  page.on('request', req => { if (/^https?:/.test(req.url())) report.errors.push('Unexpected renderer network request') })
  await page.locator('.desk').waitFor()
  const info = await app.evaluate(({ app, dialog }, { project, file }) => {
    globalThis.confirmations = 0
    dialog.showSaveDialog = async (_owner, options) =>
      options.title === '新建项目目录' ? { canceled: false, filePath: project } : { canceled: true }
    dialog.showOpenDialog = async (_owner, options) =>
      options.title === '登记项目内的文件' ? { canceled: false, filePaths: [file] } : { canceled: true, filePaths: [] }
    dialog.showMessageBox = async (_owner, options) => {
      if (options.message === '新建项目目录？') return { response: 1 }
      if (globalThis.expectedCode && options.message === '核对配对码 ' + globalThis.expectedCode) {
        globalThis.expectedCode = undefined
        globalThis.confirmations++
        return { response: 1 }
      }
      return { response: 0 }
    }
    return { packaged: app.isPackaged, profile: app.getPath('userData'), source: app.getAppPath(),
      version: app.getVersion(), electron: process.versions.electron }
  }, { project, file })
  assert(info.packaged)
  assert.equal(resolve(info.profile), profile)
  report.version = info.version
  report.electron = info.electron
  report.appAsarSHA256 = hash(await readFile(info.source))
  await page.evaluate(() => { window.desktop.subscribe(s => { window.testDesk = s }) })
  assert(await page.evaluate(() => window.desktop.project({ action: 'new' })))
  await page.waitForFunction(() => window.testDesk?.project?.projectId)
  baseline = await readFile(resolve('fixtures', 'delivery', filename), 'utf8')
  await writeFile(file, baseline, { flag: 'wx' })
  assert(await page.evaluate(() => {
    const { projectId, revision } = window.testDesk.project
    return window.desktop.project({ projectId, revision, action: 'register' })
  }))
  await page.waitForFunction(path => window.testDesk.tabs.some(tab => tab.path === path), file)
  const docs = await page.evaluate(() => window.testDesk.project.docs)
  docId = docs.find(d => d.path === filename).id
  hiddenId = docs.find(d => d.path === '.xbuilder/glossary.xtable').id
  report.diagramSHA256 = hash(baseline)
  assert.equal((await desktop('view')).running, false)
  await desktop('start')
  const view = await desktop('view')
  assert(view.running)
  config = JSON.parse(view.config).mcpServers['x-builder']
  assert.equal(config.command, 'node')
  assert.equal(basename(config.args[0]), 'stdio.cjs')
  assert.equal(config.args[1], '--directory')
  assert.equal(resolve(config.args[2]), join(profile, 'agent'))
  report.adapterSHA256 = hash(await readFile(config.args[0]))
  base = { ...contract, projectId: view.project.projectId, contextEpoch: view.project.contextEpoch }
  pass('Packaged Electron opens a temporary project and publishes a private MCP stdio configuration')
}

async function pair() {
  const client = await (realClient ? startCodex : synthetic)({ root, ...config })
  clients.push(client)
  const caps = await client.call('xb_capabilities', contract)
  assert.equal(caps.paired, false)
  assert.deepEqual(caps.tools, initialTools)
  assert(/^\d{6}$/.test(caps.pairingCode))
  const input = { ...base, docId }
  assert.equal((await client.call('xb_document_read', input)).error.code, 'DENIED')
  await app.evaluate((_, code) => { globalThis.expectedCode = code }, caps.pairingCode)
  const selection = await client.call('xb_project_select', {
    ...contract, requestId: 'select', action: 'current', purpose: '核对库存文案',
  })
  assert.equal(selection.projectId, base.projectId)
  assert.equal(selection.contextEpoch, base.contextEpoch)
  assert.equal(selection.authorized, false)
  const connected = await desktop('view')
  const current = connected.clients.find(c => !clients.some(peer => peer.id === c.id))
  assert(current)
  client.id = current.id
  report.clients.push({ executable: client.version, name: current.name, version: current.version })
  assert.equal((await client.call('xb_document_read', input)).error.code, 'DENIED')
  const draft = await desktop('preview', { client: client.id, purpose: '核对库存文案',
    choices: [{ id: docId, anchor }], ops: ['diagram.setText'] })
  assert.equal(JSON.parse(draft.encoded).documents[0].content.text, original)
  assert(!draft.encoded.includes('仓库发货'))
  assert.equal((await client.call('xb_document_read', input)).error.code, 'DENIED')
  assert.deepEqual((await client.call('xb_capabilities', contract)).tools, initialTools)
  const grant = await desktop('grant', { id: draft.id, client: client.id })
  client.grant = grant.id
  const granted = await client.call('xb_capabilities', contract)
  assert(granted.paired && granted.authorized)
  assert.deepEqual(granted.tools, grantedTools)
  assert.deepEqual(granted.allowedOps, ['diagram.setText'])
  report.clients.at(-1).tools = granted.tools
  const doc = await client.call('xb_document_read', input)
  assert.equal(doc.content.text, original)
  assert.equal(doc.diskHash, report.diagramSHA256)
  assert.equal(doc.version, report.diagramSHA256)
  assert.equal(doc.truncated, false)
  assert.equal(doc.next, null)
  assert.deepEqual(doc.anchor, anchor)
  assert(!JSON.stringify(doc).includes('仓库发货'))
  assert.equal((await client.call('xb_document_read', { ...base, docId: hiddenId })).error.code, 'DENIED')
  assert.equal((await client.call('xb_context', { ...base, contextEpoch: base.contextEpoch + 1 })).error.code, 'CONTEXT_CHANGED')
  assert.equal((await client.call('xb_context', base)).ok, true)
  return client
}

function proposal(text, nodeId = anchor.nodeId) {
  return { ...base, requestId: 'change-label', reason: '明确比较对象', documents: [{
    docId, diskHash: report.diagramSHA256, operations: [{
      group: 'label', op: 'diagram.setText', target: { ...anchor, nodeId }, expect: { text: original }, args: { text },
    }],
  }] }
}
async function retryProposal(client, input) {
  // Delay delivery to the caller while keeping the MCP session alive. A wire
  // cancellation would close the connection and require a new grant.
  const sent = client.call('xb_propose', input)
  const delivery = sent.then(receipt => delay(100, receipt))
  assert.equal(await Promise.race([delivery, delay(10, 'timeout')]), 'timeout')
  await sent // The bridge serializes tool calls on this connection.
  const retry = await client.call('xb_propose', input)
  assert.deepEqual(retry, await delivery)
  return retry
}
async function review(a, b) {
  const unchanged = async () => assert.equal(await readFile(file, 'utf8'), baseline)
  const inventory = await a.call('xb_inventory', base)
  assert.deepEqual(inventory.items.map(d => d.docId), [docId])
  assert.deepEqual((await a.call('xb_links', { ...base, docId, direction: 'both' })).items, [])
  assert.equal((await a.call('xb_links', { ...base, docId: hiddenId })).error.code, 'DENIED')
  assert.deepEqual((await a.call('xb_find', { ...base, term: '仓库发货' })).items, [])
  assert.equal((await a.call('xb_find', { ...base, term: original })).items[0].docId, docId)
  const outside = { ...proposal('越界', 'ship'), requestId: 'out-of-scope' }
  assert.equal((await a.call('xb_propose', outside)).error.code, 'DENIED')
  const [first, second] = await Promise.all([
    retryProposal(a, proposal(accepted)), b.call('xb_propose', proposal('现有库存够吗？')),
  ])
  assert.equal(first.status, 'pending')
  assert.equal(second.status, 'pending')
  assert.notEqual(first.proposalId, second.proposalId)
  assert.equal((await a.call('xb_propose', proposal('异载'))).error.code, 'REQUEST_ID_REUSED')
  const status = (c, p) => c.call('xb_proposal_status', { ...base, proposalId: p.proposalId })
  assert.equal((await status(b, first)).error.code, 'DENIED')
  assert.equal((await status(a, second)).error.code, 'DENIED')
  assert.equal((await desktop('view')).project.proposals.length, 2)
  await unchanged()
  pass('TC-A09 two clients submit competing edits, retry after a simulated receipt timeout and cannot read each other’s proposal')
  const panel = page.getByTestId('agent-panel')
  await panel.locator('button[data-ai=review]').click()
  await panel.getByLabel('选择提案').selectOption(first.proposalId)
  await panel.locator('.ai-diff').filter({ hasText: accepted }).waitFor()
  assert((await panel.locator('.ai-diff').textContent()).includes(original))
  await panel.locator('.ai-group input[type=checkbox]').check()
  await panel.getByRole('button', { name: '应用所选组' }).click()
  await panel.locator('[data-ai-state=applied]').waitFor()
  const expected = baseline.replace(/\r\n?/g, '\n').replace(original, accepted)
  assert.equal(await page.evaluate(() => window.testDesk.text), expected)
  const applied = await status(a, first), stale = await status(b, second)
  assert.equal(applied.status, 'applied')
  assert.equal(applied.groups[0].onDisk, 'absent')
  assert.equal(stale.status, 'stale')
  assert.equal((await invoke('apply', { id: second.proposalId, groups: ['label'] })).ok, false)
  assert.equal((await b.call('xb_document_read', { ...base, docId })).content.text, original)
  await unchanged()
  await desktop('history', { id: applied.groups[0].batchId, redo: false })
  const undone = await status(a, first)
  assert.equal(undone.status, 'undone')
  assert.equal(await page.evaluate(() => window.testDesk.text), baseline.replace(/\r\n?/g, '\n'))
  await unchanged()
  report.status = { first: undone.events.map(e => e.status), second: stale.events.map(e => e.status) }
  pass('TC-A07 desktop review applies one edit to the buffer, marks the second stale and undoes without disk changes')
}

async function projectSuggestions(client) {
  // Separate grant. Only the user-controlled desktop applies and saves.
  const ops = ['document.proposeNew', 'term.propose']
  const preview = await desktop('preview', { client:client.id, purpose:'新增库存词条与验收说明',
    choices:[{ id:hiddenId, anchor:{} }], ops })
  await desktop('grant', { id:preview.id, client:client.id })
  assert.deepEqual((await client.call('xb_capabilities', contract)).allowedOps, ops)
  const { grant } = await client.call('xb_context', base)
  assert.equal(grant.glossaryId, hiddenId)
  assert.equal(grant.directoryId, 'specs')
  const source = await client.call('xb_document_read', { ...base, docId:hiddenId })
  assert.equal((await client.call('xb_document_read', { ...base, docId })).error.code, 'DENIED')
  const submit = async (op, target, args) => {
    const payload = { ...base, requestId:op, reason:'细化可售库存', documents:[
      { docId:hiddenId, diskHash:source.diskHash, operations:[{ group:'库存', op, target, args }] },
    ] }
    const receipt = await client.call('xb_propose', payload)
    assert(receipt.ok, JSON.stringify(receipt.error))
    const { proposalId } = receipt
    const status = () => client.call('xb_proposal_status', { ...base, proposalId })
    assert.equal((await status()).status, 'pending')
    await desktop('apply', { id:proposalId, groups:['库存'] })
    const applied = await status()
    assert.equal(applied.status, 'applied')
    assert.equal(applied.groups[0].onDisk, 'absent')
    await desktop('save', { id:applied.groups[0].batchId })
    const saved = await status()
    assert.equal(saved.status, 'saved')
    assert.equal(saved.groups[0].onDisk, 'present')
    assert.equal((await client.call('xb_propose', payload)).proposalId, proposalId)
  }
  const text = '# 库存验收\n\n预留后可售量减少。\n'
  await submit('document.proposeNew', {directoryId:grant.directoryId}, {name:'库存验收.md', kind:'md', text})
  assert.equal(await readFile(join(project,'.xbuilder','docs','库存验收.md'),'utf8'), text)
  await submit('term.propose', {}, {id:'qty-reserved',domain:'库存',name:'已预留量',definition:'有效订单占用的库存'})
  const table = JSON.parse(await readFile(join(project,'.xbuilder','glossary.xtable'),'utf8'))
  assert.equal(table.rows.find(r=>r.id==='qty-reserved').cells.name, '已预留量')
  pass('TC-A07 a new explicit grant permits a staged spec and glossary term, with client status and idempotent retry after save')
}

async function revoke(a, b) {
  const read = c => c.call('xb_document_read', { ...base, docId })
  await desktop('revoke', { id: b.grant })
  assert.equal((await read(b)).error.code, 'DENIED')
  assert.deepEqual((await b.call('xb_capabilities', contract)).tools, initialTools)
  assert.equal((await read(a)).content.text, original)
  await projectSuggestions(b)
  const policy = join(project, '.xbuilder', '.readignore')
  const originalRules = await readFile(policy, 'utf8')
  await writeFile(policy, originalRules + '\n/' + filename + '\n')
  assert.equal((await read(a)).error.code, 'POLICY_CHANGED')
  await writeFile(policy, originalRules)
  assert.equal((await read(a)).error.code, 'DENIED')
  assert.deepEqual((await a.call('xb_capabilities', contract)).tools, initialTools)
  await desktop('disconnect', { id: b.id })
  assert.deepEqual((await desktop('view')).clients.map(c => c.id), [a.id])
  await desktop('stop')
  const final = await desktop('view')
  assert(!final.running && !final.clients.length)
  assert.equal(await readFile(file, 'utf8'), baseline)
  pass('TC-S04 revocation is scoped to one client, policy changes halt the remaining grant and stopping closes the bridge')
}

try {
  await start()
  const a = await pair(), b = await pair()
  assert.notEqual(a.id, b.id)
  assert.equal(await app.evaluate(() => globalThis.confirmations), 2)
  pass('TC-A09 ' + report.clientMode + ' verify pairing codes, scoped reads and explicit grants')
  await review(a, b)
  await revoke(a, b)
  assert.deepEqual(report.errors, [])
  report.result = 'passed'
} catch (error) {
  report.result = 'failed'
  report.errors.push(String(error.message).replaceAll(root, '<fixture>'))
  console.error(error)
  process.exitCode = 1
} finally {
  await Promise.allSettled(clients.map(c => c.close()))
  if (app) {
    await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1 }) }).catch(() => {})
    await app.close()
  }
  await writeFile('reports/r3-bridge-' + platform + '.json', JSON.stringify(report, null, 2) + '\n')
  if (dirname(root) === parent && /^xb-r3-bridge-\w+$/.test(basename(root))) {
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
  }
}
