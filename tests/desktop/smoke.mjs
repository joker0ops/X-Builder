import { _electron as electron } from 'playwright-core'
import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir, release } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'

const platform = process.platform
const root = resolve('release')
const mac = platform === 'darwin'
const platformPath = mac
  ? ['mac-arm64','mac','mac-universal'].map(d => join(root, d, 'X-Builder.app/Contents/MacOS/X-Builder')).find(existsSync)
  : platform === 'win32' ? join(root, 'win-unpacked/X-Builder.exe') : join(root, 'linux-unpacked/x-builder')
const executablePath = process.env.XB_TEST_APP || platformPath
assert(executablePath && existsSync(executablePath), 'Run npm run pack before the desktop smoke test')
const folder = await mkdtemp(join(tmpdir(), 'xb-smoke-'))
const profile = join(folder,'profile')
const docs = join(folder,'打开文件')
await mkdir(docs)
await mkdir('reports',{recursive:true})
const pathArg = '--user-data-dir=' + profile
const run = { date:new Date().toISOString(), os:platform, release:release(), arch:process.arch, checks:[], errors:[] }
const record = name => { run.checks.push(name); console.log('PASS',name) }
const one = join(docs,'订单 甲 📄.md')
const two = join(docs,'第二份.json')
const invalid = join(docs,'不可读.txt')
const text = '# 订单草稿\n\n本机离线打开\n\n<script>alert(1)</script>\n'
const json = '{\n  "orderId": "000012",\n  "quantity": 2\n}\n'
await writeFile(one,'\ufeff'+text)
await writeFile(two,json)
await writeFile(invalid,Buffer.from([0,1,2]))
const hashes = async () => Promise.all((await readdir(docs)).sort().map(async name =>
  [name,createHash('sha256').update(await readFile(join(docs,name))).digest('hex')]))
const baseline = await hashes()
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
delete env.NODE_OPTIONS
delete env.NODE_PATH
delete env.GITHUB_TOKEN
// Only synthetic test files and this throwaway app profile are used.
let app, page
async function launch(paths) {
  app = await electron.launch({ executablePath, args:[pathArg,...paths], cwd:folder, env,
    chromiumSandbox: true, timeout:25000 })
  page = await app.firstWindow({timeout:12000})
  page.setDefaultTimeout(6500)
  page.on('pageerror', e => run.errors.push(e.message))
  page.on('request', r => { if (/^https?:/.test(r.url())) run.errors.push(r.url()) })
  page.on('dialog', async d => { run.errors.push(d.type()); await d.dismiss() })
  await page.locator('.desk').waitFor()
}
async function stop() {
  if (!app) return
  await app.close()
  app = page = undefined
}
async function again(...paths) {
  const sub = spawn(executablePath, [pathArg,...paths], { cwd:docs, env, windowsHide:true, stdio:'ignore' })
  const code = await new Promise((ok,fail) => {
    const deadline = setTimeout(() => { sub.kill(); fail(Error('Secondary executable did not exit')) }, 12000)
    sub.once('exit',code => { clearTimeout(deadline); ok(code) })
    sub.once('error',fail)
  })
  assert.equal(code,0)
}
async function expectOpen(file, value, n) {
  await page.waitForFunction(({file,value,n}) =>
    document.querySelector('.path')?.textContent === file &&
    document.querySelector('[data-testid=content]')?.value === value &&
    document.querySelectorAll('[role=tab]').length === n &&
    document.querySelectorAll('[role=tab][aria-selected=true]').length === 1,
    {file,value,n},{timeout:8000})
}
try {
  await launch([])
  const info = await app.evaluate(({app, BrowserWindow, Menu})=>{
    const p = BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences()
    return { packaged:app.isPackaged, version:app.getVersion(), runtime:process.versions.electron,
      profile:app.getPath('userData'), source:app.getAppPath(),
      sandbox:p.sandbox, isolated:p.contextIsolation, nodeIntegration:p.nodeIntegration,
      menu:['file.open','file.close'].map(id => Menu.getApplicationMenu()?.getMenuItemById(id)?.accelerator) }
  })
  assert.equal(info.packaged,true)
  assert.equal(resolve(info.profile),resolve(profile))
  assert.equal(info.sandbox,true)
  assert.equal(info.isolated,true)
  assert.equal(info.nodeIntegration,false)
  assert.equal(info.menu.length,2)
  assert(info.menu.every(Boolean))
  run.appVersion = info.version
  run.electron = info.runtime
  run.appAsarSHA256 = createHash('sha256').update(await readFile(info.source)).digest('hex')
  assert.deepEqual(await page.evaluate(()=>[typeof window.process,typeof window.require,Object.keys(window.desktop).sort()]),
    ['undefined','undefined',['activate','agent','close','copyText','createDocument','dismiss','edit','exportCopy','exportFile','find','image','locate','newText','open','previewImage','project','recover','reference','renameDocument','reopen','reorder','resolve','save','schema','subscribe','tabMenu','view']])
  assert.equal(page.url(),'xb://desktop/index.html')
  assert.deepEqual((await page.locator('[data-open]').evaluateAll(buttons => buttons.map(b=>b.dataset.open))).sort(),
    ['any','diagram','json','markdown','table'])
  await page.screenshot({path:'reports/welcome.png'})
  await stop()
  record('TC-C01 packaged offline start and exit, native menus, sandbox, isolated bridge and four file entries')
  await launch([one])
  await expectOpen(one,text,1)
  assert.equal(await page.locator('footer').innerText().then(s=>s.includes('UTF-8 BOM')),true)
  record('TC-C02 cold launch with UTF-8 BOM, Unicode path and inert document markup')
  await again(two)
  await expectOpen(two,json,2)
  await again(basename(one))
  await expectOpen(one,text,2)
  assert.equal(app.windows().length,1)
  await page.screenshot({path:'reports/document.png'})
  record('TC-C02 real secondary processes, CWD resolution, second file and duplicate focus')
  await again(invalid)
  await page.getByRole('alert').waitFor()
  await expectOpen(one,text,2)
  await page.getByRole('alert').getByRole('button').click()
  await page.getByRole('alert').waitFor({state:'hidden'})
  record('TC-C02 binary rejection does not remove previous document')
  // Simulate only the OS response. The actual menu, bridge and cancellation
  // path run unchanged. No test API is shipped in the application.
  await app.evaluate(({dialog}) => {
    globalThis.testFilters = []
    dialog.showOpenDialog = async (_owner,options)=>{
      globalThis.testFilters.push(options.filters[0].extensions)
      return {canceled:true,filePaths:[]}
    }
  })
  await page.locator('[data-open=any]').click()
  await page.waitForTimeout(180)
  assert.equal(await app.evaluate(()=>globalThis.testFilters.length),1)
  await expectOpen(one,text,2)
  await app.evaluate(({Menu})=> Menu.getApplicationMenu().getMenuItemById('file.close').click())
  await expectOpen(two,json,1)
  await app.evaluate(({Menu})=> Menu.getApplicationMenu().getMenuItemById('file.close').click())
  await page.locator('[data-open=diagram]').waitFor()
  for(const kind of ['diagram','markdown','json','table']){
    await page.locator('[data-open='+kind+']').click()
    await page.waitForTimeout(120)
  }
  assert.deepEqual(await app.evaluate(()=>globalThis.testFilters.slice(1)),[
    ['xdiagram'],['md','markdown'],['json','jsonc'],['xtable','csv','tsv']])
  record('TC-C02 native menu actions and picker filters, simulated cancel leaves tabs untouched')
  if(mac) {
    await app.evaluate(({app}, path)=>app.emit('open-file',{preventDefault(){}},path),two)
    await expectOpen(two,json,1)
    record('macOS open-file event simulation')
  }
  await stop()
  assert.deepEqual(await hashes(),baseline)
  assert(!existsSync(join(folder,'.xbuilder')))
  assert.deepEqual(run.errors,[])
  record('Files unchanged, no project metadata or renderer errors')
  run.result='passed'
} catch(e) {
  run.result='failed'
  run.errors.push(String(e.stack||e))
  console.error(e)
  if (page && !page.isClosed()) await page.screenshot({path:'reports/failed.png',timeout:2500}).catch(()=>{})
  process.exitCode=1
} finally {
  await writeFile('reports/w01-'+platform+'.json',JSON.stringify(run,null,2)+'\n')
  await stop()
  if (dirname(folder)===resolve(tmpdir()) && /^xb-smoke-[A-Za-z0-9]+$/.test(basename(folder)))
    await rm(folder,{recursive:true,force:true,maxRetries:5,retryDelay:200})
}
