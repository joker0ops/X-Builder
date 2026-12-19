import { _electron as electron } from 'playwright-core'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { release, tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const platform = process.platform
const modifier = platform === 'darwin' ? 'Meta+' : 'Control+'
const executablePath = process.env.XB_TEST_APP || [
  'win-unpacked/X-Builder.exe', 'linux-unpacked/x-builder',
  ...['mac-arm64', 'mac', 'mac-universal'].map(x => x + '/X-Builder.app/Contents/MacOS/X-Builder'),
].map(x => resolve('release', x)).find(existsSync)
assert(executablePath && existsSync(executablePath), 'Run npm run pack before the R1 desktop test')
await mkdir('reports', { recursive: true })
const root = await mkdtemp(join(tmpdir(), 'xb-r1-'))
const profile = join(root, 'profile')
const otherFile = join(root, '交付确认.json')
const env = { ...process.env }
for (const name of ['ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS', 'NODE_PATH', 'GITHUB_TOKEN']) delete env[name]
const report = {
  date: new Date().toISOString(), os: platform, release: release(), arch: process.arch,
  checks: [], layouts: [], screenshots: [], errors: [],
}
const pass = name => { console.log('PASS', name); report.checks.push(name) }
const pretty = value => JSON.stringify(value, null, 2)
const sha256 = data => createHash('sha256').update(data).digest('hex')

const files = await Promise.all([
  { kind: 'diagram', name: '交付流程.xdiagram', surface: '[data-testid=canvas]' },
  { kind: 'table', name: '出库订单.xtable', surface: '[data-testid=table-viewport]' },
  { kind: 'json', name: '配送数据.json', surface: '.json-source textarea' },
  { kind: 'markdown', name: '交付说明.md', surface: '.md-canvas[data-md-mode=visual]' },
].map(async file => ({
  ...file, path: join(root,file.name),
  text: (await readFile(join('fixtures','delivery',file.name),'utf8')).replaceAll('\r\n','\n').trimEnd(),
})))
const data=JSON.parse(files[2].text)
const markdown=files[3].text
const paths = files.map(file => file.path)
const original = files.map(file => file.text)

let app, primary, secondary, primaryId, secondaryId
const content = page => page.getByTestId('content')
const editor = page => page.locator('main.editor:not([hidden])')
const tabPaths = page => page.getByRole('tab').evaluateAll(tabs => tabs.map(tab => tab.title))
const expectActive = (page, path, text, dirty) => page.waitForFunction(({ path, text, dirty }) => {
  const selected = document.querySelectorAll('[role=tab][aria-selected=true]')
  const areas = document.querySelectorAll('main.editor:not([hidden])')
  return selected.length === 1 && selected[0].title === path &&
    areas.length === 1 && areas[0].id === selected[0].getAttribute('aria-controls') &&
    areas[0].querySelector('[data-testid=content]')?.value === text &&
    !!selected[0].querySelector('.dirty') === dirty
}, { path, text, dirty })
const menu = (id, windowId = primaryId) => app.evaluate(({ Menu, BrowserWindow }, { id, windowId }) => {
  const owner = BrowserWindow.getFocusedWindow()
  if (owner?.id !== windowId) throw Error('Unexpected focused window for ' + id + ': ' + owner?.id)
  const item = Menu.getApplicationMenu()?.getMenuItemById(id)
  if (!item?.enabled) throw Error('Missing or disabled menu item ' + id)
  item.click(item, owner)
}, { id, windowId })

async function expectFocus(id) {
  for (let i = 0; i < 80; i++) {
    if (await app.evaluate(({ BrowserWindow }) => BrowserWindow.getFocusedWindow()?.id) === id) return
    await delay(75)
  }
  assert.fail('Window did not receive native focus: ' + id)
}

async function observe(page) {
  page.setDefaultTimeout(8000)
  page.on('pageerror', error => report.errors.push(error.message))
  page.on('request', request => { if (/^https?:/.test(request.url())) report.errors.push(request.url()) })
  page.on('dialog', async dialog => { report.errors.push(dialog.message()); await dialog.dismiss() })
  await page.locator('.desk').waitFor()
  const handle = await app.browserWindow(page)
  const id = await handle.evaluate(win => { win.focus(); return win.id })
  await handle.dispose()
  await expectFocus(id)
  return id
}

async function screenshot(page, name) {
  const path = 'reports/r1-' + name + '.png'
  await page.screenshot({ path, scale: 'css' })
  report.screenshots.push(path)
}

async function start() {
  await Promise.all(files.map(file => writeFile(file.path, file.text)))
  report.samples = files.map(file => ({ name: file.name, sha256: sha256(file.text) }))
  app = await electron.launch({
    executablePath, args: ['--user-data-dir=' + profile, ...paths],
    cwd: root, env, chromiumSandbox: true, timeout: 25000,
  })
  primary = await app.firstWindow({ timeout: 12000 })
  primaryId = await observe(primary)
  const info = await app.evaluate(({ app, dialog }, { filePath, documentPath }) => {
    // Stub only native dialogs. Record window ownership at each OS boundary.
    globalThis.r1Dialogs = []
    dialog.showSaveDialog = async owner => {
      globalThis.r1Dialogs.push(['save', owner.id])
      return { canceled: false, filePath }
    }
    dialog.showOpenDialog = async owner => {
      globalThis.r1Dialogs.push(['open', owner.id])
      return { canceled: false, filePaths: [documentPath] }
    }
    dialog.showMessageBox = async (owner, options) => {
      globalThis.r1Dialogs.push(['unexpected', owner.id, options.message])
      return { response: options.cancelId ?? 0 }
    }
    return { packaged: app.isPackaged, profile: app.getPath('userData'), source: app.getAppPath(),
      version: app.getVersion(), electron: process.versions.electron }
  }, { filePath: otherFile, documentPath: paths[2] })
  assert(info.packaged)
  assert.equal(resolve(info.profile), resolve(profile))
  report.version = info.version
  report.electron = info.electron
  report.appAsarSHA256 = sha256(await readFile(info.source))
  await expectActive(primary, paths[3], markdown, false)
  assert.deepEqual(await tabPaths(primary), paths)
  assert.equal(app.windows().length, 1)
}

async function choose(i, expected = original[i], byKey = false) {
  if (byKey) await primary.keyboard.press(modifier + (i + 1))
  else await primary.getByRole('tab').nth(i).click()
  await expectActive(primary, paths[i], expected, expected !== original[i])
  const view = editor(primary).locator(files[i].surface)
  await view.waitFor()
  return view
}

async function verifyEditors() {
  for (const [i, file] of files.entries()) {
    const view = await choose(i)
    const host = editor(primary)
    if (file.kind === 'diagram') {
      assert.equal(await view.locator('[data-ink] [data-node]').count(), 5)
      assert.equal(await view.locator('[data-ink] [data-edge]').count(), 4)
      await view.getByText('接收订单', { exact: true }).first().waitFor()
    } else if (file.kind === 'table') {
      assert.equal(await view.locator('[data-cell=A1]').innerText(), 'XB-1020')
    } else if (file.kind === 'json') {
      await host.locator('.json-node').filter({ hasText: '订单号' }).waitFor()
      assert(await view.isEditable())
      continue
    } else {
      assert(await view.locator('[data-md-field="0"]').isEditable())
      assert.equal(await view.locator('[data-md-field="0"]').innerText(), '订单交付说明')
    }
    assert(!await content(primary).isVisible())
    await host.getByTestId(file.kind + '-source').click()
    await content(primary).waitFor()
    assert(await content(primary).isEditable())
    assert.equal(await content(primary).inputValue(), file.text)
    if (file.kind === 'diagram') await host.getByRole('button', { name: '返回画布' }).click()
    else await host.getByTestId(file.kind + '-visual').click()
    await view.waitFor()
    await expectActive(primary, file.path, file.text, false)
  }
  pass('Four mixed tabs open in their native views and return from source without edits')
}

async function layout() {
  const cdp = await primary.context().newCDPSession(primary)
  try {
    for (const [width, height, deviceScaleFactor] of [
      [1024, 720, 1], [1280, 800, 1], [1440, 900, 1], [1920, 1080, 1], [1024, 720, 2],
    ]) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile: false })
      await primary.waitForFunction(([w, h, d]) => innerWidth === w && innerHeight === h &&
        Math.abs(devicePixelRatio - d) < 0.001, [width, height, deviceScaleFactor])
      for (const sidebar of [false, true]) {
        if (sidebar) {
          await menu('view.tree')
          await primary.getByTestId('tree').waitFor()
        }
        for (const [i, file] of files.entries()) {
          const view = await choose(i)
          const bounds = await view.evaluate(el => {
            const r = el.getBoundingClientRect()
            const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
            return { x: r.x, y: r.y, width: r.width, height: r.height, reachable: el.contains(hit),
              fits: document.documentElement.scrollWidth <= innerWidth &&
                document.documentElement.scrollHeight <= innerHeight }
          })
          report.layouts.push({ width, height, deviceScaleFactor, sidebar, kind: file.kind, bounds })
          assert(bounds.fits && bounds.reachable && bounds.width >= 560 && bounds.height > 0 &&
            bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= width + 1 &&
            bounds.y + bounds.height <= height + 1, JSON.stringify(report.layouts.at(-1)))
          if (width === 1280 && !sidebar) await screenshot(primary, 'mixed-' + file.kind)
          if (width === 1024 && deviceScaleFactor === 1 && sidebar && file.kind === 'json')
            await screenshot(primary, 'narrow-tree')
        }
        if (sidebar) {
          await menu('view.tree')
          await primary.getByTestId('tree').waitFor({ state: 'hidden' })
        }
      }
    }
  } finally {
    await cdp.send('Emulation.clearDeviceMetricsOverride')
    await cdp.detach()
  }
  pass('TC-U01 visual canvas, grid, JSON and Markdown bounds and hit testing with sidebar on/off at 1x and 2x')
}

async function scope() {
  const changed = []
  const page = primary
  const host = editor(page)
  const canvas = await choose(0, original[0], true)
  await canvas.locator('[data-ink] [data-node=wait]').click()
  await page.keyboard.press('Delete')
  await canvas.locator('[data-ink] [data-node=wait]').waitFor({ state: 'detached' })
  changed[0] = await content(page).inputValue()
  assert.equal(JSON.parse(changed[0]).pages[0].nodes.length, 4)
  await expectActive(page, paths[0], changed[0], true)

  const grid = await choose(1, original[1], true)
  await grid.locator('[data-cell=A1]').click()
  await page.keyboard.press('F2')
  const field = host.getByTestId('table-cell-editor')
  await field.fill('取消草稿')
  await field.press('Escape')
  await expectActive(page, paths[1], original[1], false)
  await grid.locator('[data-cell=A1]').dblclick()
  await field.fill('XB-2000')
  await field.press('Tab')
  await grid.locator('[data-cell=B1][data-current=true]').waitFor()
  changed[1] = await content(page).inputValue()
  assert.equal(JSON.parse(changed[1]).rows[0].cells.c0, 'XB-2000')
  await expectActive(page, paths[1], changed[1], true)

  const json = await choose(2, original[2], true)
  await json.focus()
  await page.keyboard.press(modifier + '/')
  await host.getByRole('button', { name: '另存为 JSONC' }).waitFor()
  await page.keyboard.press('Escape')
  await expectActive(page, paths[2], original[2], false)
  await host.getByRole('button', { name: '压缩', exact: true }).click()
  changed[2] = JSON.stringify(data)
  await expectActive(page, paths[2], changed[2], true)

  const md = await choose(3, original[3], true)
  await md.getByRole('checkbox', { name: '任务 核对装箱单' }).click()
  changed[3] = markdown.replace('[ ] 核对装箱单', '[x] 核对装箱单')
  await expectActive(page, paths[3], changed[3], true)
  assert.equal(await page.locator('.tab .dirty').count(), 4)
  for (const i of [1, 3, 0, 2]) {
    await choose(i, changed[i], true)
    await menu('edit.undo')
    await expectActive(page, paths[i], original[i], false)
    await menu('edit.redo')
    await expectActive(page, paths[i], changed[i], true)
    await menu('edit.undo')
    await expectActive(page, paths[i], original[i], false)
  }
  assert.equal(await page.locator('.tab .dirty').count(), 0)
  assert.deepEqual(await Promise.all(paths.map(path => readFile(path, 'utf8'))), original)
  pass('Numeric tab shortcuts, scoped Delete, F2, Escape, Tab, comment command and four independent undo/redo stacks')
}

async function windows() {
  const dirty = pretty({ ...data, 状态: '待复核' })
  await content(primary).fill(dirty)
  await expectActive(primary, paths[2], dirty, true)
  await choose(1)
  const [child] = await Promise.all([app.waitForEvent('window', { timeout: 12000 }), menu('file.window')])
  secondary = child
  secondaryId = await observe(secondary)
  assert.notEqual(primaryId, secondaryId)
  assert.equal(app.windows().length, 2)
  await secondary.locator('main.welcome').waitFor()
  assert.deepEqual(await tabPaths(secondary), [])
  await menu('file.new.json', secondaryId)
  await content(secondary).waitFor()
  assert.equal(await content(secondary).inputValue(), '{}')
  const saved = pretty({ 订单号: 'XB-1020', 窗口: '交付确认', 已签收: true })
  await content(secondary).fill(saved)
  await menu('file.save', secondaryId)
  await expectActive(secondary, otherFile, saved, false)
  assert.equal(await readFile(otherFile, 'utf8'), saved)
  assert(!primary.isClosed())
  assert.deepEqual(await tabPaths(primary), paths)
  await expectActive(primary, paths[1], original[1], false)
  await screenshot(secondary, 'second-window')
  pass('Native New Window starts empty and owns its own new JSON document and save dialog')

  // Do not focus the first window here. Opening the same file must do so itself.
  await menu('file.open', secondaryId)
  await expectFocus(primaryId)
  await expectActive(primary, paths[2], dirty, true)
  await expectActive(secondary, otherFile, saved, false)
  assert.deepEqual(await tabPaths(primary), paths)
  assert.deepEqual(await tabPaths(secondary), [otherFile])
  assert.equal(await readFile(paths[2], 'utf8'), original[2])
  assert.equal(await primary.locator('main.editor').count(), 4)
  assert.equal(await secondary.locator('main.editor').count(), 1)
  await screenshot(primary, 'owner')
  pass('Second-window Open focuses the existing owner and preserves its single unsaved buffer')

  await app.evaluate(({ BrowserWindow }, id) => BrowserWindow.fromId(id).focus(), secondaryId)
  await expectFocus(secondaryId)
  await Promise.all([
    secondary.waitForEvent('close', { timeout: 10000 }),
    app.evaluate(({ BrowserWindow }, id) => BrowserWindow.fromId(id).close(), secondaryId),
  ])
  assert(!primary.isClosed())
  await app.evaluate(({ BrowserWindow }, id) => BrowserWindow.fromId(id).focus(), primaryId)
  await expectFocus(primaryId)
  assert.equal(app.windows().length, 1)
  await expectActive(primary, paths[2], dirty, true)
  const updated = pretty({ ...data, 状态: '已发货' })
  await content(primary).fill(updated)
  await menu('file.save')
  await expectActive(primary, paths[2], updated, false)
  assert.deepEqual(await Promise.all(paths.map(path => readFile(path, 'utf8'))),
    original.map((value, i) => i === 2 ? updated : value))
  assert.equal(await readFile(otherFile, 'utf8'), saved)
  report.dialogs = await app.evaluate(() => globalThis.r1Dialogs)
  assert.deepEqual(report.dialogs, [['save', secondaryId], ['open', secondaryId]])
  pass('Closing the second native window leaves first-window editing and saving functional')
}

try {
  await start()
  await verifyEditors()
  await layout()
  await scope()
  await windows()
  assert.deepEqual(report.errors, [])
  report.result = 'passed'
} catch (error) {
  report.result = 'failed'
  report.errors.push(String(error.stack || error))
  console.error(error)
  for (const [name, page] of [['primary', primary], ['secondary', secondary]]) {
    if (page && !page.isClosed())
      await page.screenshot({ path: 'reports/r1-failed-' + name + '.png', timeout: 2500, scale: 'css' }).catch(() => {})
  }
  process.exitCode = 1
} finally {
  await writeFile('reports/r1-' + platform + '.json', pretty(report) + '\n')
  if (app) {
    await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1 }) }).catch(() => {})
    await app.close()
  }
  if (dirname(root) === resolve(tmpdir()) && /^xb-r1-[a-z0-9]+$/i.test(basename(root)))
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
}
