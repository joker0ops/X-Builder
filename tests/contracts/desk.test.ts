import { strict as assert } from 'node:assert'
import { test, type TestContext } from 'node:test'
import { tmpdir } from 'node:os'
import { join, dirname, basename, resolve } from 'node:path'
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises'
import { Desk, type DeskHost } from '../../apps/desktop/main/desk'
import { RecoveryStore } from '../../packages/documents/src/recovery'
import { saveSource } from '../../packages/documents/src/save'

async function setup(t:TestContext, override:Partial<DeskHost> = {}) {
  const dir = await mkdtemp(join(tmpdir(),'xb-desk-'))
  const store = new RecoveryStore(join(dir,'recovery'))
  const host:DeskHost = {
    store, save:saveSource, pick:async()=>null, confirm:async()=>false, onClose:async()=>'cancel',
    ...override,
  }
  const desk = new Desk(()=>{}, host)
  await desk.init()
  t.after(async()=>{
    desk.dispose()
    if(dirname(dir)===resolve(tmpdir()) && /^xb-desk-\w+$/.test(basename(dir))) await rm(dir,{force:true,recursive:true,maxRetries:4})
  })
  return {desk,dir,store,host}
}

test('TC-U03 closing other tabs is cancellable and keeps the requested tab',async t=>{
  const {desk,dir,host}=await setup(t)
  const paths=['one','two','three'].map(name=>join(dir,name+'.txt'))
  for(const path of paths)await writeFile(path,'base')
  await desk.open(paths)
  const {tabs}=desk.state()
  desk.edit(tabs[2].id,'draft')
  await desk.close(tabs[1].id,true)
  assert.deepEqual(desk.state().tabs.map(t=>t.path),paths)
  host.onClose=async()=>'discard'
  await desk.close(tabs[1].id,true)
  assert.deepEqual(desk.state().tabs.map(t=>t.path),[paths[1]])
  assert.equal(desk.state().activeId,tabs[1].id)
  await desk.reopen()
  assert.equal(desk.state().text,'base')
  assert.equal(desk.state().tabs[1].path,paths[2])
})

test('TC-F03 reread and re-open cannot override local edits, stale decisions cannot overwrite disk',async t=>{
  const {desk,dir}=await setup(t)
  const name=join(dir,'报告.md')
  await writeFile(name,'AAA')
  await desk.open([name])
  const id=desk.state().activeId!
  await writeFile(name,'BBB')
  await desk.check()
  assert.equal(desk.state().text,'BBB')
  desk.edit(id,'CCC')
  await writeFile(name,'DDD')
  await desk.open([name])
  assert.equal(desk.state().tabs.length,1)
  assert.deepEqual(desk.state().conflict,{base:'BBB',disk:'DDD'})
  assert.equal(desk.state().text,'CCC')
  await writeFile(name,'EEE')
  await desk.resolve('mine')
  assert.equal(await readFile(name,'utf8'),'EEE')
  assert.equal(desk.state().conflict?.disk,'EEE')
  await desk.resolve('dismiss')
  assert.equal(desk.state().text,'CCC')
  await desk.save()
  assert.equal(desk.state().conflict?.disk,'EEE')
  await desk.resolve('disk')
  assert.equal(desk.state().text,'EEE')
  assert(!desk.state().tabs[0].dirty)
})

test('TC-F04 typing during a save stays dirty, failure and canceled close retain content',async t=>{
  const {desk,dir,host}=await setup(t)
  const name=join(dir,'a.txt')
  await writeFile(name,'old')
  await desk.open([name])
  const id=desk.state().activeId!
  desk.edit(id,'first')
  host.save=(path,text,base)=>saveSource(path,text,base,async step=>{
    if(step==='written') desk.edit(id,'second')
  })
  await desk.save()
  assert.equal(await readFile(name,'utf8'),'first')
  assert.equal(desk.state().text,'second')
  assert(desk.state().tabs[0].dirty)
  host.save=async()=>{throw Error('模拟磁盘已满')}
  await desk.save()
  assert.match(desk.state().error!,/磁盘已满/)
  await desk.close()
  assert.equal(desk.state().text,'second')
  assert.equal(await readFile(name,'utf8'),'first')
  desk.edit(id,'first')
  assert(!desk.state().tabs[0].dirty)
})

test('TC-F03 stale renderer edit after external reload requires a new decision',async t=>{
  const {desk,dir}=await setup(t)
  const file=join(dir,'base.txt')
  await writeFile(file,'A')
  await desk.open([file])
  const {id,generation}=desk.state().tabs[0]
  await writeFile(file,'B')
  await desk.check()
  desk.edit(id,'A+local',generation)
  assert.deepEqual(desk.state().conflict,{base:'A',disk:'B'})
  const choice=desk.resolve('disk')
  desk.edit(id,'A+late')
  await choice
  assert.equal(desk.state().text,'A+late')
  assert.equal(await readFile(file,'utf8'),'B')
  await desk.save()
  assert.equal(await readFile(file,'utf8'),'B')
  assert(desk.state().conflict)
})

test('TC-F04 repeated saves share one disk replacement and keep the same saved bytes',async t=>{
  let replacements=0
  const {desk,dir}=await setup(t,{
    save:(path,text,base)=>saveSource(path,text,base,async step=>{if(step==='replaced')replacements++})
  })
  const file=join(dir,'repeat.md')
  await writeFile(file,'A')
  await desk.open([file])
  desk.edit(desk.state().activeId!,'B')
  await Promise.all([desk.save(),desk.save(),desk.save()])
  assert.equal(replacements,1)
  assert.equal(await readFile(file,'utf8'),'B')
  assert.equal(desk.state().tabs[0].dirty,false)
})

test('TC-F05 crash snapshot covers two entries and survives an external rewrite',async t=>{
  const {desk,dir,host,store}=await setup(t)
  const file=join(dir,'合同.md')
  await writeFile(file,'abc\r\n')
  await desk.open([file])
  desk.edit(desk.state().activeId!,'abc\nrestored')
  desk.newText()
  desk.edit(desk.state().activeId!,'untitled')
  await desk.flushAll()
  desk.dispose()
  await writeFile(file,'external')
  const next=new Desk(()=>{},host)
  t.after(()=>next.dispose())
  await next.init()
  assert.equal(next.state().recoveries.length,2)
  for(const draft of next.state().recoveries) {
    await next.recover(draft.id,'restore')
    if(draft.path) {
      assert.deepEqual(next.state().conflict,{base:'abc\n',disk:'external'})
      await next.resolve('dismiss')
      assert.equal(next.state().text,'abc\nrestored')
    } else assert.equal(next.state().text,'untitled')
  }
  assert.equal((await store.list()).length,2)
  assert.equal(await readFile(file,'utf8'),'external')
  await next.closeAll()
  assert.equal(next.state().tabs.length,2)
  host.onClose=async()=>'discard'
  await next.closeAll()
  assert.equal(next.state().tabs.length,0)
  assert.equal((await store.list()).length,0)
})

test('TC-F01 export is independent and saving as another open file is refused',async t=>{
  const {desk,dir,host}=await setup(t)
  const one=join(dir,'stock.txt'),two=join(dir,'order.json')
  await writeFile(one,'A')
  await writeFile(two,'{}')
  await desk.open([two,one])
  const id=desk.state().activeId!
  desk.edit(id,'B')
  host.pick=async()=>two
  host.confirm=async()=>true
  await desk.save(true)
  assert.match(desk.state().error!,/已打开/)
  assert.equal(await readFile(two,'utf8'),'{}')
  const copy=join(dir,'copy.txt')
  host.pick=async()=>copy
  await desk.save(true,true)
  assert.equal(await readFile(copy,'utf8'),'B')
  assert.equal(await readFile(one,'utf8'),'A')
  assert.equal(desk.state().tabs[1].path,one)
  assert.equal(desk.state().tabs[1].dirty,true)
})

test('TC-G06 / TC-T05 newer native formats are read-only',async t=>{
  const {desk,dir}=await setup(t)
  for(const [format,ext] of [['diagram','xdiagram'],['table','xtable']]){
    const path=join(dir,'future.'+ext)
    const data=JSON.stringify({format:'x-builder.'+format,version:2})
    await writeFile(path,data)
    await desk.open([path])
    assert.equal(desk.state().tabs.at(-1)?.readOnly,true)
    desk.edit(desk.state().activeId!,'bad',0)
    await desk.save()
    assert.equal(desk.state().text,data)
    assert.equal(await readFile(path,'utf8'),data)
  }
})
