import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {dirname,join,resolve,basename} from 'node:path'
import {tmpdir} from 'node:os'
import {test} from 'node:test'
import {mkdtemp,writeFile,rm,readFile} from 'node:fs/promises'
import {RecoveryStore} from '../../packages/documents/src/recovery'

test('TC-F05 preserve damaged drafts and reject unsafe IDs, serialize writes',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'xb-draft-'))
  t.after(async()=>{if(dirname(dir)===resolve(tmpdir()) && /^xb-draft-[a-z0-9]+$/i.test(basename(dir)))await rm(dir,{recursive:true,force:true})})
  const draft={id:randomUUID(),name:'甲.txt',text:'hello',base:null,updated:Date.now()}
  const store=new RecoveryStore(dir)
  await assert.rejects(store.put({...draft,id:'../test'}))
  await assert.rejects(store.remove('../test'))
  const bad=join(dir,randomUUID()+'.json')
  await writeFile(bad,'broken')
  const later={...draft,text:'new'}
  await Promise.all([store.put(draft),store.put(later)])
  const reopened=new RecoveryStore(dir)
  assert.deepEqual(await reopened.list(),[later])
  assert.equal(reopened.damaged,1)
  await store.remove(draft.id)
  assert.deepEqual(await reopened.list(),[])
  assert.equal(await readFile(bad,'utf8'),'broken')
})

