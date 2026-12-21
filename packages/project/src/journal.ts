import {join} from 'node:path'
import {mkdir,readFile,unlink,rmdir,readdir} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import {digest,json,exists,textAt,fileAt,writeExact,checked} from './paths'
import {registryFile,linksFile,graphFile} from './types'

export type Edit={path:string,directory?:boolean,before:string|null,after:string|null}
type Batch={id:string,context:string,title:string,changes:Edit[]}
export type Guard=()=>Promise<void>

export class Journal{
  constructor(private root:string,private dir:string,private context:string,private guard:Guard){}
  private async record(name:string,batch:Batch){
    await mkdir(this.dir,{recursive:true,mode:0o700})
    const path=join(this.dir,name)
    await writeExact(path,json({digest:digest(json(batch)),batch}),name==='last.json')
  }
  async load(name='pending.json'):Promise<Batch|undefined>{
    const path=join(this.dir,name)
    const info=await exists(path)
    if(!info)return
    if(!info.isFile()||info.size>160*1024*1024)throw Error('恢复日志无效，已保留备份。')
    const data=JSON.parse(await readFile(path,'utf8'))
    const batch:Batch=data.batch
    if(batch.context!==this.context||data.digest!==digest(json(batch))||!Array.isArray(batch.changes))throw Error('恢复上下文或日志校验失败。')
    for(const item of batch.changes){
      if(item.directory){
        checked(item.path)
        if(![item.before,item.after].every(v=>v===null||v===''))throw Error('目录恢复数据无效。')
      }
      checked(item.path,[registryFile,linksFile,graphFile].includes(item.path))
      if(![item.before,item.after].every(t=>t===null||typeof t==='string'))throw Error('恢复内容无效。')
    }
    return batch
  }
  async start(title:string,edits:Edit[],hook?:(step:number)=>void){
    const changes=edits.filter(e=>e.before!==e.after)
    if(!changes.length)return
    if(await this.load())throw Error('有未完成的项目操作，请先恢复。')
    await this.guard()
    const batch={title,id:randomUUID(),context:this.context,changes}
    if(Buffer.byteLength(json(batch))>120*1024*1024)throw Error('批量操作过大，请拆分后重试。')
    const seen=new Set<string>()
    for(const change of changes){
      const key=process.platform==='linux'?change.path:change.path.toLowerCase()
      if(seen.has(key))throw Error('同一文件不能重复修改。')
      seen.add(key)
      if(change.after!==null&&Buffer.byteLength(change.after)>8388608)throw Error('文档超过 8 MiB。')
      await this.check(change,change.before)
    }
    await this.record('pending.json',batch)
    try{await this.complete(false,hook)}catch(error){
      if(title==='保存提案批次'&&(await this.load())?.id===batch.id){
        try{await this.complete(true)}catch{
          throw Error('提案保存和回滚均未完成。请保留恢复日志，将编辑另存到项目外，关闭相关标签后在项目面板恢复或回滚。')
        }
        throw Object.assign(Error('提案保存中断，已恢复磁盘原件。编辑内容留在标签中。',{cause:error}),{code:'BATCH_ROLLED_BACK'})
      }
      throw error
    }
  }
  private async read(edit:Edit){
    if(!edit.directory)return textAt(this.root,edit.path)
    const dir=await fileAt(this.root,edit.path,false,true)
    if(!await exists(dir))return null
    if((await readdir(dir)).length)throw Error('文件夹已有内容，不能撤销 '+edit.path)
    return ''
  }
  private async check(edit:Edit,expected:string|null){
    const name=edit.path
    const info=await exists(await fileAt(this.root,name,!edit.directory,edit.directory))
    if(info&&!(info.mode&0o222n))throw Error('只读文件 '+name)
    if(await this.read(edit)!==expected)throw Error('文件已变化，停止写入 '+name)
  }
  // Recovery infers progress from exact prior/next bytes, including a crash
  // between publishing a file and recording the following step.
  async complete(rollback:boolean,hook?:(step:number)=>void){
    const batch=await this.load()
    if(!batch)throw Error('没有待恢复的操作。')
    const work=rollback?[...batch.changes].reverse():batch.changes
    let step=0
    for(const edit of work){
      const {path}=edit
      const prev=rollback?edit.after:edit.before
      const next=rollback?edit.before:edit.after
      await this.guard()
      if(await this.read(edit)===next)continue
      const target=await fileAt(this.root,path,!edit.directory,edit.directory)
      const verify=async()=>{await this.guard();await this.check(edit,prev)}
      if(edit.directory){
        await verify()
        if(next===null)await rmdir(target)
        else await mkdir(target)
      }else if(next===null){await verify();await unlink(target)}
      else await writeExact(target,next,prev!==null,verify)
      if(await this.read(edit)!==next)throw Error('落盘校验失败，请复核 '+path)
      hook?.(++step)
    }
    if(!rollback)await this.record('last.json',batch)
    await unlink(join(this.dir,'pending.json'))
  }
  async undo(){
    const batch=await this.load('last.json')
    if(!batch)throw Error('没有可撤销的项目操作。')
    const title=batch.title.startsWith('撤销 · ')?batch.title.slice(5):'撤销 · '+batch.title
    await this.start(title,[...batch.changes].reverse().map(e=>({...e,before:e.after,after:e.before})))
  }
}
