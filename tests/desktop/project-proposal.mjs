import { _electron as electron } from 'playwright-core'
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { release, tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'

const executablePath = process.env.XB_TEST_APP || [
  'win-unpacked/X-Builder.exe', 'linux-unpacked/x-builder',
  ...['mac-arm64', 'mac', 'mac-universal'].map(d => d + '/X-Builder.app/Contents/MacOS/X-Builder'),
].map(d => resolve('release', d)).find(existsSync)
assert(executablePath && existsSync(executablePath), 'Run npm run pack before the R3 project proposal test')
await mkdir('reports', { recursive: true })
const parent = await realpath(tmpdir())
const root = await mkdtemp(join(parent, 'xb-project-proposal-'))
const project = join(root, '订单与库存'), profile = join(root, 'profile')
const output = join(root, '关联授权.xbcontext.json'), reply = join(root, '关联建议.xbproposal.json')
const docs = [
  { name: '订单.md', text: '# 提交订单\r\n\r\n下单时检查可售库存。\r\n' },
  { name: '库存.md', text: '# 可售库存\n\n可售库存等于在库数量减去锁定数量。\n' },
]
const files = docs.map(d => join(project, d.name))
const env = { ...process.env }
for (const k of Object.keys(env)) {
  if (/^(ELECTRON_RUN_AS_NODE|NODE_OPTIONS|NODE_PATH|GITHUB_TOKEN|GIT_.*|CODEX_.*|OPENAI_.*)$/i.test(k)) delete env[k]
}
const hash = data => createHash('sha256').update(data).digest('hex')
const report = {
  date: new Date().toISOString(), os: process.platform, arch: process.arch, release: release(),
  source: 'Offline synthetic client. Temporary project, scripted native pickers and confirmations.',
  checks: [], errors: [], states: [],
}
const pass = label => { report.checks.push(label); console.log('PASS', label) }
let app, page
const pane = () => page.getByTestId('agent-panel')
const button = name => pane().getByRole('button', { name, exact: true })
async function agent(action, data = {}) {
  const response = await page.evaluate(([action, data]) => window.desktop.agent(action, data), [action, data])
  assert.equal(response.ok, true, response.error)
  return response.value
}
async function disk() {
  const read = name => readFile(join(project, '.xbuilder', name), 'utf8')
  const [links, graph] = await Promise.all([read('links.json'), read('graph.json')])
  return { links: JSON.parse(links).links, edges: JSON.parse(graph).edges,
    linksSHA256: hash(links), graphSHA256: hash(graph) }
}
async function start() {
  app = await electron.launch({ executablePath, args: ['--user-data-dir=' + profile],
    cwd: root, env, chromiumSandbox: true, timeout: 30000 })
  page = await app.firstWindow({ timeout: 15000 })
  page.setDefaultTimeout(15000)
  page.on('pageerror', error => report.errors.push(error.message))
  page.on('request', req => { if (/^https?:/.test(req.url())) report.errors.push('Unexpected HTTP request') })
  const info = await app.evaluate(({ app, dialog }, { project, files, output, reply }) => {
    dialog.showMessageBox = async () => ({ response: 1 })
    dialog.showSaveDialog = async (_owner, options) => {
      const filePath = options.title === '新建项目目录' ? project : options.title === '导出授权范围' ? output : undefined
      return { canceled: !filePath, filePath }
    }
    dialog.showOpenDialog = async (_owner, options) => {
      const filePaths = options.title === '登记项目内的文件' ? files : options.title === '导入待审提案' ? [reply] : []
      return { canceled: !filePaths.length, filePaths }
    }
    return { packaged: app.isPackaged, profile: app.getPath('userData'), source: app.getAppPath(),
      version: app.getVersion(), electron: process.versions.electron }
  }, { project, files, output, reply })
  assert(info.packaged)
  assert.equal(resolve(info.profile), profile)
  report.version = info.version
  report.electron = info.electron
  report.appAsarSHA256 = hash(await readFile(info.source))
  await page.getByTestId('project-new').waitFor()
  await page.evaluate(() => { window.desktop.subscribe(s => { window.testDesk = s }) })
  await page.getByTestId('project-new').click()
  await page.waitForFunction(() => window.testDesk?.project?.projectId)
  await Promise.all(files.map((path, i) => writeFile(path, docs[i].text, { flag: 'wx' })))
  assert(await page.evaluate(() => {
    const { projectId, revision } = window.testDesk.project
    return window.desktop.project({ projectId, revision, action: 'register' })
  }))
  await page.waitForFunction(path => window.testDesk.tabs.some(tab => tab.path === path), files[0])
  const records = await page.evaluate(() => window.testDesk.project.docs)
  const ids = docs.map(d => records.find(row => row.path === d.name && !row.deleted).id)
  assert(ids[0] && ids[1] && ids[0] !== ids[1])
  return ids
}

async function propose(ids) {
  assert(!(await agent('view')).running)
  const draft = await agent('preview', { client: '', purpose: '建立订单到库存的依赖关系',
    choices: ids.map(id => ({ id, anchor: {} })), ops: ['link.propose'] })
  const grant = await agent('grant', { id: draft.id, client: '' })
  const bytes = await readFile(output), ctx = JSON.parse(bytes.toString('utf8'))
  assert.equal(grant.id, draft.id)
  assert.equal(ctx.exchangeId, grant.id)
  assert.deepEqual(ctx.allowedOps, ['link.propose'])
  assert.equal(ctx.documents.length, 2)
  for (const [i, id] of ids.entries()) {
    const part = ctx.documents.find(d => d.docId === id)
    assert.deepEqual(part.anchor, {})
    assert.equal(part.content, docs[i].text.replaceAll('\r\n', '\n'))
    assert.equal(part.diskHash, hash(docs[i].text))
  }
  const source = ctx.documents.find(d => d.docId === ids[0])
  await writeFile(reply, JSON.stringify({
    contractVersion: 1, exchangeId: ctx.exchangeId, contextHash: hash(bytes),
    proposal: {
      contractVersion: 1, requestId: randomUUID(), projectId: ctx.projectId, contextEpoch: ctx.contextEpoch,
      reason: '订单受可售库存限制，建立文档级依赖',
      documents: [{ docId: source.docId, diskHash: source.diskHash,
        operations: [{ group: '关系', op: 'link.propose',
          target: { to: ids[1], source: '', target: '' }, args: { relation: '依赖' } }] }],
    },
  }), { flag: 'wx' })
  pass('TC-A09 two complete Markdown documents exported offline with only link.propose authorized')
}

async function review([from, to]) {
  const baseline = await disk()
  assert.deepEqual(baseline.links, [])
  assert.deepEqual(baseline.edges, [])
  let saved
  async function checkState(status, onDisk) {
    await pane().locator('[data-ai-state="' + status + '"]').waitFor()
    // The second save keeps the group undone. Wait for the disk indicator too.
    if (status === 'undone' && onDisk === 'absent') await pane().getByText(/磁盘无此修改/).waitFor()
    const view = await agent('view')
    assert.equal(view.project.proposals.length, 1)
    const proposal = view.project.proposals[0]
    assert.equal(proposal.groups.length, 1)
    const group = proposal.groups[0]
    assert.equal(group.group, '关系')
    assert.equal(group.status, status)
    assert.equal(group.onDisk, onDisk)
    const snapshot = await disk()
    if (onDisk === 'absent') assert.deepEqual(snapshot, baseline)
    else {
      assert.equal(snapshot.links.length, 1)
      assert.equal(snapshot.edges.length, 1)
      const [link] = snapshot.links
      assert(link.id)
      assert.deepEqual([link.from, link.to, link.source, link.target, link.relation], [from, to, '', '', '依赖'])
      assert.deepEqual(snapshot.edges[0], { ...link, origin: 'manual', status: 'ok', detail: '人工确认' })
      if (saved) assert.deepEqual(snapshot, saved)
      saved = snapshot
    }
    await page.waitForFunction(n => window.testDesk.project.edges.length === n, snapshot.edges.length)
    assert.deepEqual(await page.evaluate(() => window.testDesk.project.edges), snapshot.edges)
    for (const [i, file] of files.entries()) assert.equal(await readFile(file, 'utf8'), docs[i].text)
    assert.equal(await page.evaluate(() => window.testDesk.tabs.some(t => t.dirty)), false)
    report.states.push({ status, onDisk, links: snapshot.links.length,
      linksSHA256: snapshot.linksSHA256, graphSHA256: snapshot.graphSHA256 })
  }
  await page.getByTestId('agent-open').click()
  await page.getByTestId('agent-import').click()
  await checkState('pending', 'absent')
  const preview = await pane().locator('[data-ai-state=pending] .ai-diff').innerText()
  assert.match(preview, /订单\.md.*依赖.*库存\.md/s)
  await pane().locator('[data-ai-state=pending] input').check()
  await button('应用所选组').click()
  await checkState('applied', 'absent')
  pass('TC-A07 link proposal waits for review and application only stages the relationship')
  await button('保存整批').click()
  await checkState('saved', 'present')
  pass('TC-A07 explicit save creates exactly one manual dependency in links, graph and project view')
  await button('撤销整批').click()
  await checkState('undone', 'present')
  await button('保存整批').click()
  await checkState('undone', 'absent')
  pass('TC-A07 undo preserves disk until saved, then restores both metadata files and leaves the two source files byte-identical')
}

try {
  const ids = await start()
  await propose(ids)
  await review(ids)
  assert.deepEqual(report.errors, [])
  report.result = 'passed'
} catch (error) {
  report.errors.push(String(error.stack || error).replaceAll(root, '<fixture>'))
  console.error(error)
  report.result = 'failed'
  process.exitCode = 1
  if (page && !page.isClosed()) {
    await page.screenshot({ path: 'reports/r3-project-proposal-failed.png', scale: 'css', timeout: 3000 }).catch(() => {})
  }
} finally {
  await writeFile('reports/r3-project-proposal-' + process.platform + '.json', JSON.stringify(report, null, 2) + '\n')
  if (app) await app.close()
  if (dirname(root) === parent && /^xb-project-proposal-\w+$/.test(basename(root))) {
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
  }
}
