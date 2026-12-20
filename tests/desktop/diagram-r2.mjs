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
const props=()=>page.locator('.dg-props')
const modal=()=>page.locator('.dg-modal')
const surface=()=>page.getByTestId('canvas')
const field=async(label,s,scope=props())=>{
  const control=scope.getByLabel(label,{exact:true})
  await control.fill(s)
  await control.press('Tab')
}
const obj=id=>page.locator('[data-ink] > [data-node='+JSON.stringify(id)+']')
const clickEdge=async(id)=>{
  const p=await page.locator('[data-edge='+JSON.stringify(id)+'] polyline').evaluate(el=>{
    const p=el.getPointAtLength(el.getTotalLength()*.55).matrixTransform(el.getScreenCTM())
    return {x:p.x,y:p.y}
  })
  await page.mouse.click(p.x,p.y)
}
const openPicker=path=>app.evaluate(({dialog},path)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[path]})},path)
const active=async()=>{const d=await model();return d.pages[await page.locator('.dg-pages button').evaluateAll(items=>items.findIndex(b=>b.getAttribute('aria-pressed')==='true'))]}
const save=async path=>{
  const d=await model()
  await pick(path)
  await menu('file.save')
  for(let i=0;i<100;i++){
    try{assert.deepEqual(JSON.parse(await readFile(path,'utf8')),d);return d}catch{await page.waitForTimeout(50)}
  }
  assert.fail('File did not match buffer')
}
try{
  const path=join(root,'示例 R&D 😃.xdiagram')
  await launch('profile')
  await page.locator('[data-new=diagram]').click()
  await surface().waitFor()
  await choose('插入','代码块')
  await field('代码内容','<script>window.unexpected=true</script>\nR&D')
  assert.equal(await page.evaluate(()=>window.unexpected),undefined)
  await choose('画布','水印设置')
  await modal().getByLabel('水印文字').fill('R&D')
  await button('应用设置').click()
  await choose('编辑','替换')
  await modal().getByLabel('查找内容').fill('R&D')
  await modal().getByLabel('替换为').fill('研发')
  await button('全部替换').click()
  assert((await active()).nodes[0].text.endsWith('研发'))
  await choose('画布','图层')
  await button('新增图层').click()
  await button('关闭面板').click()
  await props().getByLabel('所属图层').selectOption({label:'图层 2'})
  await choose('画布','图层')
  await modal().getByText('隐藏',{exact:true}).last().click()
  await count(0,0)
  await modal().getByText('显示',{exact:true}).click()
  await count(1,0)
  await button('关闭面板').click()
  const mark=join(root,'水印.svg')
  await pick(mark)
  await choose('文件','导出 SVG')
  const ink=(await waitFile(mark)).toString()
  assert(ink.includes('R&amp;D')&&ink.includes('&lt;script')&&!ink.includes('<script>'))
  await save(path)
  pass('TC-G07 inert code, replacement preview, layers, watermark escaping and native save')
  for(const k of ['process','decision','terminator'])await page.locator('[data-shape='+k+']').click()
  await button('适应内容').click()
  const objects=(await active()).nodes.slice(1)
  for(const [i,n] of objects.entries())await obj(n.id).click({modifiers:i?['Shift']:[]})
  await choose('排列','顶端对齐')
  assert((await active()).nodes.slice(1).every(n=>n.y===objects[2].y))
  await choose('排列','宽高匹配')
  assert((await active()).nodes.slice(1).every(n=>n.w===objects[2].w&&n.h===objects[2].h))
  await choose('选择','取消选择')
  pass('TC-G08 Shift order, anchored alignment and size matching')
  await choose('画布','关闭吸附')
  await choose('画布','显示跨线')
  assert.equal((await active()).crossings,true)
  await obj(objects[0].id).click()
  const box=await surface().boundingBox(),empty={x:box.x+30,y:box.y+box.height-42}
  const port=page.locator('[data-port=right]').first()
  await drag(await point(port),empty)
  await modal().getByText('取消',{exact:true}).click()
  assert.equal((await active()).edges.length,0)
  await drag(await point(port),empty)
  await button('保留自由端点').click()
  await button('添加折点').click()
  assert((await active()).edges[0].points.length)
  await button('自动路线').click()
  assert.deepEqual((await active()).edges[0].points,[])
  pass('TC-G09 blank-port cancel, free endpoint, manual bends and automatic reset')
  const kinds=['mind','org','flow','swimlane','usecase','class','sequence','state','ui']
  for(const kind of kinds){
    await choose('插入','添加模板页')
    await page.locator('[data-template='+kind+']').click()
    const p=await active()
    assert.equal(p.type,kind)
    const [a,b,c]=p.nodes
    if(kind==='mind'){
      await obj(a.id).click()
      await page.keyboard.press('Tab')
      assert.equal((await active()).nodes.length,p.nodes.length+1)
      await page.keyboard.press('Enter')
      assert.equal((await active()).nodes.length,p.nodes.length+2)
      await obj(a.id).click()
      await button('折叠分支').click()
      await count(1,0)
      await button('展开分支').click()
      await button('自动排布').click()
      await button('恢复位置').click()
    }
    if(kind==='org'){
      await obj(b.id).click()
      await props().getByLabel('更换上级').selectOption(c.id)
      const updated=(await active()).edges.find(edge=>edge.id===p.edges[0].id)
      assert.equal(updated.from.node,c.id)
      assert.equal(updated.to.node,b.id)
      await obj(a.id).click()
      await props().getByLabel('更换上级').selectOption(b.id)
      assert.deepEqual((await active()).edges.length,p.edges.length)
      await page.locator('.dg-message').getByText(/循环/).or(page.locator('.dg-message').filter({hasText:'循环'})).first().waitFor()
      await page.keyboard.press('Escape')
    }
    if(kind==='flow'){
      await obj(c.id).click()
      await field('责任人','审核主管')
      assert.equal((await active()).nodes[2].owner,'审核主管')
    }
    if(kind==='swimlane'){
      const frame=await obj(a.id).boundingBox()
      const at={x:frame.x+20,y:frame.y+12}
      await drag(at,{x:at.x+8,y:at.y+12})
      const moved=await active()
      assert.notEqual(moved.nodes[2].y,c.y)
      assert.equal(moved.nodes[2].lane,a.id)
    }
    if(kind==='usecase'){
      await clickEdge(p.edges[1].id)
      await props().getByLabel('关系类型').selectOption('extend')
      assert.equal((await active()).edges[1].relation,'extend')
    }
    if(kind==='class'){
      await obj(a.id).click()
      await field('属性','+ nickname: String')
      assert.equal((await active()).nodes[0].attributes,'+ nickname: String')
    }
    if(kind==='sequence'){
      await obj(a.id).click({position:{x:22,y:15}})
      await button('右移生命线').click()
      const moved=await active()
      assert.equal(moved.nodes[0].x,b.x)
      assert.deepEqual(moved.edges,p.edges)
    }
    if(kind==='state'){
      await clickEdge(p.edges[1].id)
      await field('守卫','已复核')
      assert.equal((await active()).edges[1].guard,'已复核')
    }
    if(kind==='ui'){
      await obj(c.id).click()
      await field('空状态','暂无借阅')
      assert.equal((await active()).nodes[2].states.empty,'暂无借阅')
      await button('预览').click()
      await obj(p.nodes[3].id).click()
      await page.locator('[data-ink]').getByText('返回搜索').waitFor()
      await page.locator('[data-ink]').getByText('返回搜索').click()
      await button('退出预览').click()
      assert.equal((await active()).id,p.id)
    }
    const sample=join(root,kind+'.svg')
    await pick(sample)
    await choose('文件','导出 SVG')
    const bytes=await waitFile(sample)
    assert(bytes.toString().includes('<svg')&&!bytes.toString().includes('data-handle'))
    await writeFile('reports/w08-'+kind+'-'+platform+'.svg',bytes)
    pass('TC-G10 '+kind+' specialized operation and SVG export')
  }
  await button('页面 1').click()
  const child=join(root,'子图.xdiagram'),loop=join(root,'回路.xdiagram')
  const blank={format:'x-builder.diagram',version:1,pages:[{id:'x',name:'示例',nodes:[],edges:[]}]}
  const referenced=(await model()).pages.find(p=>p.type==='flow')
  await writeFile(child,JSON.stringify({...blank,pages:[referenced]}))
  blank.pages[0].nodes.push({id:'b',kind:'subdiagram',x:0,y:0,w:160,h:60,src:basename(path)})
  await writeFile(loop,JSON.stringify(blank))
  const before=(await active()).nodes.length
  await openPicker(loop)
  await choose('插入','子图引用')
  await page.getByText(/检测到嵌入环/).first().waitFor()
  assert.equal((await active()).nodes.length,before)
  await openPicker(child)
  await choose('插入','子图引用')
  await page.waitForFunction(()=>JSON.parse(document.querySelector('[data-testid=content]').value).pages[0].nodes.at(-1).src==='子图.xdiagram')
  await page.locator('[data-ink] [data-node] svg').getByText('提交申请',{exact:true}).waitFor()
  const all=join(root,'全部页面.svg')
  await pick(all)
  await choose('文件','导出')
  await modal().getByText('所有页面 SVG',{exact:true}).click()
  const exported=(await waitFile(all)).toString()
  assert(exported.includes('返回搜索')&&exported.includes('R&amp;D')&&exported.includes('已复核'))
  assert(!exported.includes('data-handle')&&!exported.includes('<script>'))
  const saved=await save(path)
  await stop()
  await launch('profile',[path])
  await surface().waitFor()
  assert.deepEqual(await model(),saved)
  for(const kind of kinds){
    const p=saved.pages.find(x=>x.type===kind)
    await page.locator('.dg-pages').getByText(p.name,{exact:true}).click()
    await count(p.nodes.length,p.edges.length)
    assert.deepEqual(await active(),p)
    if(kind==='sequence')await page.screenshot({path:'reports/diagram-r2.png',scale:'css',mask:[page.locator('header .path')],maskColor:'#f5f7fb'})
  }
  pass('TC-G07 and TC-G10 cycle rejected, relative diagram inserted, nine saved templates reopened with stable IDs')
  assert.deepEqual(report.errors,[])
  report.result='passed'
}catch(e){
  console.error(e)
  report.result='failed'
  report.errors.push(String(e.stack||e))
  if(page&&!page.isClosed())await page.screenshot({path:'reports/diagram-r2-failed.png',scale:'css',timeout:2000}).catch(()=>{})
  process.exitCode=1
}finally{
  await writeFile('reports/w08-diagram-'+platform+'.json',JSON.stringify(report,null,2)+'\n')
  await stop()
  if(dirname(root)===resolve(tmpdir())&&/^xb-diagram-[a-z0-9]+$/i.test(basename(root)))
    await rm(root,{recursive:true,force:true,maxRetries:8,retryDelay:300})
}
