import {test,type TestContext} from 'node:test'
import {strict as assert} from 'node:assert'
import {mkdtemp,rm,readFile,writeFile,mkdir,readdir,unlink,rename} from 'node:fs/promises'
import {resolve,dirname,basename,join} from 'node:path'
import {tmpdir} from 'node:os'
import {initialize,Project} from '../../packages/project/src'
import {specs,glossary,graphFile,manifest} from '../../packages/project/src/types'
import {restoreMetadata} from '../../packages/project/src/backup'
import {fileAt} from '../../packages/project/src/paths'
import {locate,projectGraph,impact,replaceRefs} from '../../packages/project/src/graph'

async function sandbox(t:TestContext){
  const temp=await mkdtemp(join(tmpdir(),'xb-project-'))
  const root=join(temp,'同名项目'),cache=join(temp,'local')
  const confirm=async()=>true
  const open=()=>Project.open(root,cache,{confirm})
  t.after(async()=>{if(dirname(temp)===resolve(tmpdir())&&/^xb-project-\w+$/.test(basename(temp)))await rm(temp,{recursive:true,force:true,maxRetries:5})})
  return {temp,root,open,confirm,cache}
}
test('TC-P01 cancellation, create nonexistent path, reopen without scan',async t=>{
  const {root,open,confirm}=await sandbox(t)
  assert.equal(await initialize(root,async()=>false),false)
  await assert.rejects(readdir(root))
  await initialize(root,confirm)
  const a=await open()
  await writeFile(join(root,'外部资料.md'),'原件')
  await initialize(root,async()=>{throw Error('unexpected')})
  const b=await open()
  assert.equal(a.info.projectId,b.info.projectId)
  assert.deepEqual(b.view.terms,[])
  assert.deepEqual(b.view.docs.map(d=>d.path),[glossary])
  assert.deepEqual(b.view.edges,[])
})
test('TC-P02 non-directory, non-empty directory, newer metadata, path traversal',async t=>{
  const {root,open,confirm}=await sandbox(t)
  await mkdir(root)
  await writeFile(join(root,'.xbuilder'),'original')
  await assert.rejects(open())
  assert.equal(await readFile(join(root,'.xbuilder'),'utf8'),'original')
  await rename(join(root,'.xbuilder'),join(root,'old.txt'))
  await initialize(root,confirm)
  assert.equal(await readFile(join(root,'old.txt'),'utf8'),'original')
  for(const p of ['../a','c:/file','docs/.git/HEAD','a:s','a\\\\b','.xbuilder/project.json','./a'])await assert.rejects(fileAt(root,p))
  await writeFile(join(root,manifest),'{"version":2}')
  await assert.rejects(open(),/未知项目版本/)
  assert.equal(await readFile(join(root,manifest),'utf8'),'{"version":2}')
  await writeFile(join(root,manifest),'{')
  await assert.rejects(open())
})
test('TC-P02 local metadata recovery refuses new versions, identity swaps and concurrent edits',async t=>{
  const {root,open,cache,confirm}=await sandbox(t)
  await initialize(root,confirm)
  const p=await open()
  const file=join(root,manifest),original=await readFile(file,'utf8')
  await writeFile(file,'{"version":2}')
  await assert.rejects(restoreMetadata(root,cache,confirm),/其他版本/)
  await writeFile(file,'{"projectId":"different"}')
  await assert.rejects(restoreMetadata(root,cache,confirm),/身份不同/)
  await writeFile(file,'{')
  assert.equal(await restoreMetadata(root,cache,async()=>false),false)
  assert.equal(await readFile(file,'utf8'),'{')
  await assert.rejects(restoreMetadata(root,cache,async()=>{await writeFile(file,'{x');return true}),/确认期间/)
  assert.equal(await readFile(file,'utf8'),'{x')
  assert.equal(await restoreMetadata(root,cache,confirm),true)
  assert.equal(await readFile(file,'utf8'),original)
  assert.equal((await open()).info.projectId,p.info.projectId)
})
test('TC-P03/S02/S03 registered references survive staged interruption, rollback, resume, undo and recovery',async t=>{
  const {root,open,confirm}=await sandbox(t)
  await initialize(root,confirm)
  let p=await open()
  const text='\ufeff[目标](目标.json)\r\n保留正文\r\n'
  const dest=specs+'/目标 2.json'
  const doc=await p.create('目标.json','{"a/b":1}')
  await p.create('入口.md',text)
  await p.link(doc.id,p.match('入口.md')!.id,'/a~1b','保留正文','说明')
  assert.equal(p.view.edges.length,2)
  assert.equal(p.view.edges.filter(e=>e.status==='ok').length,2)
  const graph=await readFile(join(root,graphFile),'utf8')
  await unlink(join(root,graphFile))
  await p.rebuild()
  assert.equal(await readFile(join(root,graphFile),'utf8'),graph)
  await p.rebuild()
  assert.equal(await readFile(join(root,graphFile),'utf8'),graph)
  const interrupt=(step:number)=>{if(step===2)throw Error('模拟中断')}
  await assert.rejects(p.move(doc.id,dest,true,false,interrupt),/模拟中断/)
  p=await open()
  assert(p.view.pending)
  await p.recover('rollback')
  assert.equal(await readFile(join(root,'入口.md'),'utf8'),text)
  await assert.rejects(readFile(join(root,dest)))
  await assert.rejects(p.move(doc.id,dest,true,false,interrupt),/模拟中断/)
  p=await open()
  await p.recover('resume')
  assert.equal(p.match(dest)?.id,doc.id)
  assert((await readFile(join(root,'入口.md'),'utf8')).includes('%20'))
  assert.equal(p.view.edges.filter(e=>e.status==='ok').length,2)
  await p.recover('undo')
  assert.equal(p.match('目标.json')?.id,doc.id)
  assert.equal(await readFile(join(root,'入口.md'),'utf8'),text)
  const copy=await p.create('副本.json','{"a/b":1}')
  assert.notEqual(copy.id,doc.id)
  await p.remove(doc.id)
  assert(p.doc(doc.id).deleted)
  await p.restore(doc.id)
  assert.equal(p.match('目标.json')?.id,doc.id)
  assert.equal(await readFile(join(root,'目标.json'),'utf8'),'{"a/b":1}')
})
test('TC-S03 only rewrite local destinations, skipping literals and fenced samples',()=>{
  const example='`[示例](a.md)`\n\\[示例](a.md)\n~~~\n[示例](a.md)\n~~~\n'
  const body=example+'[正文](a.md#标题)'
  assert.equal(replaceRefs(body,'说明.md','a.md','b.md'),example+'[正文](b.md#标题)')
  assert.equal(locate('说明.md',body,'@9999'),undefined)
  const source='{"pages":[{"nodes":[{"id":"a","src":"旧#图.XDIAGRAM"}]}]}'
  assert.equal(replaceRefs(source,'图.XDIAGRAM','旧#图.XDIAGRAM','新图.XDIAGRAM'),source.replace('旧#图','新图'))
})
test('TC-P04/S03 external move requires explicit exact content, refuses root swap',async t=>{
  const {temp,root,open,confirm}=await sandbox(t)
  await initialize(root,confirm)
  const p=await open()
  const doc=await p.create('n.md','正文')
  await rename(join(root,'n.md'),join(root,'m.md'))
  await writeFile(join(root,'x.md'),'正文。')
  await assert.rejects(p.move(doc.id,'x.md',false,true))
  await p.move(doc.id,'m.md',false,true)
  assert.equal(p.match('m.md')?.id,doc.id)
  await rename(root,join(temp,'原件'))
  await initialize(root,confirm)
  await assert.rejects(p.guard())
})
test('TC-S01 terms by stable ID, cross-domain labels, deletion impact; source ranges',async t=>{
  const {root,cache,confirm}=await sandbox(t)
  await initialize(root,confirm)
  let approve=true
  const p=await Project.open(root,cache,{confirm:async()=>approve})
  const table=JSON.parse(await readFile(join(root,glossary),'utf8'))
  table.rows=['支付','仓库'].map((domain,i)=>({id:'term'+i,cells:{domain,name:'确认',definition:domain+'状态'}}))
  await writeFile(join(root,glossary),JSON.stringify(table))
  const doc=await p.create('接口.json','{"数量":2}')
  const ref=p.match(glossary)!
  await p.link(doc.id,ref.id,'/数量','term0','术语')
  assert.equal(p.view.terms.length,2)
  table.rows[0].cells.name='已到账'
  await writeFile(join(root,glossary),JSON.stringify(table))
  await p.rebuild()
  assert.equal(p.view.edges[0].status,'ok')
  table.rows.shift()
  approve=false
  await assert.rejects(p.protectGlossary(JSON.stringify(table)),/取消/)
  assert.deepEqual(impact(p.view.edges,ref.id),[doc.id])
  assert.deepEqual(locate('a.json','{"x":[0]}','/x/0'),{start:6,end:7})
  assert.deepEqual(projectGraph([],new Map(),[]),[])
})
test('TC-P03 new folder undo will not remove a document added outside the application',async t=>{
  const {root,open,confirm}=await sandbox(t)
  await initialize(root,confirm)
  const p=await open()
  await p.folder('空文件夹')
  await p.recover('undo')
  await assert.rejects(readdir(join(root,'空文件夹')))
  await p.recover('undo')
  const file=join(root,'空文件夹','记录.md')
  await writeFile(file,'正文')
  await assert.rejects(p.recover('undo'),/已有内容/)
  assert.equal(await readFile(file,'utf8'),'正文')
  assert.equal((await open()).view.pending,undefined)
})
