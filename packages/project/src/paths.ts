import { lstat,realpath,open,link,rename,unlink } from 'node:fs/promises'
import { resolve,relative,isAbsolute,join,dirname,sep } from 'node:path'
import { randomUUID, createHash } from 'node:crypto'
import { readSource } from '../../documents/src/open'
import {glossary,specs} from './types'

export const digest=(s:string)=>createHash('sha256').update(s).digest('hex')
export const json=(data:unknown)=>JSON.stringify(data,null,2)+'\n'
export const exists=async(path:string)=>lstat(path,{bigint:true}).catch(err=>{
  if(err.code==='ENOENT')return null
  throw err
})
export function relativeName(root:string,path:string){
  const rel=relative(root,resolve(path))
  if(!rel||isAbsolute(rel)||rel==='..'||rel.startsWith('..'+sep))return ''
  return rel.split(sep).join('/')
}
export function checked(name:string,internal=false){
  if(typeof name!=='string'||!name||name.length>4096||/[\\:\x00-\x1f<>"|?*]/.test(name))throw Error('路径无效，请填写项目内的相对路径。')
  const parts=name.split('/')
  for(const part of parts){
    if(!part||/[ .]$/.test(part)||/^(\.git|con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(part))throw Error('路径包含非法名称或上跳。')
  }
  if(!internal&&parts[0].toLowerCase()==='.xbuilder'&&!name.startsWith(specs+'/')&&name!==glossary)throw Error('不能直接修改管理文件。')
  return name
}
// Never follow project links, including directory junctions. Call again at
// publication time because a preview is not a lock.
export async function fileAt(root:string,name:string,internal=false,directory=false){
  const parts=checked(name,internal).split('/')
  if(await realpath(root)!==root)throw Error('项目根目录已变化。')
  let path=root
  for(const [i,part] of parts.entries()){
    path=join(path,part)
    const info=await exists(path)
    if(info?.isSymbolicLink())throw Error('拒绝链接或目录联接 '+name)
    if(i<parts.length-1&&!info?.isDirectory())throw Error('目录不存在 '+part)
    if(i===parts.length-1&&info&&directory&&!info.isDirectory())throw Error('目标不是普通目录 '+name)
    if(i===parts.length-1&&info&&!directory&&(!info.isFile()||info.nlink!==1n))throw Error('须为无别名的普通文件 '+name)
  }
  return path
}
export async function textAt(root:string,name:string):Promise<string|null>{
  const path=await fileAt(root,name,true)
  if(!await exists(path))return null
  const file=await readSource(path)
  return (file.bom?'\ufeff':'')+file.text
}
export async function writeExact(path:string,text:string,replace:boolean,check?:()=>Promise<void>){
  const temp=join(dirname(path),'.xb-'+randomUUID()+'.part')
  const old=await exists(path)
  if(old&&(!old.isFile()||old.nlink!==1n||!(old.mode&0o222n)))throw Error('目标只读或不是独立文件。')
  const handle=await open(temp,'wx',0o600)
  try{
    try{
      await handle.writeFile(text,'utf8')
      if(old&&process.platform!=='win32')await handle.chmod(Number(old.mode&0o777n))
      await handle.sync()
    }finally{await handle.close()}
    await check?.()
    if(replace)await rename(temp,path)
    else await link(temp,path)
  }finally{await unlink(temp).catch(()=>{})}
}
