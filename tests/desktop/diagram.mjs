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
const root = await mkdtemp(join(tmpdir(), 'xb-diagram-'))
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

const model=async()=>JSON.parse(await content().inputValue())
const node=i=>page.locator('[data-ink] [data-node]').nth(i)
const button=name=>page.locator('.dg-app').getByRole('button',{name,exact:true})
const choose=async(name,action)=>{
  await button(name).click()
  await page.locator('.dg-popup').getByText(action,{exact:true}).click()
}
const pick=filePath=>app.evaluate(({dialog},filePath)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath})},filePath)
async function waitFile(path){
  for(let i=0;i<80&&!existsSync(path);i++)await new Promise(r=>setTimeout(r,50))
  return readFile(path)
}
const point=async locator=>{
  const b=await locator.boundingBox()
  return {x:b.x+b.width/2,y:b.y+b.height/2}
}
async function drag(a,b,button='left'){
  const m=page.mouse
  await m.move(a.x,a.y)
  await m.down({button})
  await m.move(b.x,b.y,{steps:6})
  await m.up({button})
}
async function count(n,edges){
  await page.waitForFunction(([n,edges])=>document.querySelectorAll('[data-ink] [data-node]').length===n&&
    document.querySelectorAll('[data-ink] [data-edge]').length===edges,[n,edges])
}
try{
  const file=join(root,'交付流程.xdiagram'),out=join(root,'全图.svg'),bitmap=join(root,'选区.png')
  await launch('profile')
  await page.locator('[data-new=diagram]').click()
  const surface=page.getByTestId('canvas')
  await surface.waitFor()
  assert.deepEqual(await page.locator('.dg-menu>button').allTextContents(),['文件','编辑','选择','插入','画布','排列'])
  for(const label of ['文件','编辑','选择','插入','画布','排列']){
    await button(label).click()
    await page.locator('.dg-popup').waitFor()
    await page.keyboard.press('Escape')
  }
  const input=page.getByLabel('搜索图形')
  await input.fill('开始')
  await input.press('Enter')
  await count(1,0)
  await input.fill('')
  await page.locator('[data-shape=process]').click()
  await count(2,0)
  await page.locator('[data-shape=decision]').dragTo(surface,{targetPosition:{x:476,y:221}})
  await count(3,0)
  await node(1).dblclick()
  const inline=page.getByLabel('编辑图形文字')
  await inline.fill('处理订单')
  await inline.press('Enter')
  await page.getByText('处理订单',{exact:true}).waitFor()
  const label=page.locator('.dg-props').getByLabel('文字',{exact:true})
  await label.fill('审核订单')
  await label.press('Enter')
  await page.getByText('审核订单',{exact:true}).waitFor()
  await button('加粗').click()
  await page.locator('[data-ink] text[font-weight="700"]').waitFor()
  pass('TC-G01 six menus, search, click and drag creation, labels and style')
  for(let i=0;i<2;i++){
    await node(i).click()
    await drag(await point(page.locator('[data-port=right]').first()),await point(node(i+1)))
    await count(3,i+1)
  }
  const before=await model()
  const start=await point(node(1))
  await drag(start,{x:start.x+14,y:start.y+85})
  const moved=await model()
  assert.notEqual(moved.pages[0].nodes[1].y,before.pages[0].nodes[1].y)
  assert.deepEqual(moved.pages[0].edges,before.pages[0].edges)
  const resize=await point(page.locator('[data-size=resize]').first())
  await drag(resize,{x:resize.x+24,y:resize.y+15})
  assert((await model()).pages[0].nodes[1].w>moved.pages[0].nodes[1].w)
  const after=await model()
  await page.keyboard.press('Delete')
  await count(2,0)
  await menu('edit.undo')
  await count(3,2)
  assert.deepEqual(await model(),after)
  const center=await page.locator('[data-ink] polyline').first().evaluate(el=>{
    const p=el.getPointAtLength(el.getTotalLength()/2).matrixTransform(el.getScreenCTM())
    return {x:p.x,y:p.y}
  })
  await page.mouse.click(center.x,center.y)
  await drag(await point(page.locator('[data-side=to]')),await point(node(2)))
  assert.equal((await model()).pages[0].edges[0].to.node,after.pages[0].nodes[2].id)
  await menu('edit.undo')
  await page.waitForFunction(s=>document.querySelector('[data-testid=content]').value===s,JSON.stringify(after,null,2))
  pass('TC-G02 port drag, move, resize, cascade delete, undo and reconnect')
  const area=await surface.boundingBox(),a={x:area.x+200,y:area.y+area.height-75}
  const camera=()=>page.locator('[data-camera]').getAttribute('transform')
  for(const scale of [1,1.2]){
    if(scale!==1)await button('放大').click()
    for(const dx of [0,4,5,12]){
      const prev=await camera()
      await drag(a,{x:a.x+dx,y:a.y},'right')
      assert.equal(await page.getByTestId('diagram-context').isVisible(),dx<5)
      assert.equal(await camera()===prev,dx<5)
      await page.keyboard.press('Escape')
    }
  }
  for(const b of ['middle','left']){
    if(b==='left')await page.keyboard.down('Space')
    const prev=await camera()
    await drag(a,{x:a.x+20,y:a.y},b)
    assert.notEqual(await camera(),prev)
    if(b==='left')await page.keyboard.up('Space')
  }
  await button('适应内容').click()
  const p=await point(node(0))
  await page.mouse.move(p.x,p.y)
  await page.mouse.down()
  await page.mouse.move(p.x+55,p.y+44)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  assert.deepEqual(await model(),after)
  pass('TC-G03 right-button 0/4/5/12 pixels, two zooms, space and middle panning, Escape')
  await node(0).click()
  await node(1).click({modifiers:['Shift']})
  await choose('排列','组合')
  assert((await model()).pages[0].nodes[0].group)
  await choose('排列','取消组合')
  assert(!(await model()).pages[0].nodes[0].group)
  await choose('编辑','复制')
  await page.locator('.dg-pages button[title]').click()
  await count(0,0)
  await choose('编辑','粘贴')
  await count(2,1)
  const second=(await model()).pages[1]
  assert.notEqual(second.nodes[0].id,after.pages[0].nodes[0].id)
  await menu('edit.undo')
  await count(0,0)
  await menu('edit.redo')
  await count(2,1)
  await button('页面 1').click()
  await count(3,2)
  pass('TC-G04 Shift, group and ungroup, cross-page paste with internal edges, undo and redo')
  await node(1).click()
  await page.locator('[title^="格式刷"]').click()
  await node(2).click()
  assert.equal((await model()).pages[0].nodes[2].style.bold,true)
  assert.equal((await model()).pages[0].nodes[2].text,'判断')
  await menu('edit.undo')
  await page.waitForFunction(()=>!JSON.parse(document.querySelector('[data-testid=content]').value).pages[0].nodes[2].style.bold)
  pass('TC-G05 one-shot format painter leaves text unchanged')
  await node(0).click()
  await pick(out)
  await choose('文件','导出 SVG')
  const xml=(await waitFile(out)).toString()
  assert(xml.includes('审核订单')&&!/data-(ink|node|port|edge|handle)|<script/.test(xml))
  await pick(bitmap)
  await choose('文件','导出选区 PNG')
  const bytes=await waitFile(bitmap)
  assert.equal(bytes.toString('hex',0,8),'89504e470d0a1a0a')
  assert.equal(bytes.readUInt32BE(16),200)
  await button('预览').click()
  assert.equal(await page.locator('[data-port]').count(),0)
  await button('退出预览').click()
  await pick(file)
  await menu('file.save')
  const saved=JSON.parse((await waitFile(file)).toString())
  assert.deepEqual(saved,await model())
  await page.screenshot({path:'reports/diagram.png',scale:'css'})
  await stop()
  await launch('profile',[file])
  await count(3,2)
  assert.deepEqual(await model(),saved)
  pass('TC-G06 clean preview, whole-page SVG, selected PNG and native reopen')
  const picture=join(root,'标记.png'),imageSvg=join(root,'图片.svg')
  await writeFile(picture,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64'))
  await app.evaluate(({dialog},path)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[path]})},picture)
  await button('插入图片').click()
  await count(4,2)
  await pick(imageSvg)
  await choose('文件','导出选区 SVG')
  const imageXml=(await waitFile(imageSvg)).toString()
  assert(imageXml.includes('data:image/png;base64,')&&!imageXml.includes('审核订单'))
  const width=page.locator('.dg-geo').getByLabel('宽')
  await width.fill('20000')
  await width.press('Enter')
  await choose('文件','导出 PNG')
  await page.getByText('缩小后导出',{exact:true}).waitFor()
  await button('取消').click()
  assert.deepEqual(JSON.parse(await readFile(file,'utf8')),saved)
  await menu('edit.undo')
  await page.waitForFunction(()=>JSON.parse(document.querySelector('[data-testid=content]').value).pages[0].nodes.at(-1).w===180)
  await menu('edit.undo')
  await count(3,2)
  pass('TC-G06 embedded image selection, oversized PNG fallback and recovery')
  await node(0).click()
  await node(1).click({modifiers:['Shift']})
  await page.locator('.dg-tools').getByText(/填充.*多种值/).waitFor()
  await page.locator('.dg-tools select').selectOption('18')
  const pair=(await model()).pages[0].nodes.slice(0,2)
  assert.equal(pair[1].style.size,18)
  assert.equal(pair[0].style.fill,saved.pages[0].nodes[0].style.fill)
  assert.equal(pair[1].style.fill,saved.pages[0].nodes[1].style.fill)
  await choose('排列','锁定')
  const locked=await model()
  const lockPoint=await point(node(0))
  await drag(lockPoint,{x:lockPoint.x+36,y:lockPoint.y+18})
  assert.deepEqual(await model(),locked)
  pass('TC-G04/G05 lock prevents movement, mixed size preserves both fills')
  assert.deepEqual(report.errors,[])
  report.result='passed'
}catch(e){
  console.error(e)
  report.result='failed'
  report.errors.push(String(e.stack||e))
  if(page&&!page.isClosed())await page.screenshot({path:'reports/diagram-failed.png',scale:'css',timeout:2000}).catch(()=>{})
  process.exitCode=1
}finally{
  await writeFile('reports/w04-'+platform+'.json',JSON.stringify(report,null,2)+'\n')
  await stop()
  if(dirname(root)===resolve(tmpdir())&&/^xb-diagram-[a-z0-9]+$/i.test(basename(root)))
    await rm(root,{recursive:true,force:true,maxRetries:8,retryDelay:300})
}
