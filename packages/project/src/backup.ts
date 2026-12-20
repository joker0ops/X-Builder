import { join } from 'node:path'
import { mkdir, readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { assertContext, getContext, type GitContext } from '../../access/src'
import { digest, exists, fileAt, json, textAt, writeExact } from './paths'
import { base, manifest, registryFile, linksFile, glossary } from './types'
import type { Confirmation } from './index'

// A last-known-good copy of management records only. Never restore a document
// tree or grant permissions from a cached copy of the read policy.
const paths=[manifest,registryFile,linksFile,glossary]
async function slot(root:string,storage:string,context:GitContext){
  const stat=await exists(join(root,base))
  if(!stat?.isDirectory()||stat.isSymbolicLink()||!stat.ino||context.kind==='unknown')throw Error('无法确认管理目录身份。')
  const identity=[root,context.branchKey,stat.dev,stat.ino,stat.birthtimeNs].join('\0')
  return join(storage,'metadata',digest(identity)+'.json')
}
export async function checkpoint(root:string,storage:string,context:GitContext,files:string[]){
  const target=await slot(root,storage,context)
  const hash=digest(json(files))
  try{if(JSON.parse(await readFile(target,'utf8')).hash===hash)return}catch{/* First visit or invalid cache. */}
  await mkdir(join(storage,'metadata'),{recursive:true,mode:0o700})
  await writeExact(target,json({files,hash,at:new Date().toISOString()}),true)
}

export async function restoreMetadata(root:string,storage:string,confirm:Confirmation){
  const ctx=await getContext(root)
  const source=await slot(root,storage,ctx)
  if(!await exists(source))throw Error('此目录及分支尚无可用快照。请从备份恢复 .xbuilder 后重开。')
  const {files,hash,at}=JSON.parse(await readFile(source,'utf8'))
  if(!Array.isArray(files)||files.length!==paths.length||files.some(t=>typeof t!=='string')||
    hash!==digest(json(files)))throw Error('本机快照未通过校验。')
  const current=await Promise.all(paths.map(path=>textAt(root,path)))
  const changed=paths.filter((_,i)=>current[i]!==files[i])
  if(changed.length!==1)throw Error('仅支持单个管理文件损坏时恢复，其余文件需与快照一致。')
  const name=changed[0],index=paths.indexOf(name),before=current[index]
  if(before){
    let parsed
    try{parsed=JSON.parse(before.replace(/^\ufeff/,''))}catch{/* Invalid JSON can be restored. */}
    if(parsed?.version!==undefined&&parsed.version!==1)throw Error('禁止用旧快照覆盖其他版本。')
    if(name===manifest&&parsed?.projectId&&parsed.projectId!==JSON.parse(files[0]).projectId)
      throw Error('项目身份不同，不能恢复。')
  }
  const isolated=source+'.'+randomUUID()+'.damaged'
  if(!await confirm('恢复管理文件？',name+'\n本机快照 '+at+(before===null?'':'\n保留损坏原件至 '+isolated)))return false
  if(before!==null)await writeExact(isolated,before,false)
  await writeExact(await fileAt(root,name,true),files[index],before!==null,async()=>{
    await assertContext(root,ctx.key)
    if(source!==await slot(root,storage,ctx))throw Error('管理目录已更换。')
    for(const [i,path] of paths.entries()){
      if(await textAt(root,path)!==current[i])throw Error('确认期间管理文件发生变化，请重新检查。')
    }
  })
  return true
}
