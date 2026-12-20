import { _electron as electron } from 'playwright-core'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdtemp, mkdir, writeFile, readFile, readdir, stat, utimes, rm } from 'node:fs/promises'
import { tmpdir,release } from 'node:os'
import { dirname,resolve,join,basename } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
const platform=process.platform
const executablePath=process.env.XB_TEST_APP||[
  'win-unpacked/X-Builder.exe','linux-unpacked/x-builder',
  ...['mac-arm64','mac','mac-universal'].map(x=>x+'/X-Builder.app/Contents/MacOS/X-Builder'),
].map(x=>resolve('release',x)).find(existsSync)
assert(executablePath)
const dir=await mkdtemp(join(tmpdir(),'xb-persistence-'))
await mkdir('reports',{recursive:true})
const profile=join(dir,'host'), a=join(dir,'甲 稿.md'),b=join(dir,'乙.txt'),c=join(dir,'副本.txt')
const f=join(dir,'草案.md'),out=join(dir,'导出.txt'),empty=join(dir,'空文件.txt')
const run={date:new Date().toISOString(),os:platform,release:release(),arch:process.arch,checks:[],errors:[]}
const pass=(s)=>{run.checks.push(s);console.log('PASS',s)}
let app,p
const src=()=>p.getByTestId('content')
const click=id=>p.getByTestId(id).click()
const read=file=>readFile(file,'utf8')
const until=async (predicate,reason)=>{
  for(let i=0;i<120;i++){ if(await predicate())return;await wait(70) }
  throw Error('Timeout: '+reason)
}
const menu=async id=>app.evaluate(({Menu},id)=>{Menu.getApplicationMenu().getMenuItemById('file.'+id).click()},id)
const pick=path=>app.evaluate(({dialog},path)=>{
  dialog.showSaveDialog=async()=>({canceled:!path,filePath:path})
},path)
async function launch(files=[]) {
  const env={...process.env}
  for(const key of ['ELECTRON_RUN_AS_NODE','NODE_OPTIONS','NODE_PATH','GITHUB_TOKEN'])delete env[key]
  app=await electron.launch({executablePath,cwd:dir,env,args:['--user-data-dir='+profile,...files],chromiumSandbox:true,timeout:25000})
  p=await app.firstWindow({timeout:10000})
  p.setDefaultTimeout(6000)
  p.on('pageerror',e=>run.errors.push(e.message))
  p.on('request',r=>{if(/^https?:/.test(r.url()))run.errors.push(r.url())})
  await p.locator('.desk').waitFor()
  const info=await app.evaluate(({app,dialog})=>{
    dialog.showMessageBox=async()=>({response:2})
    return [app.getPath('userData'),app.getAppPath(),app.isPackaged,app.getVersion()]
  })
  assert.equal(resolve(info[0]),resolve(profile))
  assert(info[2])
  run.version=info[3]
  run.appAsarSHA256=createHash('sha256').update(await readFile(info[1])).digest('hex')
}
async function stop() {
  if(!app)return
  await app.evaluate(({dialog})=>{dialog.showMessageBox=async()=>({response:1})}).catch(()=>{})
  await app.close()
  app=p=undefined
}
async function crash(){
  const proc=app.process()
  const [pid,actualProfile]=await app.evaluate(({app})=>[process.pid,app.getPath('userData')])
  assert.equal(resolve(actualProfile),resolve(profile))
  const closed=app.waitForEvent('close',{timeout:9000})
  // On Windows Playwright may return the launcher process, not the main process.
  assert(pid===proc.pid || process.platform==='win32')
  process.kill(pid,'SIGKILL')
  await closed
  app=p=undefined
  await wait(750)
}
const activate=async name=>{
  await p.getByRole('tab').filter({hasText:basename(name)}).click()
  await until(async()=>await src().getAttribute('aria-label')===basename(name),'activate '+basename(name))
}
async function fill(text){
  await src().waitFor({state:'attached'})
  if(!await src().isVisible())await click('markdown-source')
  await src().fill(text)
}
const expectText=async text=>until(async()=>await src().inputValue()===text,'expected '+text)
const saved=async(file,text)=>until(async()=>existsSync(file)&&await read(file)===text,'saved '+basename(file))
try {
  await launch()
  await click('new-text')
  await fill('最初')
  await pick(null)
  await menu('save')
  await wait(180)
  await expectText('最初')
  await fill('确认\n无末尾换行')
  await pick(f)
  await click('save')
  await saved(f,'确认\n无末尾换行')
  await fill('另存的内容')
  await pick(c)
  await click('save-as')
  await saved(c,'另存的内容')
  await fill('导出的内容')
  await pick(out)
  await click('export-copy')
  await saved(out,'导出的内容')
  assert.equal(await read(c),'另存的内容')
  assert.equal(await read(f),'确认\n无末尾换行')
  await menu('close')
  await wait(160)
  await expectText('导出的内容')
  await click('save')
  await saved(c,'导出的内容')
  await stop()
  await launch([f,c])
  await expectText('导出的内容')
  await activate(f)
  await expectText('确认\n无末尾换行')
  await stop()
  pass('TC-F01 canceled first save, save as, export, canceled dirty close, save and restart (dialog responses simulated)')
  const old='\ufeff第一行\r\n第二行\r\n第三行'
  await writeFile(a,old)
  await writeFile(b,'123')
  await writeFile(empty,'')
  await launch([empty,b,a])
  await expectText('第一行\n第二行\n第三行')
  await click('save')
  await wait(350)
  assert.equal(await read(a),old)
  await fill('第一行\n已修改\n第三行')
  await click('save')
  await saved(a,'\ufeff第一行\r\n已修改\r\n第三行')
  pass('TC-F02 UTF-8 BOM, CRLF, no final newline, local edits retain surrounding bytes')
  await activate(b)
  const meta=await stat(b)
  await writeFile(b,'456')
  await utimes(b,meta.atime,meta.mtime)
  await expectText('456')
  await fill('789')
  await writeFile(b,'000')
  await utimes(b,meta.atime,meta.mtime)
  await p.locator('[data-resolve=dismiss]').waitFor()
  await p.screenshot({path:'reports/conflict.png'})
  await p.locator('[data-resolve=dismiss]').click()
  await expectText('789')
  assert.equal(await read(b),'000')
  await menu('save')
  await p.locator('[data-resolve=mine]').click()
  await saved(b,'789')
  pass('TC-F03 same-size same-time clean reload, dirty conflict, cancel and explicit resolution')
  await fill('乙方恢复稿')
  await activate(a)
  await fill('甲方恢复稿')
  await until(async()=>existsSync(join(profile,'recovery'))&&
    (await readdir(join(profile,'recovery'))).filter(x=>x.endsWith('.json')).length===2,'two durable drafts')
  await wait(300)
  await crash()
  await writeFile(a,'外部修改')
  await launch()
  const recover=()=>p.locator('[data-recover=restore]')
  assert.equal(await recover().count(),2)
  await p.screenshot({path:'reports/recovery.png'})
  await crash()
  await launch()
  assert.equal(await recover().count(),2)
  for (let i=0;i<2;i++) {
    if(!await recover().first().isVisible()) await p.getByTestId('show-recovery').click()
    const restored=await p.locator('.draft small').first().getAttribute('title')
    assert([a,b].includes(restored))
    await recover().first().click()
    await p.waitForFunction(path=>document.querySelector('[role=tab][aria-selected=true]')?.title===path,restored)
    await expectText(restored===a?'甲方恢复稿':'乙方恢复稿')
    if(restored===a){
      await p.locator('[data-resolve=dismiss]').click()
      assert.equal(await read(a),'外部修改')
      await expectText('甲方恢复稿')
    }else {
      await expectText('乙方恢复稿')
      assert.equal(await read(b),'789')
    }
  }
  await activate(a)
  await expectText('甲方恢复稿')
  const copyA=join(dir,'恢复甲.md'),copyB=join(dir,'恢复乙.txt')
  await pick(copyA)
  await click('save-as')
  await saved(copyA,'\ufeff甲方恢复稿')
  await activate(b)
  await expectText('乙方恢复稿')
  await pick(copyB)
  await click('save-as')
  await saved(copyB,'乙方恢复稿')
  assert.equal(await read(b),'789')
  assert.equal(await read(a),'外部修改')
  await stop()
  assert(!existsSync(join(dir,'.xbuilder')))
  pass('TC-F05 two durable drafts, real process termination, second restart, divergent disk and independent restore')
  assert.deepEqual(run.errors,[])
  run.result='passed'
} catch(err){
  console.error(err)
  run.errors.push(String(err.stack||err))
  run.result='failed'
  process.exitCode=1
  if(p&&!p.isClosed())await p.screenshot({path:'reports/failure-w02.png',timeout:2000}).catch(()=>{})
} finally {
  await writeFile('reports/w02-'+platform+'.json',JSON.stringify(run,null,2)+'\n')
  await stop()
  if(dirname(dir)===resolve(tmpdir())&&/^xb-persistence-[a-z0-9]+$/i.test(basename(dir)))
    await rm(dir,{recursive:true,force:true,maxRetries:10,retryDelay:300})
}
