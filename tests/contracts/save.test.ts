import {test,type TestContext} from 'node:test'
import assert from 'node:assert/strict'
import {tmpdir} from 'node:os'
import {basename,dirname,join,resolve} from 'node:path'
import {chmod,link,mkdtemp,readFile,readdir,rm,unlink,utimes,stat,writeFile} from 'node:fs/promises'
import {readSource} from '../../packages/documents/src/open'
import {saveSource,SaveConflict} from '../../packages/documents/src/save'
async function fixture(t:TestContext,text='old'){
  const dir=await mkdtemp(join(tmpdir(),'xb-save-'))
  t.after(async()=>{if(dirname(dir)===resolve(tmpdir())&&/^xb-save-[a-z0-9]+$/i.test(basename(dir)))
    await rm(dir,{recursive:true,force:true,maxRetries:3})})
  const file=join(dir,'销售 表.md')
  await writeFile(file,text)
  return {file,dir,base:await readSource(file)}
}
test('TC-F03 same size and mtime replacement rejected, including after staging',async t=>{
  const {file,base,dir}=await fixture(t)
  const meta=await stat(file)
  await assert.rejects(saveSource(file,'user',base,async phase=>{
    if(phase==='beforeReplace'){await writeFile(file,'new');await utimes(file,meta.atime,meta.mtime)}
  }),SaveConflict)
  assert.equal(await readFile(file,'utf8'),'new')
  assert.deepEqual(await readdir(dir),[basename(file)])
  await unlink(file)
  await assert.rejects(saveSource(file,'again',base),SaveConflict)
})
test('TC-F01 new files and copies never clobber an existing destination',async t=>{
  const {file,base,dir}=await fixture(t)
  const to=join(dir,'new.txt')
  await saveSource(to,'copy',base)
  await assert.rejects(saveSource(to,'test',null),SaveConflict)
  await assert.rejects(saveSource(to,'test',base),SaveConflict)
  await assert.rejects(saveSource(file,'test',null),SaveConflict)
  assert.equal(await readFile(to,'utf8'),'copy')
  assert.equal(await readFile(file,'utf8'),'old')
})
test('TC-F02 BOM and mixed newlines survive local edits, insertion and exact no-op',async t=>{
  const {file,base}=await fixture(t,'\ufeffa\r\nb\nc\rd')
  assert.equal((await saveSource(file,'a\nb\nc\nd',base)).hash,base.hash)
  let current=await saveSource(file,'a\nx\nc\nd',base)
  assert.equal(await readFile(file,'utf8'),'\ufeffa\r\nx\nc\rd')
  current=await saveSource(file,'abc\na\nx\nc\nd',current)
  assert.equal(await readFile(file,'utf8'),'\ufeffabc\r\na\r\nx\nc\rd')
  assert.equal(current.bom,true)
})
test('TC-F04 readonly, linked and oversized files refuse unsafe writes',async t=>{
  const {file,base,dir}=await fixture(t)
  await chmod(file,0o444)
  try{await assert.rejects(saveSource(file,'test',base),/只读/)}finally{await chmod(file,0o644)}
  await assert.rejects(saveSource(file,'x'.repeat(8*1024*1024+1),base),/8 MiB/)
  await link(file,join(dir,'other.txt'))
  await assert.rejects(saveSource(file,'test',base),/链接/)
  assert.equal(await readFile(file,'utf8'),'old')
})
for(const stage of ['written','beforeReplace','replaced'] as const){
  test('TC-F04 injected failure at '+stage+' leaves only full bytes',async t=>{
    const {file,dir,base}=await fixture(t)
    await assert.rejects(saveSource(file,'new file',base,async step=>{
      if(stage===step) throw Error('simulated failure')
    }),/simulated failure/)
    assert.equal(await readFile(file,'utf8'),stage==='replaced'?'new file':'old')
    assert.deepEqual(await readdir(dir),[basename(file)])
  })
}

