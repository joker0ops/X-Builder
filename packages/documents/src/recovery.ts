import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir, open, readdir, readFile, rename, unlink } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import type { SourceFile } from './open'

export type Recovery = {id:string,name:string,base:SourceFile|null,text:string,updated:number,scope?:string}
const digest=(s:string) => createHash('sha256').update(s).digest('hex')
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
const maxBytes=112*1024*1024
function check(d:Recovery) {
  if(!d || !uuid.test(d.id) || typeof d.name!=='string' || typeof d.text!=='string' || !Number.isSafeInteger(d.updated))
    throw Error('无效恢复稿。')
  const b=d.base
  if(b!==null && (!b || typeof b.path!=='string'|| !isAbsolute(b.path) || typeof b.text!=='string' ||
    typeof b.key!=='string' || typeof b.bom!=='boolean' || typeof b.name!=='string' || typeof b.eol!=='string' ||
    !Number.isSafeInteger(b.size) || digest((b.bom?'\ufeff':'')+b.text)!==b.hash))
    throw Error('恢复稿的基础文件无效。')
}

export class RecoveryStore {
  damaged=0
  private tail=Promise.resolve()
  constructor(private dir:string){}
  private serial(job:()=>Promise<void>){
    const next=this.tail.then(job)
    this.tail=next.catch(()=>{})
    return next
  }
  private async prepare(){
    await mkdir(this.dir,{recursive:true,mode:0o700})
    const info=await lstat(this.dir)
    if(!info.isDirectory() || info.isSymbolicLink())throw Error('恢复目录不安全。')
  }
  async list():Promise<Recovery[]>{
    const items:Recovery[]=[]
    await this.serial(async()=>{
      await this.prepare()
      this.damaged=0
      for(const f of await readdir(this.dir,{withFileTypes:true})){
        if(!f.name.endsWith('.json')||!uuid.test(f.name.slice(0,-5)))continue
        const path=join(this.dir,f.name)
        try{
          const info=await lstat(path)
          if(!info.isFile()||info.isSymbolicLink()||info.size>maxBytes)throw Error('无效记录。')
          const row=JSON.parse(await readFile(path,'utf8'))
          if(row.version!==1||row.draft.id+'.json'!==f.name||digest(JSON.stringify(row.draft))!==row.hash)
            throw Error('恢复稿校验失败。')
          check(row.draft)
          items.push(row.draft)
        }catch{this.damaged++}
      }
    })
    return items.sort((a,b)=>b.updated-a.updated)
  }
  put(draft:Recovery) {
    return this.serial(async()=>{
      check(draft)
      const bytes=JSON.stringify({version:1,draft,hash:digest(JSON.stringify(draft))})
      if(Buffer.byteLength(bytes)>maxBytes)throw Error('恢复文件超过容量限制。')
      await this.prepare()
      const temp=join(this.dir,randomUUID()+'.tmp')
      const handle=await open(temp,'wx',0o600)
      try{
        try{await handle.writeFile(bytes);await handle.sync()}finally{await handle.close()}
        await rename(temp,join(this.dir,draft.id+'.json'))
      } catch(err){
        await unlink(temp).catch(()=>{})
        throw err
      }
    })
  }
  remove(id:string){
    return this.serial(async()=>{
      if(!uuid.test(id))throw Error('无效恢复 ID。')
      await this.prepare()
      await unlink(join(this.dir,id+'.json')).catch(err=>{if(err.code!=='ENOENT')throw err})
    })
  }
}
