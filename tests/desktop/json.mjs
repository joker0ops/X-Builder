import { _electron as electron } from 'playwright-core'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { release, tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'

const platform = process.platform
const modifier = platform === 'darwin' ? 'Meta+' : 'Control+'
const executablePath = process.env.XB_TEST_APP || [
  'win-unpacked/X-Builder.exe', 'linux-unpacked/x-builder',
  ...['mac-arm64', 'mac', 'mac-universal'].map(x => x + '/X-Builder.app/Contents/MacOS/X-Builder'),
].map(x => resolve('release', x)).find(existsSync)
assert(executablePath && existsSync(executablePath), 'Run npm run pack before the JSON test')
const env = { ...process.env }
for (const name of ['ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS', 'NODE_PATH', 'GITHUB_TOKEN']) delete env[name]
await mkdir('reports', { recursive: true })
const root = await mkdtemp(join(tmpdir(), 'xb-json-'))
const report = {
  date: new Date().toISOString(), os: platform, release: release(), arch: process.arch,
  checks: [], errors: [], layouts: [],
}
const pass = label => { report.checks.push(label); console.log('PASS', label) }
let app, page
const profile = join(root, 'profile')
const strict = join(root, '原始.json')
const annotated = join(root, '带注释.jsonc')
const original = '{"url":"https://example.test/path"}'
const editor = () => page.locator('main:not([hidden]) .json-editor')
const content = () => page.getByTestId('content')
const button = name => editor().getByRole('button', { name, exact: true })
const select = (start, end = start) => content().evaluate((el, [a,b]) => {
  el.focus()
  el.setSelectionRange(a, b)
}, [start, end])
const expectPosition = (start, end = start) => page.waitForFunction(([a,b]) => {
  const el = document.querySelector('[data-testid=content]')
  return el.selectionStart === a && el.selectionEnd === b
}, [start, end])
const expectText = (value, dirty) => page.waitForFunction(([text, flagged]) =>
  document.querySelector('[data-testid=content]')?.value === text &&
    (flagged === null || !!document.querySelector('[role=tab][aria-selected=true] .dirty') === flagged),
  [value, dirty ?? null])
const error = () => editor().locator('.json-diagnostic')
const menu = id => app.evaluate(({ Menu }, id) => {
  const item = Menu.getApplicationMenu()?.getMenuItemById(id)
  if (!item?.enabled) throw Error('Missing or disabled menu item ' + id)
  item.click()
}, id)
async function launch() {
  await writeFile(strict, original)
  app = await electron.launch({
    executablePath, args: ['--user-data-dir=' + profile, strict], cwd: root,
    env, chromiumSandbox: true, timeout: 25000,
  })
  page = await app.firstWindow({ timeout: 12000 })
  page.setDefaultTimeout(8000)
  page.on('pageerror', e => report.errors.push(e.message))
  page.on('request', req => { if (/^https?:/.test(req.url())) report.errors.push(req.url()) })
  page.on('dialog', async dialog => { report.errors.push(dialog.type()); await dialog.dismiss() })
  const info = await app.evaluate(({ app, dialog, clipboard }, filePath) => {
    // Substitute the native picker and OS clipboard only. Exercise the IPC and save pipeline.
    globalThis.jsonCopies = []
    globalThis.jsonPrompts = []
    clipboard.writeText = value => { globalThis.jsonCopies.push(value) }
    dialog.showSaveDialog = async () => ({ filePath, canceled: false })
    dialog.showMessageBox = async (_, options) => {
      if (options.type === 'question') return { response: 1 }
      globalThis.jsonPrompts.push({ message: options.message, buttons: options.buttons, defaultId: options.defaultId })
      return { response: globalThis.jsonPrompts.length === 1 ? 0 : 1 }
    }
    return { packaged: app.isPackaged, profile: app.getPath('userData'), source: app.getAppPath(),
      version: app.getVersion(), electron: process.versions.electron }
  }, annotated)
  assert(info.packaged)
  assert.equal(resolve(info.profile), resolve(profile))
  report.version = info.version
  report.electron = info.electron
  report.appAsarSHA256 = createHash('sha256').update(await readFile(info.source)).digest('hex')
  await expectText(original, false)
}
async function comments() {
  await content().fill('[1,]')
  await error().filter({ hasText: '逗号' }).waitFor()
  await content().fill(original)
  await select(2)
  await page.keyboard.press(modifier + '/')
  await button('另存为 JSONC').waitFor()
  assert.equal(await content().inputValue(), original)
  await button('另存为 JSONC').click()
  await page.waitForFunction(file => document.querySelector('[role=tab][aria-selected=true]')?.title === file, annotated)
  assert.equal(await readFile(strict, 'utf8'), original)
  assert.equal(await readFile(annotated, 'utf8'), original)
  const mixed = '{\n  // 说明\n  "url":"https://a"\n}'
  const first = mixed.replace('  "url"', '  // "url"')
  const second = mixed.replace('// 说明', '说明')
  await content().fill(mixed)
  await select(2, mixed.indexOf('}'))
  await page.keyboard.press(modifier + '/')
  await expectText(first, true)
  await page.keyboard.press(modifier + '/')
  await expectText(second, true)
  await menu('edit.undo')
  await expectText(first)
  await menu('edit.undo')
  await expectText(mixed)
  await editor().locator('.json-highlight .json-line').waitFor()
  await content().fill('[1, /* end */]')
  await error().filter({ hasText: '逗号' }).waitFor()
  assert(await button('美化').isDisabled())
  pass('TC-J01 strict Save As JSONC, original preserved, mixed comments, undo twice, URL and trailing commas')
}
async function typing() {
  await content().fill('')
  await page.keyboard.type('{"a":[1')
  await expectText('{"a":[1]}')
  await page.keyboard.press('Tab')
  await expectPosition(8)
  await page.keyboard.type('}')
  await expectText('{"a":[1]}')
  await expectPosition(9)
  await content().fill('{"中文" 1}')
  await error().filter({ hasText: '第 1 行，第 7 列' }).click()
  await expectPosition(6, 7)
  assert.equal(await editor().locator('.json-node').count(), 0)
  await content().fill('{"中文":"内容')
  await error().filter({ hasText: '双引号' }).waitFor()
  const incomplete = '{"中文":"内容"'
  await content().fill(incomplete)
  await error().filter({ hasText: '括号' }).waitFor()
  await menu('file.save')
  await page.waitForFunction(() => !document.querySelector('[data-testid=save]').disabled &&
    document.querySelector('footer .unsaved')?.textContent.includes('未保存'))
  assert.equal(await readFile(annotated, 'utf8'), original)
  await menu('file.save')
  await expectText(incomplete, false)
  assert.equal(await readFile(annotated, 'utf8'), incomplete)
  const asks = await app.evaluate(() => globalThis.jsonPrompts)
  assert.equal(asks.length, 2)
  assert.deepEqual(asks[0].buttons, ['取消', '确认'])
  assert.equal(asks[0].defaultId, 0)
  assert.match(asks[0].message, /原文保存/)
  await select(incomplete.length)
  await page.keyboard.type('}')
  await editor().locator('.json-node').first().waitFor()
  pass('TC-J02 assisted typing and Tab, diagnostics and offsets, cancel then save incomplete source')
}
async function formatting() {
  const raw = '{ "n" :9007199254740993, "f": 1.2300, /*注*/ "e":1e-8 }'
  const compact = '{"n":9007199254740993,"f":1.2300,/*注*/"e":1e-8}'
  await content().fill(raw)
  await button('美化').click()
  const pretty = await content().inputValue()
  assert.match(pretty, /\n  "n": 9007199254740993,/)
  assert.match(pretty, /1\.2300,[\s\S]*\/\*注\*\/[\s\S]*"e": 1e-8/)
  await button('压缩').click()
  await expectText(compact)
  await menu('edit.undo')
  await expectText(pretty)
  await menu('edit.undo')
  await expectText(raw)
  await content().fill('{"a":1,"a":2,"a":3}')
  await error().nth(2).waitFor()
  assert.equal(await error().count(), 3)
  assert(await button('压缩').isDisabled())
  assert(await button('美化').isDisabled())
  await error().nth(1).click()
  await expectPosition(7, 10)
  pass('TC-J03 token precision, comments, compact and pretty as separate transactions, all duplicate locations')
}
async function navigation() {
  const raw = '{"a/b~c":[1],"":2}'
  await content().fill(raw)
  await button('展开 a/b~c').click()
  await editor().locator('.json-node').filter({ hasText: '[0]' }).click()
  await expectPosition(raw.indexOf('1'), raw.indexOf('1') + 1)
  await button('复制路径').click()
  await editor().getByText('已复制路径 /a~1b~0c/0', { exact: true }).waitFor()
  await editor().locator('.json-node').filter({ hasText: '""' }).click()
  await expectPosition(raw.indexOf('2'), raw.indexOf('2') + 1)
  await button('复制路径').click()
  await editor().getByText('已复制路径 /', { exact: true }).waitFor()
  await editor().locator('.json-trail').getByText('根', { exact: true }).click()
  await expectPosition(0, raw.length)
  await button('复制路径').click()
  await editor().getByText('已复制根路径（空字符串）').waitFor()
  assert.deepEqual(await app.evaluate(() => globalThis.jsonCopies), ['/a~1b~0c/0', '/', ''])
  await editor().locator('.json-node').filter({ hasText: '[0]' }).click()
  const reordered = raw.replace('[1]', '[3,1]')
  await content().fill(reordered)
  await button('回到原节点').click()
  await expectPosition(reordered.indexOf('1'), reordered.indexOf('1') + 1)
  await editor().locator('.json-node[aria-current=true]').filter({ hasText: '[1]' }).waitFor()
  await button('全部折叠').click()
  assert.equal(await editor().locator('.json-node').count(), 1)
  await button('全部展开').click()
  assert.equal(await editor().locator('.json-node').count(), 5)
  pass('TC-J04 escaped, empty and root JSON Pointers, breadcrumbs, fold and verify after reorder')
}
async function layout() {
  const cdp = await page.context().newCDPSession(page)
  for (const [width, height, deviceScaleFactor] of [[1280,800,1], [1024,720,2]]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile: false })
    await menu('view.tree')
    await page.getByTestId('tree').waitFor()
    const rect = await content().boundingBox()
    assert(rect && rect.width >= 560 && rect.height > 0 && rect.x + rect.width <= width + 1)
    report.layouts.push({ width, height, deviceScaleFactor, sourceWidth: rect.width })
    await menu('view.tree')
    await page.getByTestId('tree').waitFor({ state: 'hidden' })
  }
  await cdp.detach()
  await menu('view.theme')
  await page.locator('html[data-theme=dark]').waitFor()
  await page.screenshot({ path: 'reports/w06-dark.png' })
  pass('JSON structure + project tree layout at 1x and 2x; dark theme')
}
try {
  await launch()
  await comments()
  await typing()
  await formatting()
  await navigation()
  await layout()
  assert.equal(await readFile(strict, 'utf8'), original)
  assert.deepEqual(report.errors, [])
  report.result = 'passed'
} catch (error) {
  report.result = 'failed'
  report.errors.push(String(error.stack || error))
  console.error(error)
  if (page && !page.isClosed()) await page.screenshot({ path: 'reports/failure-w06.png', timeout: 2500 }).catch(() => {})
  process.exitCode = 1
} finally {
  await writeFile('reports/w06-' + platform + '.json', JSON.stringify(report, null, 2) + '\n')
  if (app) {
    await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1 }) }).catch(() => {})
    await app.close()
  }
  if (dirname(root) === resolve(tmpdir()) && /^xb-json-[a-z0-9]+$/i.test(basename(root)))
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
}
