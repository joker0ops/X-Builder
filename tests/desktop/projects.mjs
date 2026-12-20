import { _electron as electron } from 'playwright-core'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { release, tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'

const platform = process.platform
const executablePath = process.env.XB_TEST_APP || [
  'win-unpacked/X-Builder.exe', 'linux-unpacked/x-builder',
  ...['mac-arm64', 'mac', 'mac-universal'].map(x => x + '/X-Builder.app/Contents/MacOS/X-Builder'),
].map(x => resolve('release', x)).find(existsSync)
assert(executablePath && existsSync(executablePath), 'Run npm run pack before the R2 projects test')
await mkdir('reports', { recursive: true })
const parent = await realpath(tmpdir())
const root = await mkdtemp(join(parent, 'xb-r2-projects-'))
const profile = join(root, 'profile')
const standalone = join(root, '单独打开.md')
const cancelled = join(root, '取消建项')
const project = join(root, '订单项目 A📦')
const existing = '交付说明.md'
const note = '.xbuilder/docs/笔记.md'
const moved = '笔记.md'
const external = '# 独立文档\n\n仅用于普通文件打开。\n'
const markdown = '# 交付说明\n\n查看[项目笔记](' + note + ')。\n'
const env = { ...process.env }
for (const key of Object.keys(env)) {
  if (/^(ELECTRON_RUN_AS_NODE|NODE_OPTIONS|NODE_PATH|GITHUB_TOKEN|GIT_.*)$/i.test(key)) delete env[key]
}
const report = {
  date: new Date().toISOString(), os: platform, release: release(), arch: process.arch,
  checks: [], screenshots: [], errors: [],
}
const sha256 = data => createHash('sha256').update(data).digest('hex')
const pass = label => { report.checks.push(label); console.log('PASS', label) }
const metadata = name => join(project, '.xbuilder', name)
const json = async name => JSON.parse(await readFile(metadata(name), 'utf8'))
const records = async () => (await json('registry.json')).docs
const manifestHashes = async () => {
  const hashes = {}
  for (const name of ['project.json', '.readignore', 'registry.json', 'glossary.xtable', 'links.json', 'graph.json']) {
    hashes[name] = sha256(await readFile(metadata(name)))
  }
  return hashes
}
let app, page, windowId, projectId
const panel = () => page.getByTestId('project-panel')
const menu = id => app.evaluate(({ Menu, BrowserWindow }, { id, windowId }) => {
  const owner = BrowserWindow.fromId(windowId)
  const item = Menu.getApplicationMenu()?.getMenuItemById(id)
  if (!owner || !item?.enabled) throw Error('Missing window or disabled menu item ' + id)
  item.click(item, owner)
}, { id, windowId })

async function start() {
  await writeFile(standalone, external)
  report.samples = { standalone: sha256(external), markdown: sha256(markdown) }
  app = await electron.launch({
    executablePath, args: ['--user-data-dir=' + profile, standalone], cwd: root,
    env, chromiumSandbox: true, timeout: 25000,
  })
  page = await app.firstWindow({ timeout: 12000 })
  page.setDefaultTimeout(12000)
  page.on('pageerror', error => report.errors.push(error.message))
  page.on('request', request => { if (/^https?:/.test(request.url())) report.errors.push(request.url()) })
  page.on('dialog', async dialog => { report.errors.push(dialog.type()); await dialog.dismiss() })
  const handle = await app.browserWindow(page)
  windowId = await handle.evaluate(win => { win.focus(); return win.id })
  await handle.dispose()
  const info = await app.evaluate(({ app, dialog }, { cancelled, project, file }) => {
    // Keep the actual preload, main-process request handlers and filesystem.
    // Simulate only the OS pickers and confirmation responses.
    const log = globalThis.projectDialogs = []
    const destinations = [cancelled, project]
    let response = 0
    dialog.showSaveDialog = async owner => {
      log.push(['save', owner.id])
      const filePath = destinations.shift()
      return { canceled: !filePath, filePath }
    }
    dialog.showOpenDialog = async (owner, options) => {
      const directory = options.properties?.includes('openDirectory')
      log.push([directory ? 'directory' : 'file', owner.id])
      return { canceled: false, filePaths: [directory ? project : file] }
    }
    dialog.showMessageBox = async (owner, options) => {
      const answer = response
      response = 1
      log.push(['confirm', owner.id, answer, options.message])
      return { response: answer }
    }
    return { packaged: app.isPackaged, profile: app.getPath('userData'), source: app.getAppPath(),
      version: app.getVersion(), electron: process.versions.electron }
  }, { cancelled, project, file: join(project, existing) })
  assert(info.packaged)
  assert.equal(resolve(info.profile), profile)
  report.version = info.version
  report.electron = info.electron
  report.appAsarSHA256 = sha256(await readFile(info.source))
  await page.locator('.desk').waitFor()
  await page.waitForFunction(path => document.querySelector('[role=tab][aria-selected=true]')?.title === path, standalone)
  assert(!existsSync(join(root, '.xbuilder')))
  await closeTabs()
  assert.equal(await readFile(standalone, 'utf8'), external)
  pass('TC-P01 opening and closing an independent Markdown file creates no project')
}

async function closeTabs() {
  const tabs = page.locator('.tab-list [role=tab]')
  const count = await tabs.count()
  for (let n = count; n > 0; n--) {
    assert.equal(await page.locator('.tab .dirty').count(), 0)
    await menu('file.close')
    await page.waitForFunction(n => document.querySelectorAll('.tab-list [role=tab]').length < n, n)
  }
}

async function currentView() {
  const state = await panel().evaluate(el => ({ projectId: el.dataset.projectId, revision: Number(el.dataset.revision) }))
  assert.equal(state.projectId, projectId)
  assert(Number.isSafeInteger(state.revision))
  return state
}

async function request(action, fields = {}) {
  const state = await currentView()
  const accepted = await page.evaluate(req => window.desktop.project(req), { ...state, action, ...fields })
  assert.equal(accepted, true, 'Project request failed: ' + action)
  if (action === 'close') {
    await panel().waitFor({ state: 'hidden' })
  } else {
    await page.waitForFunction(({ projectId, revision }) => {
      const panel = document.querySelector('[data-testid=project-panel]')
      return panel?.dataset.projectId === projectId && Number(panel.dataset.revision) > revision
    }, state)
  }
}

async function reopen(useMenu) {
  const before = await manifestHashes()
  await closeTabs()
  await request('close')
  if (useMenu) await menu('file.project.open')
  else await page.getByTestId('project-open').click()
  await panel().waitFor()
  assert.equal(await panel().getAttribute('data-project-id'), projectId)
  assert.equal((await json('project.json')).projectId, projectId)
  assert.deepEqual(await manifestHashes(), before)
}

async function createProject() {
  await page.getByTestId('project-new').waitFor()
  await menu('file.project.new')
  for (let i = 0; i < 100; i++) {
    if (await app.evaluate(() => globalThis.projectDialogs.length >= 2)) break
    await delay(50)
  }
  const dialogs = await app.evaluate(() => globalThis.projectDialogs)
  assert.deepEqual(dialogs.map(event => event.slice(0, 3)), [['save', windowId], ['confirm', windowId, 0]])
  assert(!existsSync(cancelled))
  assert(!await panel().isVisible())
  pass('TC-P01 canceling after a folder is selected leaves its path absent')

  await page.getByTestId('project-new').click()
  await panel().waitFor()
  const info = await json('project.json')
  projectId = info.projectId
  assert.match(projectId, /^[0-9a-f-]{36}$/i)
  assert.equal(info.version, 1)
  assert.equal(await panel().getAttribute('data-project-id'), projectId)
  assert.deepEqual(await readdir(project), ['.xbuilder'])
  assert.deepEqual(await readdir(metadata('docs')), [])
  assert.deepEqual((await json('glossary.xtable')).rows, [])
  assert.deepEqual((await json('graph.json')).edges, [])
  assert.deepEqual((await json('links.json')).links, [])
  assert.deepEqual((await records()).map(doc => doc.path), ['.xbuilder/glossary.xtable'])
  assert((await readFile(metadata('.readignore'), 'utf8')).length > 0)
  await writeFile(join(project, existing), markdown)
  await reopen(true)
  assert.equal((await records()).length, 1)
  assert.equal(await readFile(join(project, existing), 'utf8'), markdown)
  pass('TC-P01 project creation and native menu reopen preserve identity and do not register existing files')
}

async function documents() {
  await request('newDoc', { dest: note })
  const created = (await records()).find(item => item.path === note)
  assert(created?.id)
  const bytes = await readFile(join(project, note))
  assert.equal(created.hash, sha256(bytes))
  await closeTabs()
  await request('register')
  const docs = await records()
  const source = docs.find(item => item.path === existing)
  const glossary = docs.find(item => item.path === '.xbuilder/glossary.xtable')
  assert.equal(docs.length, 3)
  assert.equal(source?.hash, sha256(markdown))
  assert.equal(new Set(docs.map(doc => doc.id)).size, 3)
  const parsed = edge => edge.origin === 'parsed' && edge.status === 'ok' &&
    edge.from === source.id && edge.to === created.id && edge.relation === '引用'
  assert((await json('graph.json')).edges.some(parsed))
  await closeTabs()
  await request('move', { id: created.id, dest: moved, repair: true })
  assert(!existsSync(join(project, note)))
  assert.deepEqual(await readFile(join(project, moved)), bytes)
  assert.equal((await records()).find(item => item.path === moved)?.id, created.id)
  const repaired = await readFile(join(project, existing), 'utf8')
  assert.equal(decodeURIComponent(repaired), markdown.replace(note, moved))
  assert.equal((await records()).find(item => item.id === source.id)?.hash, sha256(repaired))
  assert((await json('graph.json')).edges.some(parsed))
  pass('TC-P03 / TC-S03 create, register and move a target while preserving its ID, bytes and Markdown reference')

  await request('link', { id: created.id, other: glossary.id, source: '', target: '', relation: '依赖' })
  const links = (await json('links.json')).links
  assert.equal(links.length, 1)
  assert.equal(links[0].from, created.id)
  assert.equal(links[0].to, glossary.id)
  assert.equal(links[0].relation, '依赖')
  await reopen(false)
  const { edges } = await json('graph.json')
  assert.equal(edges.length, 2)
  assert(edges.some(parsed))
  assert(edges.some(edge => edge.origin === 'manual' && edge.id === links[0].id && edge.status === 'ok'))
  report.projectFiles = await manifestHashes()
  await switchBranches()
  await page.getByTestId('project-graph').click()
  await page.getByTestId('project-map').waitFor()
  const rows = page.getByTestId('project-edge')
  await rows.filter({ hasText: '依赖' }).first().waitFor()
  await rows.filter({ hasText: '引用' }).first().waitFor()
  assert.equal(await rows.count(), 2)
  const path = 'reports/r2-graph.png'
  await page.screenshot({ path, scale: 'css', animations: 'disabled' })
  report.screenshots.push(path)
  pass('TC-S02 persisted manual and parsed relationships survive reopening and appear in the graph view')

  const offset = repaired.indexOf('](') + 2
  assert.equal(edges.find(parsed).source, '@' + offset)
  await rows.filter({ hasText: '引用' }).getByRole('button', { name: /交付说明\.md/ }).click()
  await page.getByTestId('project-map').waitFor({ state: 'hidden' })
  await page.getByTestId('content').waitFor()
  await page.waitForFunction(({ path, repaired, offset }) => {
    const tab = document.querySelector('[role=tab][aria-selected=true]')
    const editor = document.querySelector('textarea[data-testid=content]')
    return tab?.title === path && editor?.value === repaired &&
      editor.selectionStart === offset && editor.selectionEnd === offset
  }, { path: join(project, existing), repaired, offset })
  assert.equal(await page.locator('.tab .dirty').count(), 0)
  pass('TC-S02 graph source endpoint opens Markdown source at the repaired link offset')
}

async function policyPreview() {
  const file = metadata('.readignore')
  const original = await readFile(file, 'utf8')
  const preview = page.getByRole('dialog', { name: '工具读取范围' })
  const show = async () => {
    await panel().getByRole('button', { name: '工具读取范围' }).click()
    await preview.waitFor()
  }
  const status = async (path, allowed) => {
    const text = (allowed ? '允许' : '禁止') + ' · Git 跟踪 · ' + path
    await preview.getByText(text, { exact: true }).waitFor()
  }
  const check = async rules => {
    await writeFile(file, rules)
    await preview.getByRole('button', { name: '重新检查' }).click()
  }
  await show()
  for (const path of [existing, moved, '.xbuilder/glossary.xtable']) await status(path, true)
  await preview.getByRole('button', { name: '编辑 .readignore' }).click()
  await preview.waitFor({ state: 'hidden' })
  await page.waitForFunction(path => document.querySelector('[role=tab][aria-selected=true]')?.title === path, file)
  const editor = page.getByTestId('content')
  assert.equal(await editor.inputValue(), original)
  const exclude = original + '/' + moved + '\n'
  await editor.fill(exclude)
  await page.locator('.tab .dirty').waitFor()
  await menu('file.save')
  await page.locator('.tab .dirty').waitFor({ state: 'hidden' })
  assert.equal(await readFile(file, 'utf8'), exclude)
  await closeTabs()
  await show()
  await status(moved, false)
  await status(existing, true)
  await preview.getByRole('button', { name: '关闭' }).click()
  await panel().locator('button[title="笔记.md"]').click()
  await page.waitForFunction(path => document.querySelector('[role=tab][aria-selected=true]')?.title === path,
    join(project, moved))
  await show()
  await status(moved, false)
  pass('TC-S04 saving a root exclusion in the desktop editor denies the file even after a manual open')

  await check('# example\n[abc].md\n')
  await preview.getByText(/第 2 行无效/).waitFor()
  for (const path of [existing, moved, '.xbuilder/glossary.xtable']) await status(path, false)
  await check(original)
  await preview.getByText(/第 2 行无效/).waitFor({ state: 'hidden' })
  for (const path of [existing, moved, '.xbuilder/glossary.xtable']) await status(path, true)
  assert.deepEqual(await manifestHashes(), report.projectFiles)
  await preview.getByRole('button', { name: '关闭' }).click()
  pass('TC-S05 rechecking malformed rules reports the exact line and blocks previews until the rules are repaired')
}

async function switchBranches() {
  await request('close')
  const gitEnv = {
    ...env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(root, 'empty-git-config'),
    GIT_ALLOW_PROTOCOL: '', GIT_TERMINAL_PROMPT: '0', GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.invalid',
    GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.invalid',
  }
  // Initialize only the disposable fixture. Both branches share a commit so
  // stale requests must be detected even when the files are byte-identical.
  assert.equal(dirname(project), root)
  const git = async (...args) => promisify(execFile)('git', ['-C', project, ...args],
    { env: gitEnv, windowsHide: true, timeout: 10000 })
  await git('init', '-b', 'DEV')
  await git('add', '--', '.xbuilder', existing, moved)
  await git('commit', '-m', 'Disposable R2 fixture')
  await menu('file.project.open')
  await panel().filter({ hasText: 'DEV' }).waitFor()
  const initial = await currentView()
  const staleWrite = async state => {
    const dest = '失效请求.md'
    const accepted = await page.evaluate(req => window.desktop.project(req), { ...state, action: 'newDoc', dest })
    assert.equal(accepted, false)
    assert(!existsSync(join(project, dest)))
    assert.deepEqual(await manifestHashes(), report.projectFiles)
  }
  for (const branch of ['UAT', 'DEV']) {
    const before = await currentView()
    if (branch === 'UAT') await git('checkout', '-b', branch)
    else await git('checkout', branch)
    await staleWrite(before)
    await page.getByTestId('project-frozen').waitFor()
    await request('refresh')
    await page.getByTestId('project-frozen').waitFor({ state: 'hidden' })
    await panel().filter({ hasText: branch }).waitFor()
    assert.equal((await currentView()).projectId, projectId)
    if (branch === 'UAT') await staleWrite(initial)
  }
  assert.deepEqual(await manifestHashes(), report.projectFiles)
  assert.deepEqual(await readdir(metadata('docs')), [])
  pass('TC-A08 DEV to UAT and back freezes old requests and resumes only after a project refresh')
}

try {
  await start()
  await createProject()
  await documents()
  await policyPreview()
  assert(!existsSync(cancelled))
  assert.equal(await readFile(standalone, 'utf8'), external)
  report.dialogs = await app.evaluate(() => globalThis.projectDialogs)
  assert(report.dialogs.every(([, owner]) => owner === windowId))
  assert.deepEqual(report.dialogs.filter(([type]) => type !== 'confirm').map(([type]) => type),
    ['save', 'save', 'directory', 'file', 'directory', 'directory'])
  const answers = report.dialogs.filter(([type]) => type === 'confirm').map(([, , value]) => value)
  assert.deepEqual(answers.slice(0, 2), [0, 1])
  assert(answers.length >= 3 && answers.slice(1).every(answer => answer === 1))
  assert.deepEqual(report.errors, [])
  report.result = 'passed'
} catch (error) {
  report.result = 'failed'
  report.errors.push(String(error.stack || error))
  console.error(error)
  if (page && !page.isClosed()) {
    await page.screenshot({ path: 'reports/r2-projects-failed.png', scale: 'css', timeout: 2500 }).catch(() => {})
  }
  process.exitCode = 1
} finally {
  await writeFile('reports/projects-' + platform + '.json', JSON.stringify(report, null, 2) + '\n')
  if (app) {
    await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1 }) }).catch(() => {})
    await app.close()
  }
  if (dirname(root) === parent && /^xb-r2-projects-\w+$/.test(basename(root))) {
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
  }
}
