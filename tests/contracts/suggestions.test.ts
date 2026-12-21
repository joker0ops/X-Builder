import {test,type TestContext} from 'node:test'
import {strict as assert} from 'node:assert'
import {mkdtemp,readFile,rename,rm,writeFile} from 'node:fs/promises'
import {basename,dirname,join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {initialize,Project} from '../../packages/project/src'
import {linksFile,registryFile,specs} from '../../packages/project/src/types'
import {newTable} from '../../packages/table/src'

async function fixture(t:TestContext){
  const parent=resolve(tmpdir()),temp=await mkdtemp(join(parent,'xb-suggest-'))
  t.after(async()=>{
    if(dirname(temp)===parent&&/^xb-suggest-\w+$/.test(basename(temp)))await rm(temp,{recursive:true,force:true,maxRetries:5})
  })
  const root=join(temp,'项目'),cache=join(temp,'cache')
  await initialize(root,async()=>true)
  let allow=true
  const open=()=>Project.open(root,cache,{confirm:async()=>allow})
  const p=await open()
  const read=(path:string)=>readFile(join(root,path),'utf8')
  const write=(path:string,value:string)=>writeFile(join(root,path),value)
  return {root,p,open,read,write,confirm:(next:boolean)=>{allow=next}}
}
test('TC-A03 link suggestion stages a unique pair, preserves the binding ID and rejects changed endpoints',async t=>{
  const {p,read,write}=await fixture(t)
  const a=await p.create('规则.md','审核\n确认\n审核'),b=await p.create('状态.json','{"状态":"通过"}')
  const make=(source:string)=>p.suggestLink(a.id,b.id,source,'/状态','依赖')
  await assert.rejects(make('审核'))
  await assert.rejects(p.suggestLink(a.id,b.id,'确认','/缺失','依赖'))
  const raw=await read(linksFile)
  const edit=await make('确认')
  assert(edit.kind==='link')
  const state=()=>p.suggestionState(edit)
  assert.equal(await state(),'absent')
  assert.equal(await read(linksFile),raw)
  await p.saveSuggestion(edit,false)
  assert.equal(await state(),'present')
  assert.equal(p.view.edges[0].status,'ok')
  await assert.rejects(make('确认'))
  await p.saveSuggestion(edit,true)
  assert.equal(await state(),'absent')
  assert.equal(await read(linksFile),raw)
  await p.saveSuggestion(edit,false)
  assert.equal(p.view.edges[0].id,edit.item.id)
  await write(a.path,'确认')
  assert.equal(await state(),'unknown')
  await p.rebuild()
  assert.equal(await state(),'unknown')
  await assert.rejects(p.saveSuggestion(edit,true),{code:'BASE_CHANGED'})
})
test('TC-A03 new document checks the original file, protects names, requires confirmation and keeps a restorable copy',async t=>{
  const {p,read,write,open,confirm}=await fixture(t)
  const before=await read(registryFile),source='\ufeff# 初稿\r\n'
  const s=await p.suggestNew('草稿.md',source)
  assert(s.kind==='new')
  const state=()=>p.suggestionState(s)
  assert.equal(s.path,specs+'/草稿.md')
  assert.equal(await state(),'absent')
  assert.equal(await read(registryFile),before)
  await assert.rejects(read(s.path),{code:'ENOENT'})
  await assert.rejects(p.saveSuggestion({...s},false))
  await p.saveSuggestion(s,false)
  assert.equal(await state(),'present')
  assert.equal(await read(s.path),source)
  assert.equal(p.match(s.path)?.id,s.id)
  await assert.rejects(p.suggestNew('草稿.md','其他内容'))
  confirm(false)
  await assert.rejects(p.saveSuggestion(s,true),/已取消/)
  assert.equal(await read(s.path),source)
  confirm(true)
  await p.saveSuggestion(s,true)
  assert.equal(await state(),'absent')
  await assert.rejects(read(s.path),{code:'ENOENT'})
  await p.saveSuggestion(s,false)
  assert.equal(p.match(s.path)?.id,s.id)
  await p.saveSuggestion(s,true)
  const reopened=await open()
  await reopened.restore(s.id)
  assert.equal(await read(s.path),source)
  await write(s.path,'外部编辑')
  assert.equal(await state(),'unknown')
  await assert.rejects(p.saveSuggestion(s,true))
  assert.equal(await read(s.path),'外部编辑')
})
test('TC-A03 no clobber on a raced create, byte-identical replacement or a new inbound reference',async t=>{
  const {p,root,read,write}=await fixture(t)
  const a=await p.suggestNew('样本.json','{}')
  assert(a.kind==='new')
  await write(a.path,'{"other":1}')
  await assert.rejects(p.saveSuggestion(a,false))
  assert.equal(await read(a.path),'{"other":1}')
  const b=await p.suggestNew('补充.md','文档')
  assert(b.kind==='new')
  await p.saveSuggestion(b,false)
  await rename(join(root,b.path),join(root,'旧版.md'))
  await write(b.path,b.text)
  assert.equal(await p.suggestionState(b),'unknown')
  await assert.rejects(p.saveSuggestion(b,true))
  const c=await p.suggestNew('规则.md','订单规则')
  assert(c.kind==='new')
  await p.saveSuggestion(c,false)
  await p.create('说明.md','[规则]('+c.path+')')
  assert.equal(await p.suggestionState(c),'unknown')
  await assert.rejects(p.saveSuggestion(c,true))
  assert.equal(await read(c.path),c.text)
  const later=await p.suggestNew('后续.md','草稿')
  assert(later.kind==='new')
  await p.create('断链.md','[缺失]('+later.path+')')
  await assert.rejects(p.saveSuggestion(later,false),{code:'BASE_CHANGED'})
  await assert.rejects(read(later.path),{code:'ENOENT'})
})
test('TC-A03 malformed specs, untrusted links and unsafe paths never enter the project',async t=>{
  const {p,read}=await fixture(t)
  const before=await read(registryFile)
  const d={format:'x-builder.diagram',version:1,pages:[{id:'p',name:'图',nodes:[],edges:[]}]}
  const table=newTable()
  for(const [name,body] of [['订单.json','{"订单号":12345678901234567890}'],['说明.jsonc','{\n// 状态\n}'],
    ['新图.xdiagram',JSON.stringify(d)],['新表.xtable',JSON.stringify(table)]]){
    assert.equal(await p.suggestionState(await p.suggestNew(name,body)),'absent')
  }
  table.rows[0].cells.c1='term:unknown'
  for(const [name,body] of [['../文件.md','正文'],['C:\\文件.md','内容'],['a/b.md','内容'],['.md',''],['CON.md',''],
    ['脚本.js',''],['a.json','{"a":1,"a":2}'],['错误.xdiagram','{}'],['未知.xtable',JSON.stringify(table)],
    ['越界.md','[链接](../../other.txt)'],['资源.md','![图](https://example.invalid/pic.png)'],['a.json','/* note */{}']]){
    await assert.rejects(p.suggestNew(name,body),name)
  }
  assert.equal(await read(registryFile),before)
})
