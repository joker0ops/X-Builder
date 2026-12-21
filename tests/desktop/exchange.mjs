import { _electron as electron } from 'playwright-core'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { existsSync } from 'node:fs'
import { mkdir,mkdtemp,readFile,realpath,rm,writeFile } from 'node:fs/promises'
import { release,tmpdir } from 'node:os'
import { basename,dirname,join,resolve } from 'node:path'

const executablePath=process.env.XB_TEST_APP||['win-unpacked/X-Builder.exe','linux-unpacked/x-builder',
  ...['mac-arm64','mac','mac-universal'].map(d=>d+'/X-Builder.app/Contents/MacOS/X-Builder')].map(d=>resolve('release',d)).find(existsSync)
assert(executablePath)
const parent=await realpath(tmpdir())
const root=await mkdtemp(join(parent,'xb-exchange-'))
const project=join(root,'订单业务')
const profile=join(root,'profile'), file=join(project,'交付.xdiagram')
const output=join(root,'编辑授权.xbcontext.json'),reply=join(root,'建议.xbproposal.json')
const env={...process.env}
for(const k of Object.keys(env))if(/^(ELECTRON_RUN_AS_NODE|NODE_OPTIONS|NODE_PATH|GITHUB_TOKEN|GIT_.*|CODEX_.*|OPENAI_.*)$/i.test(k))delete env[k]
const hash=s=>createHash('sha256').update(s).digest('hex')
const report={date:new Date().toISOString(),os:process.platform,arch:process.arch,release:release(),
  checks:[],errors:[],screenshots:[],source:'Offline synthetic JSON client. Native file pickers and project confirmation simulated.'}
const pass=s=>{report.checks.push(s);console.log('PASS',s)}
await mkdir('reports',{recursive:true})
let app,page
const button=name=>page.getByRole('button',{name,exact:true})
const pane=()=>page.getByTestId('agent-panel')
const desk=()=>page.evaluate(()=>window.testState)
const agent=async(action,data={})=>{
  const response=await page.evaluate(([action,data])=>window.desktop.agent(action,data),[action,data])
  assert.equal(response.ok,true,response.error)
  return response.value
}
async function capture(name){
  const path='reports/r3-'+name+'.png'
  await page.screenshot({path,scale:'css',animations:'disabled',mask:[page.locator('header .path')],maskColor:'#f5f7fb'})
  report.screenshots.push(path)
}
async function test(){
  app=await electron.launch({executablePath,args:['--user-data-dir='+profile],env,cwd:root,chromiumSandbox:true,timeout:30000})
  page=await app.firstWindow({timeout:15000})
  page.setDefaultTimeout(15000)
  page.on('pageerror',err=>report.errors.push(String(err)))
  page.on('request',r=>{if(/^https?:/.test(r.url()))report.errors.push(r.url())})
  const info=await app.evaluate(({dialog,app},{project,file,output,reply})=>{
    dialog.showMessageBox=async(_win,opt)=>({response:opt.message.startsWith('新建项目')?1:0})
    dialog.showSaveDialog=async(_win,opt)=>({canceled:false,filePath:opt.title==='导出授权范围'?output:project})
    dialog.showOpenDialog=async(_win,opt)=>({canceled:false,filePaths:[opt.title==='导入待审提案'?reply:file]})
    return {profile:app.getPath('userData'),packaged:app.isPackaged,path:app.getAppPath(),version:app.getVersion(),electron:process.versions.electron}
  },{project,file,output,reply})
  assert(info.packaged&&resolve(info.profile)===profile)
  report.version=info.version
  report.electron=info.electron
  report.appAsarSHA256=hash(await readFile(info.path))
  await page.getByTestId('project-new').waitFor()
  await page.evaluate(()=>{window.desktop.subscribe(s=>{window.testState=s})})
  await page.getByTestId('project-new').click()
  await page.getByTestId('project-graph').waitFor()
  await page.getByTestId('agent-open').click()
  await page.getByTestId('agent-analysis').click()
  await pane().getByText(/空白项目/).waitFor()
  await pane().getByRole('button',{name:'关闭协作'}).click()
  const original=await readFile(resolve('fixtures/delivery/交付流程.xdiagram'),'utf8')
  await writeFile(file,original)
  await button('登记文件').click()
  await page.getByTestId('canvas').waitFor()
  const view=await agent('view')
  assert(!view.running&&!view.clients.length)
  const skill=view.skill
  const paths=['SKILL.md','references/exchange.md','references/operations.md','references/handoff.md','examples/change-label.json']
  report.skill=Object.fromEntries(await Promise.all(paths.map(async path=>[path,hash(await readFile(join(skill,path)))])))
  await page.getByTestId('agent-open').click()
  const scope=pane().getByLabel('交付.xdiagram 范围')
  await scope.waitFor()
  const index=await scope.locator('option').filter({hasText:'库存充足'}).first().getAttribute('value')
  assert(index&&index!=='0')
  await scope.selectOption(index)
  await pane().getByLabel('协作目的').fill('明确库存比较条件，保留流程布局')
  await pane().locator('[data-ai-op="diagram.setText"]').check()
  await page.getByTestId('agent-preview').click()
  await page.getByTestId('agent-grant').waitFor()
  await capture('scope')
  await page.getByTestId('agent-grant').click()
  await pane().getByText(/已导出可手工/).waitFor()
  const bytes=await readFile(output),raw=bytes.toString('utf8'),ctx=JSON.parse(raw)
  const [d]=ctx.documents
  assert.equal(ctx.documents.length,1)
  assert.deepEqual(ctx.allowedOps,['diagram.setText'])
  assert.deepEqual(d.anchor,{pageId:'delivery',nodeId:'stock'})
  assert.equal(d.content.text,'库存充足？')
  assert.equal(d.diskHash,hash(original))
  for(const term of ['仓库发货','token','password','交付.xdiagram',parent,'file://'])assert(!raw.includes(term),term)
  report.exchangeSHA256=hash(bytes)
  pass('TC-A09 offline export authorizes only the chosen node and operation, without neighbour or local path')
  const next='可售库存 ≥ 本次购买数量？'
  const generate=input=>promisify(execFile)(process.execPath,[resolve('scripts/example-proposal.mjs'),input,reply],
    {cwd:root,env,windowsHide:true,timeout:10000})
  const readOnly=join(root,'只读.xbcontext.json')
  await writeFile(readOnly,JSON.stringify({...ctx,allowedOps:[]}))
  await assert.rejects(generate(readOnly),/改文字/)
  assert(!existsSync(reply))
  await generate(output)
  const proposalBytes=await readFile(reply)
  assert.equal(JSON.parse(proposalBytes).contextHash,hash(bytes))
  await assert.rejects(generate(output),/目标文件已存在/)
  assert.deepEqual(await readFile(reply),proposalBytes)
  assert.deepEqual(await readFile(output),bytes)
  report.example='scripts/example-proposal.mjs'
  await page.getByTestId('agent-import').click()
  await pane().locator('[data-ai-state=pending]').waitFor()
  const first=(await agent('view')).project.proposals[0].proposalId
  const duplicate=await agent('import')
  assert.equal(duplicate.proposalId,first)
  assert.equal((await agent('view')).project.proposals.length,1)
  assert.equal(await readFile(file,'utf8'),original)
  await pane().locator('.ai-group button').first().click()
  await pane().waitFor({state:'hidden'})
  await page.locator('[data-handle="stock"]').first().waitFor()
  await page.getByTestId('agent-open').click()
  await pane().locator('[data-ai-state=pending] input').check()
  await capture('review')
  await button('应用所选组').click()
  await pane().locator('[data-ai-state=applied]').waitFor()
  assert.equal(await readFile(file,'utf8'),original)
  assert((await desk()).text.includes(next))
  await button('撤销整批').click()
  await pane().locator('[data-ai-state=undone]').waitFor()
  assert.equal((await desk()).text,original.replace(/\r\n?/g,'\n'))
  assert.equal((await desk()).tabs[0].dirty,false)
  pass('TC-A07/A09 duplicate import opens one pending proposal, locates the original node, applies and undoes in memory')
  await button('重做整批').click()
  await pane().locator('[data-ai-state=applied]').waitFor()
  await button('保存整批').click()
  await pane().locator('[data-ai-state=saved]').waitFor()
  assert.equal(await readFile(file,'utf8'),original.replace('库存充足？',next))
  await button('撤销整批').click()
  await pane().locator('[data-ai-state=undone]').waitFor()
  assert.equal((await agent('view')).project.proposals[0].groups[0].onDisk,'present')
  await button('保存整批').click()
  await pane().getByText(/磁盘无此修改/).waitFor()
  assert.equal(await readFile(file,'utf8'),original)
  pass('TC-A07 redo, explicit save, undo after save and restore original bytes')
  await pane().locator('[data-ai=share]').click()
  await scope.waitFor()
  await scope.selectOption(index)
  await page.getByTestId('agent-analysis').click()
  await pane().waitFor({state:'hidden'})
  await page.waitForFunction(()=>window.testState?.text.includes('项目现状草稿'))
  const analysis=(await desk()).text
  assert(analysis.includes('库存充足')&&analysis.includes('stock')&&!analysis.includes('确认收货'))
  assert.equal((await agent('view')).project.grants.length,1)
  pass('TC-A01 distinguish empty project and analyze only a selected node locally without another grant')
  await page.getByTestId('agent-open').click()
  await pane().locator('[data-ai=draft]').click()
  await pane().getByLabel('需求原话').fill('顾客可以下单，库存不足则提示。')
  await button('新建 Markdown 草稿').click()
  await pane().waitFor({state:'hidden'})
  await page.waitForFunction(()=>window.testState?.text.includes('待确认'))
  const draft=(await desk()).text
  assert(draft.includes('库存不足')&&draft.includes('重复提交')&&draft.includes('尚未执行'))
  assert(!(await agent('view')).running)
  pass('TC-A02 unanswered decisions remain open in a new editable Markdown draft with the bridge disabled')
}
try{
  await test()
  assert.deepEqual(report.errors,[])
  report.result='passed'
}catch(e){
  report.errors.push(String(e.stack||e));console.error(e)
  report.result='failed';process.exitCode=1
  if(page&&!page.isClosed())await page.screenshot({path:'reports/r3-exchange-failed.png',scale:'css',timeout:3000}).catch(()=>{})
}finally{
  await writeFile('reports/r3-exchange-'+process.platform+'.json',JSON.stringify(report,null,2)+'\n')
  if(app){
    await app.evaluate(({dialog})=>{dialog.showMessageBox=async()=>({response:1})}).catch(()=>{})
    await app.close()
  }
  if(dirname(root)===parent&&/^xb-exchange-\w+$/.test(basename(root)))await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:300})
}
