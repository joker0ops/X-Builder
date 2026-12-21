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
assert(executablePath && existsSync(executablePath),'Pack X-Builder before the W08 desktop test')
const env={...process.env}
for(const key of ['ELECTRON_RUN_AS_NODE','NODE_OPTIONS','NODE_PATH','GITHUB_TOKEN'])delete env[key]
await mkdir('reports',{recursive:true})
const root=await mkdtemp(join(tmpdir(),'xb-w08-data-'))
const [profile,md,json,schema,diagram,output]=['profile','说明.md','订单.json','本地.schema.json','下单 图.xdiagram','交换.md'].map(name=>join(root,name))
const original=['**样式**','[目标](./keep.md)','~~~mermaid','flowchart LR','A[开始] --> B{同意}','~~~',
  '~~~mermaid','flowchart LR','A -->','~~~','| 编号 | 名称 |','| --- | --- |','| 000012 | a\\|b |','插入处'].join('\n')
const example={format:'x-builder.diagram',version:1,pages:[{id:'p1',name:'下单',edges:[],
  nodes:[{id:'n1',kind:'process',text:'已引用',x:30,y:30,w:140,h:64}]}]}
const report={date:new Date().toISOString(),os:process.platform,release:release(),arch:process.arch,checks:[],errors:[]}
const pass=label=>{report.checks.push(label);console.log('PASS',label)}
let app,page
const editor=()=>page.locator('main.editor:visible')
const button=name=>editor().getByRole('button',{name,exact:true})
const source=()=>page.getByTestId('content')
const model=async()=>JSON.parse(await source().inputValue())
const field=i=>editor().locator('[data-md-field="'+i+'"]')
const tab=async file=>{
  await page.locator('[role=tab][title='+JSON.stringify(file)+']').click()
  await page.waitForFunction(file=>document.querySelector('.tab.current [role=tab]')?.title===file,file)
}
const selected=()=>source().evaluate(e=>e.value.slice(e.selectionStart,e.selectionEnd))
const selectText=locator=>locator.evaluate(e=>{
  e.focus()
  const range=document.createRange()
  range.selectNodeContents(e)
  const selection=getSelection()
  selection.removeAllRanges()
  selection.addRange(range)
})
const cell=async(addr,value)=>{
  await editor().locator('[data-cell="'+addr+'"]').dblclick()
  const input=editor().getByTestId('table-cell-editor')
  await input.fill(value)
  await input.press('Enter')
}
try {
  await writeFile(md,original)
  await writeFile(diagram,JSON.stringify(example))
  await writeFile(json,'{"amount":10,"status":"bad","quantity":"1"}')
  await writeFile(schema,JSON.stringify({required:['id'],properties:{
    amount:{maximum:9},status:{enum:['ok']},quantity:{type:'integer'},
  }}))
  app=await electron.launch({executablePath,args:['--user-data-dir='+profile,md,json],cwd:root,env,chromiumSandbox:true,timeout:25000})
  page=await app.firstWindow({timeout:12000})
  page.setDefaultTimeout(8000)
  page.on('pageerror',e=>report.errors.push(e.message))
  page.on('request',r=>{if(/^https?:/.test(r.url()))report.errors.push(r.url())})
  const info=await app.evaluate(({app,dialog},[schema,diagram,output])=>{
    dialog.showOpenDialog=async(_,options)=>({canceled:false,filePaths:[options.title.includes('Schema')?schema:diagram]})
    dialog.showSaveDialog=async()=>({canceled:false,filePath:output})
    dialog.showMessageBox=async()=>({response:1})
    return {packaged:app.isPackaged,profile:app.getPath('userData'),version:app.getVersion(),electron:process.versions.electron,source:app.getAppPath()}
  },[schema,diagram,output])
  assert(info.packaged)
  assert.equal(resolve(info.profile),resolve(profile))
  report.version=info.version
  report.electron=info.electron
  report.appAsarSHA256=createHash('sha256').update(await readFile(info.source)).digest('hex')

  await tab(json)
  await button('本地 Schema').click()
  await editor().getByText(/4 处 Schema 问题/).waitFor()
  const problems=editor().locator('.json-schema .json-diagnostic')
  for(const [message,value] of [[/必填/,await source().inputValue()],[/最大值/,'10'],[/枚举/,'"bad"'],[/类型/,'"1"']]) {
    await problems.filter({hasText:message}).click()
    assert.equal(await selected(),value)
  }
  await button('美化').click()
  assert.match(await source().inputValue(),/\n  "amount"/)
  await writeFile(schema,'{"$ref":"https://example.invalid/schema.json"}')
  await button('本地 Schema').click()
  await editor().getByText(/未访问本地或远程资源/).waitFor()
  await writeFile(schema,'{oops}')
  await button('本地 Schema').click()
  await editor().getByText(/Schema 语法错误/).waitFor()
  await source().fill('{"value":1}')
  await button('压缩').click()
  assert.equal((await model()).value,1)
  pass('TC-J05 local Schema, containing object and field ranges, formatting, offline reference rejection and invalid Schema')

  await tab(md)
  await editor().locator('[data-preview=flow] [data-edge]').first().waitFor({state:'attached'})
  await editor().locator('[data-preview=flow] .md-diagram-error').click()
  assert.equal(await selected(),'flowchart LR\nA -->')
  assert.equal(await source().inputValue(),original)
  await source().evaluate(e=>e.setSelectionRange(e.selectionEnd,e.selectionEnd))
  await page.keyboard.insertText(' B')
  await page.getByTestId('markdown-visual').click()
  await editor().locator('[data-preview=flow] [data-edge]').nth(1).waitFor({state:'attached'})
  await selectText(field(0))
  await button('格式刷').click()
  await selectText(field(1))
  await button('格式刷').click()
  await field(1).locator('.md-link strong').waitFor()
  assert.match(await source().inputValue(),/\[\*\*目标\*\*\]\(\.\/keep.md\)/)
  await field(8).click()
  await page.keyboard.press('End')
  await editor().locator('[data-md-component=reference]').click()
  await button('嵌入预览').click()
  const embedded=editor().locator('[data-preview=file]')
  await embedded.getByText('已引用').waitFor()
  const changed=await source().inputValue()
  assert.match(changed,/!\[下单 图\]\(\.\/下单%20图\.xdiagram\)/)
  await button('转换为新图').first().click()
  await page.getByRole('dialog').getByText(/重新布局/).waitFor()
  await button('新建原生图').click()
  await page.waitForFunction(()=>document.querySelector('[data-testid=content]')?.value.includes('x-builder.diagram'))
  assert.equal((await model()).pages[0].edges.length,1)
  await tab(md)
  assert.equal(await source().inputValue(),changed)
  assert.equal(await readFile(md,'utf8'),original)
  pass('TC-M05 Mermaid error navigation, edit and preview, link-safe format painter, local embed and native copy')

  await button('转为原生表格').click()
  await button('新建原生表格').click()
  await editor().locator('[data-cell=A1]').waitFor()
  const converted=await model()
  assert.equal(converted.rows[0].cells[converted.columns[0].id],'000012')
  assert.equal(converted.rows[0].cells[converted.columns[1].id],'a|b')
  await button('导出表格').click()
  await page.getByLabel('导出格式').selectOption('md')
  await page.getByRole('dialog').getByRole('button',{name:'导出',exact:true}).click()
  await page.getByRole('dialog').waitFor({state:'hidden'})
  assert.equal(await readFile(output,'utf8'),'| 编号 | 名称 |\n| --- | --- |\n| 000012 | a\\|b |\n')
  pass('E02 Markdown table to native and back with literal pipes and leading zeros')

  await button('新建词典').click()
  await editor().getByText('业务领域',{exact:true}).first().waitFor({state:'attached'})
  assert.deepEqual((await model()).rows,[])
  await button('新建决策表').click()
  await button('规则检查').click()
  await editor().getByText(/条件互斥/).waitFor()
  await cell('A1','<=60')
  await editor().getByText(/冲突反例.*取值 60/).waitFor()
  await cell('A2','>=62')
  await editor().getByText(/漏项反例.*取值 61/).waitFor()
  await cell('A2','外部服务')
  await editor().getByText(/人工复核.*无法枚举/).waitFor()
  await button('规则检查').click()
  await cell('B2','普通文本')
  assert.equal((await model()).rows[1].cells.output,'普通文本')
  assert.equal(await editor().locator('.grid-rules').count(),0)
  pass('TC-T06 dictionary, disjoint rules, conflict and gap witnesses, external condition and opt-out')

  const other=join(root,'互引.XDIAGRAM')
  const back=structuredClone(example)
  Object.assign(example.pages[0].nodes[0],{kind:'subdiagram',src:basename(other)})
  Object.assign(back.pages[0].nodes[0],{kind:'subdiagram',src:basename(diagram)})
  await writeFile(other,JSON.stringify(back))
  await writeFile(diagram,JSON.stringify(example))
  await tab(md)
  // The two Mermaid previews above the reference finish asynchronously
  // after tab activation and change its vertical position. Keep the lazy
  // preview visible until the cyclic reference diagnostic actually renders.
  await page.waitForFunction(()=>{
    const ref=document.querySelector('main.editor:not([hidden]) [data-preview=file]')
    if(!ref)return false
    ref.scrollIntoView({block:'center',behavior:'instant'})
    return !!ref.querySelector('.md-diagram-error')
  })
  await embedded.locator('.md-diagram-error').waitFor()
  assert.equal(await source().inputValue(),changed)
  await embedded.getByRole('button',{name:'打开原图'}).waitFor()
  back.pages[0].nodes=[]
  await writeFile(other,JSON.stringify(back))
  await embedded.getByRole('button',{name:'刷新预览'}).click()
  await embedded.getByText('已引用').waitFor()
  assert.equal(await source().inputValue(),changed)
  pass('TC-M05 two-file cyclic embed terminates, preserves source and open command and refreshes after repair')
  assert.deepEqual(report.errors,[])
  report.result='passed'
} catch(error) {
  report.result='failed'
  report.errors.push(String(error.stack||error))
  console.error(error)
  if(page && !page.isClosed())await page.screenshot({path:'reports/failure-w08-data.png',timeout:2500}).catch(()=>{})
  process.exitCode=1
} finally {
  await writeFile('reports/w08-data-'+process.platform+'.json',JSON.stringify(report,null,2)+'\n')
  if(app)await app.close()
  if(dirname(root)===resolve(tmpdir()) && /^xb-w08-data-[a-z0-9]+$/i.test(basename(root)))
    await rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:300})
}
