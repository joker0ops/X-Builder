import { _electron as electron } from 'playwright-core'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { release, tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'

const platform = process.platform
const executablePath = process.env.XB_TEST_APP || [
  'win-unpacked/X-Builder.exe', 'linux-unpacked/x-builder',
  ...['mac-arm64', 'mac', 'mac-universal'].map(x => x + '/X-Builder.app/Contents/MacOS/X-Builder'),
].map(x => resolve('release', x)).find(existsSync)
assert(executablePath && existsSync(executablePath), 'Run npm run pack before the workspace test')
await mkdir('reports', { recursive: true })
const root = await mkdtemp(join(tmpdir(), 'xb-workspace-'))
const env = { ...process.env }
for (const name of ['ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS', 'NODE_PATH', 'GITHUB_TOKEN']) delete env[name]
const report = {
  date: new Date().toISOString(), os: platform, release: release(), arch: process.arch,
  checks: [], layouts: [], errors: [],
}
const pass = label => { report.checks.push(label); console.log('PASS', label) }
let app, page
const content = () => page.getByTestId('content')
const tabs = () => page.getByRole('tab')
const order = () => tabs().evaluateAll(items => items.map(item => item.title))
const tab = path => page.locator('[role=tab][title=' + JSON.stringify(path) + ']')
const menu = id => app.evaluate(({ Menu }, id) => {
  const item = Menu.getApplicationMenu()?.getMenuItemById(id)
  if (!item?.enabled) throw Error('Missing or disabled menu item ' + id)
  item.click()
}, id)

async function launch(profileName, files = []) {
  const profile = join(root, profileName)
  app = await electron.launch({
    executablePath, args: ['--user-data-dir=' + profile, ...files], cwd: root,
    env, chromiumSandbox: true, timeout: 25000,
  })
  page = await app.firstWindow({ timeout: 12000 })
  page.setDefaultTimeout(8000)
  page.on('pageerror', error => report.errors.push(error.message))
  page.on('request', request => { if (/^https?:/.test(request.url())) report.errors.push(request.url()) })
  page.on('dialog', async dialog => { report.errors.push(dialog.type()); await dialog.dismiss() })
  const info = await app.evaluate(({ app, dialog }) => {
    // Only the OS confirmation is simulated. Closing runs the native window handler.
    globalThis.closePrompts = []
    dialog.showMessageBox = async (_owner, options) => {
      globalThis.closePrompts.push(options.message)
      return { response: 2 }
    }
    return { packaged: app.isPackaged, profile: app.getPath('userData'), source: app.getAppPath(),
      version: app.getVersion(), electron: process.versions.electron }
  })
  assert(info.packaged)
  assert.equal(resolve(info.profile), resolve(profile))
  report.version = info.version
  report.electron = info.electron
  report.appAsarSHA256 = createHash('sha256').update(await readFile(info.source)).digest('hex')
  await page.locator('.desk').waitFor()
}

async function stop() {
  if (!app) return
  await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1 }) }).catch(() => {})
  await app.close()
  app = page = undefined
}

async function active(path, count) {
  await page.waitForFunction(({ path, count }) => {
    const selected = document.querySelectorAll('[role=tab][aria-selected=true]')
    return selected.length === 1 && selected[0].title === path &&
      document.querySelectorAll('[role=tab]').length === count &&
      document.querySelectorAll('[data-testid=content]').length === 1
  }, { path, count })
}

async function select(path, count) {
  await tab(path).click()
  await active(path, count)
  await revealSource()
}

async function revealSource(){
  if(!await content().isVisible()){
    await page.locator('main.editor:not([hidden])').getByRole('button',{name:'源码',exact:true}).click()
    await content().waitFor()
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))))
  }
}

async function expectText(value, dirty) {
  await page.waitForFunction(({ value, dirty }) => {
    const current = document.querySelector('[role=tab][aria-selected=true]')
    return document.querySelector('[data-testid=content]')?.value === value &&
      (dirty === undefined || !!current?.querySelector('.dirty') === dirty)
  }, { value, dirty })
}

async function expectPosition(start, end, top) {
  await page.waitForFunction(({ start, end, top }) => {
    const view = document.querySelector('[data-testid=content]')
    return view?.selectionStart === start && view.selectionEnd === end &&
      (top === undefined || Math.abs(view.scrollTop - top) <= 1)
  }, { start, end, top })
}

async function historyTest(markdown, json) {
  await launch('history-profile', [markdown, json])
  await active(json, 2)
  const drafts = [
    { path: markdown, saved: '# 甲\n\n第一段\n\n第二段', changed: '# 甲\n\n第一段\n\n第二段abc', at: 3, insert: '\n\n第一段\n\n第二段' },
    { path: json, saved: '{"k":"乙xyz"}', changed: '{"k":"乙xyzabc"}', at: 7, insert: 'xyz' },
  ]
  for (const item of drafts) {
    await select(item.path, 2)
    await content().focus()
    await content().evaluate((e, at) => e.setSelectionRange(at, at), item.at)
    await page.keyboard.insertText(item.insert)
    await expectText(item.saved, true)
    await menu('file.save')
    await expectText(item.saved, false)
    await page.keyboard.type('abc')
    await expectText(item.changed, true)
    await content().evaluate(e => e.setSelectionRange(1, 3))
  }
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].close() })
  for(let i=0;i<80&&!await app.evaluate(()=>globalThis.closePrompts.length);i++)await page.waitForTimeout(25)
  assert.equal(await app.evaluate(() => globalThis.closePrompts.length), 1)
  await active(json, 2)
  await expectPosition(1, 3)
  for (const item of drafts) {
    await select(item.path, 2)
    await expectPosition(1, 3)
    await expectText(item.changed, true)
    await menu('edit.undo')
    await expectText(item.saved, false)
    await menu('edit.redo')
    await expectText(item.changed, true)
    await menu('edit.undo')
    await expectText(item.saved, false)
    assert.equal(await readFile(item.path, 'utf8'), item.saved)
  }
  await content().focus()
  await content().evaluate(e=>e.setSelectionRange(e.value.length,e.value.length))
  const sequence='abc0123456789xyz'.repeat(10)
  await page.keyboard.type(sequence)
  await expectText(drafts.at(-1).saved + sequence, true)
  await stop()
  pass('TC-F06 Markdown and JSON independent undo/redo, save boundaries, canceled native close and selection')
}

async function layoutTest(files) {
  await launch('layout-profile', files)
  await active(files.at(-1), files.length)
  // The renderer viewport is independent of the physical display on CI runners.
  const cdp = await page.context().newCDPSession(page)
  for (const [width, height, deviceScaleFactor] of [
    [1024, 720, 1], [1280, 800, 1], [1440, 900, 1], [1920, 1080, 1], [1024, 720, 2],
  ]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile: false })
    await page.waitForFunction(([w, h, d]) => innerWidth === w && innerHeight === h && Math.abs(devicePixelRatio - d) < 0.00001,
      [width, height, deviceScaleFactor])
    const widths = []
    for (const path of files) {
      await select(path, files.length)
      assert(await content().isEditable())
      const rect = await content().boundingBox()
      assert(rect && rect.width >= 560 && rect.height > 0 && rect.x + rect.width <= width + 1)
      widths.push(rect.width)
    }
    await menu('view.tree')
    const tree = page.getByTestId('tree')
    await tree.waitFor()
    assert.equal(await tree.locator('[aria-current=page]').getAttribute('title'), files.at(-1))
    const treeWidth = (await content().boundingBox()).width
    assert(treeWidth >= 560 && treeWidth < widths.at(-1))
    assert(await content().isEditable())
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
      document.documentElement.scrollHeight <= innerHeight))
    report.layouts.push({ width, height, deviceScaleFactor, widths, treeWidth })
    if (width === 1024 && deviceScaleFactor === 1) await writeFile('reports/w03-narrow.png', Buffer.from((await cdp.send('Page.captureScreenshot')).data, 'base64'))
    await menu('view.tree')
    await tree.waitFor({ state: 'hidden' })
    await page.waitForFunction(previous =>
      Math.abs(document.querySelector('[data-testid=content]').getBoundingClientRect().width - previous) < 0.01, widths.at(-1))
  }
  await cdp.detach()
  await stop()
  pass('TC-U01 four text adapters, tree and viewport bounds at four sizes and emulated 2x DPI')
}

async function workspaceTest(files, name) {
  await launch('session-profile', files)
  await active(files.at(-1), 20)
  assert.deepEqual(await order(), files)
  for (const path of files) {
    const label = await tab(path).innerText()
    assert(label.includes(name) && label.includes(basename(dirname(path))))
  }
  await tab(files[16]).scrollIntoViewIfNeeded()
  await tab(files[18]).dragTo(tab(files[16]))
  await page.waitForFunction(source => document.querySelectorAll('[role=tab]')[16]?.title === source, files[18])
  const moved = [...files]
  moved.splice(16, 0, ...moved.splice(18, 1))
  assert.deepEqual(await order(), moved)
  await menu('view.theme')
  await page.locator('html[data-theme=dark]').waitFor()
  await revealSource()
  const contrast = await content().evaluate(view => {
    const luminance = color => {
      const [r, g, b] = color.match(/\d+/g).map(channel => {
        const v = Number(channel) / 255
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const style = getComputedStyle(view)
    return (luminance(style.color) + 0.05) / (luminance(style.backgroundColor) + 0.05)
  })
  assert(contrast >= 4.5)
  report.darkEditorContrast = contrast
  await menu('view.quick')
  const palette = page.getByTestId('palette')
  await palette.waitFor()
  assert(await palette.evaluate(e => e === document.activeElement))
  await page.keyboard.type('case-03')
  await page.keyboard.press('Enter')
  await active(files[3], 20)
  await menu('view.search')
  const search = page.getByTestId('workspace-search')
  await search.waitFor()
  assert(await search.evaluate(e => e === document.activeElement))
  const keyword = '海棠树下'
  await page.keyboard.insertText(keyword)
  const hit = page.getByTestId('hit')
  await hit.first().waitFor()
  assert.equal(await hit.count(), 1)
  await hit.first().click()
  await active(files[9], 20)
  const offset = (await readFile(files[9], 'utf8')).indexOf(keyword)
  await expectPosition(offset, offset + keyword.length)
  await page.screenshot({ path: 'reports/w03-dark.png' })
  await page.keyboard.press(platform === 'darwin' ? 'Meta+1' : 'Control+1')
  await active(files[0], 20)
  await search.press('Enter')
  await active(files[9], 20)
  await expectPosition(offset, offset + keyword.length)
  await search.press('Escape')
  await search.waitFor({ state: 'hidden' })
  await menu('view.quick')
  await palette.press('Escape')
  await palette.waitFor({ state: 'hidden' })
  await active(files[9], 20)
  pass('TC-U03 twenty same-name long paths, drag order, keyboard quick open and full-text match selection')

  await menu('file.new')
  await page.waitForFunction(() => document.querySelectorAll('[role=tab]').length === 21 &&
    document.activeElement === document.querySelector('[data-testid=content]'))
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.imeSetComposition', { text: 'nihao', selectionStart: 5, selectionEnd: 5 })
  await cdp.send('Input.insertText', { text: '你好' })
  await expectText('你好', true)
  await menu('edit.find')
  const find = page.getByRole('textbox', { name: '查找文本' })
  await find.waitFor()
  assert(await find.evaluate(e => document.activeElement === e))
  await page.keyboard.insertText('好')
  await page.keyboard.press('Enter')
  await expectPosition(1, 2)
  await page.keyboard.press('Escape')
  await find.waitFor({ state: 'hidden' })
  assert(await content().evaluate(e => document.activeElement === e))
  await menu('edit.undo')
  await expectText('')
  await cdp.detach()
  await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1 }) })
  await menu('file.close')
  await page.waitForFunction(() => document.querySelectorAll('[role=tab]').length === 20)
  pass('TC-U02 dark editor contrast, keyboard focus, Escape, local find, emulated Chinese IME and close via menu')

  await select(files[3], 20)
  await content().evaluate(e => { e.setSelectionRange(1200, 1205); e.scrollTop = 960 })
  await expectPosition(1200, 1205, 960)
  await select(files[4], 20)
  await select(files[3], 20)
  await expectPosition(1200, 1205, 960)
  await menu('file.close')
  await page.waitForFunction(() => document.querySelectorAll('[role=tab]').length === 19)
  await menu('file.reopen')
  await active(files[3], 20)
  await expectPosition(1200, 1205, 960)
  const expected = await order()
  await stop()
  await launch('session-profile')
  await active(files[3], 20)
  await page.locator('html[data-theme=dark]').waitFor()
  assert.deepEqual(await order(), expected)
  await expectPosition(1200, 1205, 960)
  assert(await content().evaluate(e => e === document.activeElement))
  await stop()
  pass('TC-U03 tab position, viewport, recently closed tab and no-argument session restart with focus and theme')
}

try {
  const markdown = join(root, '甲.md'), json = join(root, '乙.json')
  const csv = join(root, '表格.csv'), diagram = join(root, '图形.xdiagram')
  await writeFile(markdown, '# 甲')
  await writeFile(json, '{"k":"乙"}')
  await writeFile(csv, 'id,value\n01,3\n')
  await writeFile(diagram, JSON.stringify({format:'x-builder.diagram',version:1,pages:[{id:'p',name:'页面',nodes:[],edges:[]}]}))
  await historyTest(markdown, json)
  await layoutTest([markdown, json, diagram, csv])
  const name = '同名长标题文档-订单与交付记录-工作台定位及恢复校验.md'
  const files = Array.from({ length: 20 }, (_, i) => join(root, 'case-' + String(i).padStart(2, '0'), name))
  const texts = files.map((_, i) => Array.from({ length: 180 }, (_, line) =>
    i === 9 && line === 95 ? '一处唯一命中 海棠树下' : '文档 ' + i + '　明细行 ' + line + '　保留原文及位置').join('\n'))
  for (const [i, file] of files.entries()) {
    await mkdir(dirname(file))
    await writeFile(file, texts[i])
  }
  await workspaceTest(files, name)
  assert.deepEqual(await Promise.all(files.map(file => readFile(file, 'utf8'))), texts)
  assert(!existsSync(join(root, '.xbuilder')))
  assert.deepEqual(report.errors, [])
  report.result = 'passed'
} catch (error) {
  report.result = 'failed'
  report.errors.push(String(error.stack || error))
  console.error(error)
  if (page && !page.isClosed()) console.log(await page.evaluate(()=>{
    const e=document.querySelector('[data-testid=content]')
    return {tab:document.querySelector('[aria-selected=true]')?.title,text:e?.value.slice(0,35),focus:document.activeElement?.outerHTML.slice(0,130),start:e?.selectionStart, end:e?.selectionEnd,top:e?.scrollTop,screen:[innerWidth,innerHeight,devicePixelRatio]}
  }))
  if (page && !page.isClosed()) await page.screenshot({ path: 'reports/failure-w03.png', timeout: 2500 }).catch(() => {})
  process.exitCode = 1
} finally {
  await writeFile('reports/w03-' + platform + '.json', JSON.stringify(report, null, 2) + '\n')
  await stop()
  if (dirname(root) === resolve(tmpdir()) && /^xb-workspace-[a-z0-9]+$/i.test(basename(root)))
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
}
