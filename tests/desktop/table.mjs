import { _electron as electron } from 'playwright-core'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { release, tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const executablePath=process.env.XB_TEST_APP || [
  'win-unpacked/X-Builder.exe','linux-unpacked/x-builder',
  ...['mac-arm64','mac','mac-universal'].map(d=>d+'/X-Builder.app/Contents/MacOS/X-Builder'),
].map(p=>resolve('release',p)).find(existsSync)
assert(executablePath && existsSync(executablePath),'Run npm run pack before the table test')
await mkdir('reports',{recursive:true})
const root=await mkdtemp(join(tmpdir(),'xb-table-'))
const env={...process.env}
for(const key of ['ELECTRON_RUN_AS_NODE','NODE_OPTIONS','NODE_PATH','GITHUB_TOKEN']) delete env[key]
const report={date:new Date().toISOString(),os:process.platform,release:release(),arch:process.arch,checks:[],errors:[]}
const pass=label=>{report.checks.push(label);console.log('PASS',label)}
const path=join(root,'订单.xtable'), csv=join(root,'原表.csv'), tsv=join(root,'副本.tsv')
let app,page
const editor=()=>page.locator('main.editor:visible')
const button=name=>editor().getByRole('button',{name,exact:true})
const cell=at=>editor().locator('[data-cell="'+at+'"]')
const input=()=>editor().getByTestId('table-cell-editor')
const source=()=>page.getByTestId('content')
const model=async()=>JSON.parse(await source().inputValue())
const menu=id=>app.evaluate(({Menu},id)=>Menu.getApplicationMenu().getMenuItemById(id).click(),id)

async function savedCell(value) {
  // The very first edit is still a local draft. Wait for both IPC and disk,
  // since checking just for the absence of a dirty dot would also match before save.
  const deadline=Date.now()+8000
  while (JSON.parse(await readFile(path,'utf8')).rows[0].cells.c1!==value) {
    if (Date.now()>=deadline) {
      const state=await page.evaluate(()=>({
        focus:document.hasFocus(),active:document.activeElement?.getAttribute('data-testid'),
        disabled:document.querySelector('[data-testid=save]')?.disabled,
        editing:document.querySelector('main.editor:not([hidden]) [data-testid=table-cell-editor]')?.dataset.editing,
        errors:[...document.querySelectorAll('[role=alert]')].map(n=>n.textContent)
      }))
      assert.fail('Cell draft was not saved: '+value+' '+JSON.stringify({...state,buffer:(await model()).rows[0].cells.c1}))
    }
    await delay(40)
  }
  await page.locator('.tab.current .dirty').waitFor({state:'hidden'})
  await editor().locator('[data-testid=table-cell-editor][data-editing=false]').waitFor({state:'attached'})
  assert.equal(await input().getAttribute('data-editing'),'false')
  assert.equal((await model()).rows[0].cells.c1,value)
}

async function tabState(other) {
  const resize=()=>editor().getByRole('separator',{name:'调整列宽 编号'})
  const freeze=()=>button('冻结表头')
  const query=()=>editor().getByLabel('筛选内容')
  const sort=()=>editor().getByRole('columnheader').nth(1).getAttribute('aria-sort')
  const select=async file=>{
    const item=page.getByRole('tab',{name:basename(file)})
    await item.click()
    await page.waitForFunction(file=>document.querySelector('.tab.current [role=tab]')?.title===file,file)
  }
  await resize().press('ArrowRight')
  await freeze().click()
  await cell('B1').click()
  await button('升序').click()
  await editor().getByLabel('筛选列').selectOption('c1')
  await query().fill('00')
  await select(other)
  assert.equal(await resize().getAttribute('aria-valuenow'),'188')
  assert.equal(await freeze().getAttribute('aria-pressed'),'true')
  assert.equal(await query().inputValue(),'')
  assert.equal(await sort(),'none')
  await query().fill('隐藏')
  await select(path)
  assert.equal(await resize().getAttribute('aria-valuenow'),'200')
  assert.equal(await freeze().getAttribute('aria-pressed'),'false')
  assert.equal(await query().inputValue(),'00')
  assert.equal(await sort(),'ascending')
  assert.deepEqual(await editor().locator('.grid-row [data-cell^=B]').allTextContents(),['1','2','!非整数'])
  await select(other)
  assert.equal(await query().inputValue(),'隐藏')
  await select(path)
  assert.equal(await page.locator('.tab .dirty').count(),0)
  await button('恢复源视图').click()
  await freeze().click()
  pass('TC-T01, TC-T03 column width, freeze, sorting and filter stay independent across table tabs')
}
async function start(profile,files) {
  const dir=join(root,profile)
  app=await electron.launch({executablePath,args:['--user-data-dir='+dir,...files],env,
    timeout:25000,cwd:root,chromiumSandbox:true})
  page=await app.firstWindow({timeout:12000})
  page.setDefaultTimeout(8000)
  page.on('pageerror',e=>report.errors.push(e.message))
  page.on('request',r=>{if (/^https?:/.test(r.url())) report.errors.push(r.url())})
  const info=await app.evaluate(({app,dialog})=>{
    dialog.showMessageBox=async()=>({response:1})
    return {packaged:app.isPackaged,profile:app.getPath('userData'),version:app.getVersion(),
      electron:process.versions.electron,source:app.getAppPath()}
  })
  assert(info.packaged)
  assert.equal(resolve(info.profile),resolve(dir))
  report.version=info.version
  report.electron=info.electron
  report.appAsarSHA256=createHash('sha256').update(await readFile(info.source)).digest('hex')
  await cell('A1').waitFor()
}
async function stop() {if(app) await app.close();app=undefined}
async function paste(text) {
  // Keep the real clipboard intact while exercising Chromium's paste event path.
  await input().evaluate((el,text)=>{
    const data=new DataTransfer()
    data.setData('text/plain',text)
    el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}))
  },text)
  await page.getByRole('dialog').waitFor()
}
async function exportTo(ext,file) {
  await app.evaluate(({dialog},file)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath:file})},file)
  await editor().getByTestId('table-export').click()
  await page.getByLabel('导出格式').selectOption(ext)
  await button('导出').click()
  await page.getByRole('dialog').waitFor({state:'hidden'})
  return readFile(file,'utf8')
}
try {
  const table={format:'x-builder.table',version:1,columns:[
    {id:'c1',name:'编号',type:'text',required:true},
    {id:'c2',name:'数量',type:'integer'},
    {id:'c3',name:'链接',type:'reference',locked:true},
  ],rows:['2','10','2','','1'].map((n,i)=>({id:'r'+(i+1),
    cells:{c1:i%2?'隐藏':'001',c2:n,c3:'doc:x'}}))}
  await writeFile(path,JSON.stringify(table))
  await start('native',[path])
  assert(!await source().isVisible())
  await cell('A1').dblclick()
  assert.equal(await input().inputValue(),'001')
  // Reopen with F2 and select as soon as the draft is attached, before
  // the next paint. A delayed caret reset used to erase this selection.
  await input().press('Escape')
  const selection=await input().evaluate(async el=>{
    el.dispatchEvent(new KeyboardEvent('keydown',{key:'F2',bubbles:true,cancelable:true}))
    await Promise.resolve()
    el.select()
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
    return [el.selectionStart,el.selectionEnd,el.value]
  })
  assert.deepEqual(selection,[0,3,'001'])
  await input().fill('取消编辑')
  await input().press('Escape')
  assert.equal((await model()).rows[0].cells.c1,'001')
  await cell('A1').click()
  await page.keyboard.type('0007')
  await page.keyboard.press('Tab')
  assert.equal((await model()).rows[0].cells.c1,'0007')
  await page.keyboard.press('F2')
  assert.equal(await input().inputValue(),'2')
  await input().fill('非整数')
  await input().press('Enter')
  await editor().locator('[data-cell=B1][aria-invalid=true]').waitFor()
  await button('列设置').click()
  await page.getByLabel('列名',{exact:true}).fill('件数')
  await button('应用').click()
  assert.equal((await model()).columns[1].name,'件数')
  await editor().getByTestId('table-add-row').click()
  assert.equal((await model()).rows.length,6)
  await menu('edit.undo')
  await page.waitForFunction(()=>JSON.parse(document.querySelector('[data-testid=content]').value).rows.length===5)
  await cell('C1').click()
  await button('删列').click()
  assert.match(await page.getByRole('dialog').innerText(),/doc:x/)
  await button('取消').click()
  await menu('file.save')
  await page.locator('.tab.current .dirty').waitFor({state:'hidden'})
  await stop()
  assert.equal(JSON.parse(await readFile(path,'utf8')).columns[1].name,'件数')
  const other=join(root,'另外一份.xtable')
  await writeFile(other,JSON.stringify(table))
  await start('reopened',[other,path])
  assert.equal((await model()).rows[0].cells.c1,'0007')
  assert.equal(await cell('B1').getAttribute('aria-invalid'),'true')
  pass('TC-T01, TC-T04 cell editing, canceled draft, column schema, typed warning, save and reopen')

  await cell('A1').dblclick()
  // Replacing the entire cell immediately must not append to the old value.
  await input().fill('0008')
  assert.equal(await input().inputValue(),'0008')
  assert.equal((await model()).rows[0].cells.c1,'0007')
  await page.keyboard.press(process.platform==='darwin'?'Meta+s':'Control+s')
  await savedCell('0008')
  await cell('A1').dblclick()
  await input().fill('0009')
  // Require a real, focused draft after the prior accelerator save. A
  // concurrent Electron launch can otherwise take focus during a pointer click.
  await page.bringToFront()
  await page.waitForFunction(()=>{
    const entry=document.activeElement
    return document.hasFocus()&&entry?.dataset.testid==='table-cell-editor'&&entry.dataset.editing==='true'&&
      entry.value==='0009'&&!document.querySelector('[data-testid=save]').disabled
  })
  assert.equal((await model()).rows[0].cells.c1,'0008')
  await page.getByTestId('save').click()
  await savedCell('0009')
  await cell('A1').dblclick()
  await input().fill('0010')
  assert.equal(await input().inputValue(),'0010')
  await menu('file.save')
  await savedCell('0010')
  pass('TC-T01 accelerator, toolbar and native menu commit the focused draft before saving')
  await tabState(other)

  const before=await source().inputValue()
  await cell('B5').click()
  await paste('4\tx\t\n5\ty\t')
  assert.match(await page.getByRole('dialog').innerText(),/C5/)
  assert(await button('确认写入').isDisabled())
  await button('取消').click()
  assert.equal(await source().inputValue(),before)
  await cell('A5').click()
  await paste('009\t\n010\t9')
  await button('确认写入').click()
  const changed=await model()
  assert.equal(changed.rows.length,6)
  assert.equal(changed.rows[4].cells.c2,'')
  await menu('edit.undo')
  await page.waitForFunction(v=>document.querySelector('[data-testid=content]').value===v,before)
  pass('TC-T02 locked paste canceled, trailing empty field and extension undone as one operation')

  await cell('B1').click()
  await button('升序').click()
  assert.deepEqual(await editor().locator('.grid-row [data-cell^=B]').allTextContents(),['1','2','10','!非整数','""'])
  await editor().getByLabel('筛选列').selectOption('c1')
  await editor().getByLabel('筛选内容').fill('00')
  await editor().getByRole('columnheader').nth(1).getByRole('button').click()
  await button('填充').click()
  await page.getByLabel('填充值').fill('8')
  await button('预览填充').click()
  await button('确认写入').click()
  await button('查找替换').click()
  await page.getByLabel('查找内容').fill('8')
  await page.getByLabel('替换内容').fill('9')
  await button('预览全部替换').click()
  await button('确认写入').click()
  await button('恢复源视图').click()
  assert.deepEqual((await model()).rows.map(r=>r.cells.c2),['9','10','9','','9'])
  const output=JSON.parse(await exportTo('xtable',join(root,'导出.xtable')))
  assert.equal(output.columns[2].locked,true)
  await page.screenshot({path:'reports/w07-table.png'})
  pass('TC-T03 visible fill and replace preserve hidden source rows, native export retains constraints')
  await stop()

  const data='\uFEFF编号,说明,\r\n"001","第一行,\r\n""第二行""",\r\n=1+1,短行\r\n'
  await writeFile(csv,data)
  await start('csv',[csv])
  assert.match(await editor().innerText(),/第 4 行/)
  assert.equal(await cell('A1').innerText(),'001')
  const converted=JSON.parse(await exportTo('xtable',join(root,'转换.xtable')))
  assert.equal(converted.rows[0].cells.c2,'第一行,\n"第二行"')
  assert.equal(converted.rows[0].cells.c3,'')
  const safe=await exportTo('tsv',tsv)
  assert(safe.includes("'=1+1\t短行"))
  assert.equal(await readFile(csv,'utf8'),data)
  await editor().getByTestId('table-source').click()
  await source().waitFor()
  assert(!await page.locator('.tab.current .dirty').count())
  pass('TC-T05 BOM CSV, multiline quoted text, ragged rows, native and safe TSV export')
  assert.deepEqual(report.errors,[])
  report.result='passed'
} catch(e) {
  report.result='failed'
  report.errors.push(String(e.stack||e))
  console.error(e)
  if(page&&!page.isClosed()) await page.screenshot({path:'reports/failure-w07.png',timeout:2500}).catch(()=>{})
  process.exitCode=1
} finally {
  await writeFile('reports/w07-'+process.platform+'.json',JSON.stringify(report,null,2)+'\n')
  await stop()
  if(dirname(root)===resolve(tmpdir()) && /^xb-table-[a-z0-9]+$/i.test(basename(root)))
    await rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:300})
}
