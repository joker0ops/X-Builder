import { _electron as electron } from 'playwright-core'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { release, tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'

const executablePath=process.env.XB_TEST_APP || [
  'win-unpacked/X-Builder.exe','linux-unpacked/x-builder',
  ...['mac-arm64','mac','mac-universal'].map(name=>name+'/X-Builder.app/Contents/MacOS/X-Builder'),
].map(name=>resolve('release',name)).find(existsSync)
assert(executablePath && existsSync(executablePath),'Pack the desktop application before running the Markdown test')
await mkdir('reports',{recursive:true})
const root=await mkdtemp(join(tmpdir(),'xb-markdown-'))
const path=join(root,'文档.md'), profile=join(root,'profile'), pic=join(root,'本地图.png')
const peer=join(root,'另一标签.md')
const initialPeer='# 另一标签\n原文'
const expected=[
  '# 同名','第一段','# 同名','- [ ] 任务 A','- [x] 任务 B',
  '| 列一 | 列二 |','| --- | --- |','| a\\|b | `a|b` |',
  '````js','```','<u>代码</u>','````','[^1]: footnote','$$','x+y','$$',
  '<script>window.__ran=true</script>','<img src="https://example.invalid/a.png" onerror=alert(1)>',
  '![远程](https://example.invalid/test.png)','![缺图](assets/missing.png)','尾段',
].join('\n')
const imageBytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')
const env={...process.env}
for(const key of ['ELECTRON_RUN_AS_NODE','NODE_OPTIONS','NODE_PATH','GITHUB_TOKEN'])delete env[key]
const report={date:new Date().toISOString(),os:process.platform,release:release(),arch:process.arch,checks:[],errors:[]}
const pass=label=>{report.checks.push(label);console.log('PASS',label)}
let app,page
const menu=id=>app.evaluate(({Menu},id)=>{
  const item=Menu.getApplicationMenu()?.getMenuItemById(id)
  if(!item?.enabled)throw Error('Menu disabled '+id)
  item.click()
},id)
const source=()=>page.getByTestId('content')
const mode=id=>page.getByTestId('markdown-'+id).click()
const item=id=>page.locator('[data-md-component="'+id+'"]')
const style=id=>page.locator('[data-md-style="'+id+'"]')
const field=i=>page.locator('.editor:not([hidden]) [data-md-field="'+i+'"]')
const value=()=>source().inputValue()
const expectText=text=>page.waitForFunction(text=>document.querySelector('[data-testid=content]')?.value===text,text)
const selectAll=async locator=>{
  await locator.evaluate(el=>{
    el.focus()
    const range=document.createRange()
    range.selectNodeContents(el)
    const selection=getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
  })
}
const clickButton=name=>page.getByRole('button',{name,exact:true}).click()
async function exerciseBuffers(){
  const modifier=process.platform==='darwin'?'Meta':'Control'
  const tab=file=>page.locator('[role=tab][title='+JSON.stringify(file)+']')
  async function checkPeer(expected){
    await expectText(expected)
    await page.waitForFunction(value=>document.querySelector('.editor:not([hidden]) [data-md-field="1"]')?.textContent===value,expected.split('\n')[1])
  }
  async function savePeer(bytes){
    await page.waitForFunction(()=>document.querySelector('.tab.current .dirty'))
    await menu('file.save')
    await page.waitForFunction(()=>!document.querySelector('.tab.current .dirty'))
    assert.equal(await readFile(peer,'utf8'),bytes)
  }
  // The first file was mounted inactive with no initial text.
  await expectText(expected)
  await tab(peer).click()
  await checkPeer(initialPeer)
  await field(1).click()
  await page.keyboard.press('End')
  const sequence='A0123456789bc'.repeat(5)
  await page.keyboard.type(sequence)
  const first=initialPeer+sequence
  await checkPeer(first)
  await page.evaluate(()=>{
    globalThis.mdHistory=[]
    window.addEventListener('xb-history',event=>globalThis.mdHistory.push(event.detail))
  })
  await page.keyboard.press(modifier+'+z')
  await checkPeer(first.slice(0,-1))
  await page.keyboard.press(modifier+'+Shift+z')
  await checkPeer(first)
  assert.deepEqual(await page.evaluate(()=>globalThis.mdHistory),[false,true])
  await mode('source')
  await page.keyboard.type('RAW')
  await mode('split')
  await mode('visual')
  await page.keyboard.type('end')
  const saved=first+'RAWend'
  await checkPeer(saved)
  await tab(path).click()
  await expectText(expected)
  await tab(peer).click()
  await checkPeer(saved)
  await savePeer(saved)
  await menu('file.close')
  await expectText(expected)
  await menu('file.reopen')
  await checkPeer(saved)
  // A new disk generation can have exactly the same normalized string.
  await writeFile(peer,'\ufeff'+saved.replaceAll('\n','\r\n'))
  await page.getByText('UTF-8 BOM',{exact:true}).waitFor()
  await field(1).click()
  await page.keyboard.press('End')
  await page.keyboard.type('123')
  await checkPeer(saved+'123')
  await savePeer('\ufeff'+(saved+'123').replaceAll('\n','\r\n'))
  const reloaded='# 磁盘版本\n外部修改'
  await writeFile(peer,reloaded)
  await checkPeer(reloaded)
  await field(1).click()
  await page.keyboard.press('End')
  await page.keyboard.type('final')
  await checkPeer(reloaded+'final')
  await savePeer(reloaded+'final')
  await menu('file.close')
  await expectText(expected)
  await tab(peer).waitFor({state:'detached'})
  assert.equal(await readFile(path,'utf8'),'\ufeff'+expected.replaceAll('\n','\r\n'))
  pass('TC-M01 initially inactive tab, rapid typing, single keyboard undo/redo, view and tab changes, save, reopen and disk reload')
}
try {
  await writeFile(path,'\ufeff'+expected.replaceAll('\n','\r\n'))
  await writeFile(peer,initialPeer)
  await writeFile(pic,imageBytes)
  await mkdir(join(root,'assets'))
  await writeFile(join(root,'assets','本地图.png'),imageBytes)
  app=await electron.launch({executablePath,args:['--user-data-dir='+profile,peer,path],cwd:root,env,chromiumSandbox:true,timeout:25000})
  page=await app.firstWindow({timeout:12000})
  page.setDefaultTimeout(8000)
  page.on('pageerror',e=>report.errors.push(e.message))
  page.on('request',r=>{if(/^https?:/.test(r.url()))report.errors.push(r.url())})
  page.on('dialog',async d=>{report.errors.push(d.message());await d.dismiss()})
  const info=await app.evaluate(({app,dialog},pic)=>{
    globalThis.mdPrompts=[]
    dialog.showOpenDialog=async()=>({canceled:false,filePaths:[pic]})
    dialog.showMessageBox=async(_owner,options)=>{
      globalThis.mdPrompts.push(options.detail)
      return {response:1}
    }
    return {packaged:app.isPackaged,profile:app.getPath('userData'),version:app.getVersion(),electron:process.versions.electron,source:app.getAppPath()}
  },pic)
  assert(info.packaged)
  assert.equal(resolve(info.profile),resolve(profile))
  report.version=info.version
  report.electron=info.electron
  report.appAsarSHA256=createHash('sha256').update(await readFile(info.source)).digest('hex')
  await exerciseBuffers()
  await field(0).waitFor()
  assert(await field(0).isEditable())
  assert(!await source().isVisible())
  const outline=page.locator('[data-md-outline]')
  assert.equal(await outline.count(),2)
  await outline.nth(1).click()
  assert.equal(await source().evaluate(el=>el.selectionStart),expected.lastIndexOf('# 同名')+2)
  await selectAll(field(2))
  await page.keyboard.insertText('新标题')
  const changed=expected.replace('第一段\n# 同名','第一段\n# 新标题')
  await expectText(changed)
  await selectAll(field(2))
  await style('strong').click()
  const bold=changed.replace('新标题','**新标题**')
  await expectText(bold)
  await mode('source')
  assert(await source().isVisible())
  await mode('split')
  await field(2).locator('strong').waitFor()
  assert(await source().isVisible())
  await mode('preview')
  assert.equal(await field(2).evaluate(e=>e.isContentEditable),false)
  await mode('visual')
  await menu('edit.undo')
  await expectText(changed)
  await page.waitForFunction(()=>!document.querySelector('[data-md-field="2"] strong'))
  pass('TC-M01 visual heading edits, duplicate outline anchors, view switching, single undo')
  await menu('file.save')
  await page.waitForFunction(()=>!document.querySelector('.tab.current .dirty'))
  assert.equal(await readFile(path,'utf8'),'\ufeff'+changed.replaceAll('\n','\r\n'))
  assert.equal(await page.evaluate(()=>window.__ran),undefined)
  await page.getByText('已阻止外部资源',{exact:false}).first().waitFor()
  await page.locator('[data-md-image="assets/missing.png"]').getByRole('button',{name:'修复引用'}).waitFor()
  pass('TC-M03 BOM, CRLF and protected source bytes, inert HTML and blocked remote resources')
  await page.getByRole('checkbox',{name:'任务 任务 A'}).click()
  const done=changed.replace('[ ] 任务 A','[x] 任务 A')
  await expectText(done)
  await selectAll(field(1))
  for(const id of ['em','s','u'])await style(id).click()
  const styled=done.replace('第一段','_~~<u>第一段</u>~~_')
  await expectText(styled)
  await clickButton('导出 Markdown 兼容副本')
  await page.locator('.md-dialog li u').waitFor()
  assert.equal(await page.locator('.md-dialog li').count(),1)
  await clickButton('取消')
  await clickButton('组件')
  const code=page.locator('.md-code .md-field').first()
  await selectAll(code)
  await style('strong').click()
  assert.equal(await value(),styled)
  await code.press('Escape')
  await expectText(styled.replace('````\n[^1]','````\n\n[^1]'))
  await page.locator('.md-table .md-exit').first().click()
  await page.waitForFunction(()=>document.activeElement?.closest('.md-paragraph'))
  await item('task').click()
  await page.getByRole('checkbox',{name:'任务 待办事项'}).waitFor()
  await item('quote').dragTo(field(1))
  await page.locator('.md-quote').waitFor()
  await item('table').click()
  await page.waitForFunction(()=>document.querySelectorAll('.md-table').length===2)
  await item('fence').click()
  await page.waitForFunction(()=>document.querySelectorAll('.md-code').length===2)
  await field(0).click()
  await item('link').click()
  await page.getByLabel('显示文字',{exact:true}).fill('地址')
  await page.getByLabel('地址',{exact:true}).fill('https://example.invalid/')
  await clickButton('插入')
  await page.locator('.md-link').waitFor()
  pass('TC-M02 task patch, combined styles, table/code exit, click and drag insertion, inert link')
  const before=await value()
  await page.locator('.md-paragraph .md-field').last().click()
  await item('image').click()
  await clickButton('复制到 assets')
  const base=encodeURIComponent('本地图')
  const copied='assets/'+base+'-2.png'
  await page.locator('[data-md-image="'+copied+'"] img').waitFor()
  assert.deepEqual(await readFile(join(root,'assets','本地图-2.png')),imageBytes)
  await menu('edit.undo')
  await expectText(before)
  await page.locator('[data-md-image="'+copied+'"]').waitFor({state:'detached'})
  assert.deepEqual(await readFile(join(root,'assets','本地图-2.png')),imageBytes)
  await page.locator('[data-md-image="assets/missing.png"]').getByRole('button',{name:'修复引用'}).click()
  await clickButton('相对引用')
  await page.locator('[data-md-image="'+base+'.png"] img').waitFor()
  assert(!(await value()).includes('assets/missing.png'))
  const prompts=await app.evaluate(()=>globalThis.mdPrompts)
  assert(prompts.some(detail=>detail?.includes(copied)))
  assert(prompts.some(detail=>detail?.endsWith('→ '+base+'.png')))
  pass('TC-M04 missing resource repair, native path confirmation, relative image and collision-safe copy retained on undo')
  await menu('view.theme')
  await page.locator('html[data-theme=dark]').waitFor()
  await page.screenshot({path:'reports/w05-dark.png'})
  assert.deepEqual(report.errors,[])
  report.result='passed'
} catch(error) {
  report.result='failed'
  report.errors.push(String(error.stack||error))
  console.error(error)
  if(page && !page.isClosed())await page.screenshot({path:'reports/failure-w05.png',timeout:2500}).catch(()=>{})
  process.exitCode=1
} finally {
  await writeFile('reports/w05-'+process.platform+'.json',JSON.stringify(report,null,2)+'\n')
  if(app)await app.close()
  if(dirname(root)===resolve(tmpdir()) && /^xb-markdown-[a-z0-9]+$/i.test(basename(root)))
    await rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:300})
}
