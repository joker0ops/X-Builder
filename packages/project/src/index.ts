import { randomUUID } from 'node:crypto'
import { basename,dirname,extname,join,posix,resolve } from 'node:path'
import { mkdir,realpath,rename,readFile } from 'node:fs/promises'
import { base,glossary,specs,manifest,rules,registryFile,linksFile,graphFile,
  type ProjectInfo,type Doc,type Binding,type Relation,type ProjectView } from './types'
import { digest,json,exists,fileAt,textAt,writeExact,checked,relativeName } from './paths'
import { checkpoint } from './backup'
import { Journal,type Edit } from './journal'
import { terms,projectGraph,replaceRefs,fingerprint,impact } from './graph'
import { conflicts,equivalent,newSpecPath,requireCurrent,sameLink,uniqueAnchor,type Suggested } from './suggestions'
import { readSource } from '../../documents/src/open'
import { dictionaryTable,parseNative } from '../../table/src'
import { getContext,trackedPaths,previewAccess,assertContext,type GitContext } from '../../access/src'

export type Confirmation=(message:string,detail:string)=>Promise<boolean>
export type Hooks={confirm:Confirmation,checkTabs?:(paths:string[])=>void}
const kind=(name:string)=>extname(name).slice(1).toLowerCase()||'text'
const docFor=(path:string,text:string):Doc=>({path:checked(path),hash:digest(text),id:randomUUID(),kind:kind(path)})
const raw=(s:string)=>s.replace(/^\ufeff/,'')
const uu=/^[a-f0-9-]{36}$/i
const sameName=(a:string,b:string)=>process.platform==='linux'?a===b:a.toLowerCase()===b.toLowerCase()
function validate(docs:Doc[],links:Binding[]){
  const ids=new Set<string>(),names=new Set<string>()
  for(const doc of docs){
    checked(doc.path)
    const name=process.platform==='linux'?doc.path:doc.path.toLowerCase()
    if(!uu.test(doc.id)||ids.has(doc.id)||!doc.deleted&&names.has(name)||!/^[0-9a-f]{64}$/.test(doc.hash)||
      doc.deleted&&!uu.test(doc.deleted))throw Error('注册表包含重复或无效的文档。')
    ids.add(doc.id)
    if(!doc.deleted)names.add(name)
  }
  if(!names.has(glossary))throw Error('缺少词典登记。')
  for(const e of links){
    if(!uu.test(e.id)||!ids.has(e.from)||!ids.has(e.to)||![e.relation,e.source,e.target].every(s=>typeof s==='string'))throw Error('关系记录损坏。')
  }
}
export async function initialize(path:string,confirm:Confirmation){
  path=resolve(path)
  const stat=await exists(path)
  if(stat&&(!stat.isDirectory()||stat.isSymbolicLink()))throw Error('请选择普通目录，不能使用文件或目录联接。')
  if(stat&&await exists(join(path,base)))return true
  if(!await confirm(stat?'在已有目录中创建项目？':'新建项目目录？',path+'\n仅新增 .xbuilder 管理目录，不导入已有内容。'))return false
  if(!stat)await mkdir(path,{recursive:true})
  const root=await realpath(path)
  if(!((await exists(root))!.mode&0o222n))throw Error('目录只读。')
  const staged=join(root,'.xb-init-'+randomUUID())
  await mkdir(staged,{mode:0o700})
  const info:ProjectInfo={projectId:randomUUID(),version:1,name:basename(root)||root}
  const table=json(dictionaryTable())
  const files={
    [manifest]:json(info),[glossary]:table,[linksFile]:json({version:1,links:[]}),
    [graphFile]:json({version:1,edges:[]}),[registryFile]:json({version:1,docs:[docFor(glossary,table)],folders:[]}),
    [rules]:'# 用户手动打开文件不会授予工具权限\n/private/\n*.log\n**/node_modules/\n',
  }
  await mkdir(join(staged,'docs'))
  await mkdir(join(staged,'assets'))
  for(const [name,value] of Object.entries(files))await writeExact(join(staged,basename(name)),value,false)
  if(await exists(join(root,base)))throw Error('管理目录已存在，停止初始化。')
  await rename(staged,join(root,base))
  return true
}

export class Project{
  view!:ProjectView
  private journal:Journal
  private registry=''
  private manual=''
  private links:Binding[]=[]
  private identity=''
  private suggestions=new WeakMap<Suggested,{versions?:string[],file?:string,backup?:string}>()
  private constructor(readonly root:string,readonly info:ProjectInfo,readonly context:GitContext,
    private storage:string,private cache:string,private hooks:Hooks){
    this.journal=new Journal(root,cache,context.branchKey,()=>this.guard())
  }
  static async open(path:string,storage:string,hooks:Hooks){
    const stat=await exists(path)
    if(!stat?.isDirectory()||stat.isSymbolicLink())throw Error('项目路径不可用。')
    const root=await realpath(path)
    const folder=await exists(join(root,base))
    if(!folder?.isDirectory()||folder.isSymbolicLink())throw Error('目录没有有效的 .xbuilder 管理目录。')
    const manifestText=await textAt(root,manifest)
    if(!manifestText)throw Error('项目清单不存在。')
    const info=JSON.parse(raw(manifestText)) as ProjectInfo
    if(info.version!==1)throw Error('未知项目版本，仅可只读检查。')
    if(!uu.test(info.projectId)||typeof info.name!=='string')throw Error('项目清单损坏。')
    const ctx=await getContext(root)
    const cache=join(storage,digest(root+'\0'+info.projectId+'\0'+ctx.branchKey))
    const p=new Project(root,info,ctx,storage,cache,hooks)
    p.identity=await p.stamp()
    await p.reload()
    return p
  }
  private async stamp(){
    const meta=await exists(join(this.root,base))
    const body=await textAt(this.root,manifest)
    if(!meta?.isDirectory()||!body||JSON.parse(raw(body)).projectId!==this.info.projectId)throw Error('项目身份已变化。')
    return meta.dev+'-'+meta.ino+'-'+digest(body)
  }
  async guard(){
    if(this.view?.frozen)throw Error(this.view.frozen)
    if(this.identity!==await this.stamp())throw Error('管理目录已更换。')
    await assertContext(this.root,this.context.key)
  }
  doc(id?:string){
    const doc=this.view.docs.find(d=>d.id===id)
    if(!doc)throw Error('找不到该文档，请刷新项目。')
    return doc
  }
  match(name:string){return this.view.docs.find(d=>!d.deleted&&sameName(d.path,name))}
  async reload(){
    const reg=await textAt(this.root,registryFile),manual=await textAt(this.root,linksFile)
    if(!reg||!manual)throw Error('缺少文档注册表或关系文件。')
    const registry=JSON.parse(raw(reg)),explicit=JSON.parse(raw(manual))
    if(registry.version!==1||explicit.version!==1||!Array.isArray(registry.docs)||!Array.isArray(explicit.links)||
        !Array.isArray(registry.folders))throw Error('注册表或关系文件版本不匹配。')
    validate(registry.docs,explicit.links)
    for(const f of registry.folders)checked(f)
    this.registry=reg;this.manual=manual;this.links=explicit.links
    const issues:string[]=[]
    let edges:Relation[]=[]
    try {
      const graph=JSON.parse((await textAt(this.root,graphFile))??'null')
      if(graph.version!==1||!Array.isArray(graph.edges)||graph.edges.some((e:Relation)=>!e||![e.from,e.to,e.id,e.source,e.target,e.relation,e.detail,e.origin,e.status].every(v=>typeof v==='string')))throw Error()
      edges=graph.edges
    } catch {issues.push('图谱缺失或损坏，请重建。')}
    const table=await textAt(this.root,glossary)
    if(!table)throw Error('项目词典缺失，未覆盖原目录。')
    parseNative(raw(table))
    const pending=await this.journal.load()
    if(!pending){
      const info=await textAt(this.root,manifest)
      if(!info||JSON.parse(raw(info)).projectId!==this.info.projectId)throw Error('管理目录已更换。')
      try{await checkpoint(this.root,this.storage,this.context,[info,reg,manual,table])}
      catch{issues.push('管理文件快照未更新，请检查本机可用空间。')}
    }
    const last=await this.journal.load('last.json')
    const registered:Doc[]=registry.docs.filter((d:Doc)=>!d.deleted)
    const policy=await previewAccess(this.root,registered).catch(()=>({permitted:[],error:'读取规则不可用。'}))
    this.view={...this.info,root:this.root,docs:registry.docs,folders:registry.folders,edges,issues,
      revision:(this.view?.revision??0)+1,context:this.context.label,policy:policy.error,permitted:policy.permitted,
      tracked:await trackedPaths(this.root,registered.map(d=>d.path)).catch(()=>[]),
      pending:pending?{title:pending.title,paths:pending.changes.map(c=>c.path)}:undefined,
      undo:last?.title==='保存提案批次'?undefined:last?.title,terms:terms(raw(table))}
  }
  private async sources(docs:Doc[]){
    const files=new Map<string,string>(),issues:string[]=[]
    let total=0
    for(const doc of docs){
      if(doc.deleted)continue
      try{
        const body=await textAt(this.root,doc.path)
        if(body===null)throw Error('文件缺失，请重新定位')
        if(digest(body)!==doc.hash)issues.push(doc.path+' · 内容有外部变化')
        files.set(doc.path,body)
        total+=body.length
      }catch(e){issues.push(doc.path+' · '+(e as Error).message)}
      if(total>64000000)throw Error('本次索引超过 6400 万字符，请缩小登记范围。')
    }
    return {files,issues}
  }
  private async publish(title:string,changes:Edit[],docs=this.view.docs,links=this.links,folders=this.view.folders,hook?:(n:number)=>void,
      review?:(edges:Relation[])=>Promise<void>){
    const {files,issues}=await this.sources(docs)
    for(const change of changes){
      if(change.directory)continue
      if(change.after===null)files.delete(change.path)
      else files.set(change.path,change.after)
    }
    const records=docs.map(d=>{
      const file=files.get(d.path)
      return !d.deleted&&file!==undefined?{...d,hash:digest(file)}:d
    })
    validate(records,links)
    const values=new Map([...files].map(([p,t])=>[p,raw(t)]))
    const edges=projectGraph(records,values,links)
    if(review)await review(edges)
    const writes=[...changes,
      {path:registryFile,before:this.registry,after:json({version:1,docs:records,folders})},
      {path:linksFile,before:this.manual,after:json({version:1,links})},
      {path:graphFile,before:await textAt(this.root,graphFile),after:json({version:1,edges})}]
    if(title!=='保存提案批次')this.hooks.checkTabs?.(changes.map(c=>join(this.root,c.path)))
    await this.journal.start(title,writes,hook)
    await this.reload()
    this.view.issues.push(...issues.filter(s=>!changes.some(c=>s.startsWith(c.path+' · '))))
  }
  async saveProposal(items:{id:string,before:string,after:string}[],hook?:(n:number)=>void){
    const changes=items.map(({id,before,after})=>{
      const doc=this.doc(id)
      if(doc.deleted||doc.hash!==digest(before))throw Error('提案基线已变化。')
      return {path:checked(doc.path),before,after}
    })
    await this.publish('保存提案批次',changes,this.view.docs,this.links,this.view.folders,hook)
  }
  async rebuild(){await this.publish('重建关系图谱',[])}
  async recover(action:'resume'|'rollback'|'undo'){
    const job=await this.journal.load(action==='undo'?'last.json':'pending.json')
    if(!job)throw Error('没有可恢复的项目操作。')
    if(action==='undo'&&job.title==='保存提案批次')throw Error('请在提案中撤销该批次。')
    this.hooks.checkTabs?.(job.changes.map(c=>join(this.root,c.path)))
    if(!await this.hooks.confirm(({resume:'继续',rollback:'回滚',undo:'撤销'}[action])+' · '+job.title+'？',job.changes.map(c=>c.path).join('\n')))return
    if(action==='undo')await this.journal.undo()
    else await this.journal.complete(action==='rollback')
    await this.reload()
  }
  async register(names:string[]){
    const list=[...this.view.docs]
    for(const name of names){
      checked(name)
      if(list.some(d=>!d.deleted&&sameName(d.path,name)))continue
      const value=await textAt(this.root,name)
      if(value===null)throw Error('找不到文件 '+name)
      list.push(docFor(name,value))
    }
    await this.publish('登记文档',[],list)
  }
  async folder(name:string){
    checked(name)
    const path=await fileAt(this.root,name)
    if(await exists(path))throw Error('目标名称已存在。')
    await this.publish('新建文件夹',[{path:name,directory:true,before:null,after:''}],this.view.docs,this.links,[...this.view.folders,name])
  }
  async create(name:string,text:string){
    checked(name)
    if(this.match(name)||name===glossary)throw Error('名称已登记。')
    const doc=docFor(name,text)
    await this.publish('新建文档',[{path:name,before:null,after:text}],[...this.view.docs,doc])
    return doc
  }
  private async binding(from:string,to:string,source:string,target:string,relation:string,strict=false){
    if(!['说明','依赖','实现','验证','术语','引用'].includes(relation))throw Error('未知关系类型。')
    const stamp=async(id:string,anchor:string)=>{
      const doc=this.doc(id)
      const value=await textAt(this.root,doc.path)
      if(doc.deleted||value===null)throw Error('关系端点缺失。')
      if(strict){
        requireCurrent(digest(value)===doc.hash)
        uniqueAnchor(doc.path,raw(value),anchor)
      }
      const fp=fingerprint(doc.path,raw(value),anchor)
      if(!fp)throw Error('定位不唯一或已失效，请检查 '+anchor)
      return fp
    }
    const item={id:randomUUID(),from,to,source,target,relation,fromHash:await stamp(from,source),toHash:await stamp(to,target)}
    return item
  }
  async link(from:string,to:string,source:string,target:string,relation:string){
    const item=await this.binding(from,to,source,target,relation)
    if(this.links.some(l=>sameLink(l,item)))throw Error('该关系已存在。')
    await this.publish('建立关系',[],this.view.docs,[...this.links,item])
  }
  async suggestLink(from:string,to:string,source:string,target:string,relation:string):Promise<Suggested>{
    await this.guard()
    requireCurrent(from!==to&&[source,target].every(a=>typeof a==='string'&&a.length<=4096))
    const item=await this.binding(from,to,source,target,relation,true)
    const s:Suggested=Object.freeze({kind:'link',item:Object.freeze(item)})
    this.suggestions.set(s,{versions:[this.doc(from).hash,this.doc(to).hash]})
    requireCurrent(await this.suggestionState(s)==='absent')
    return s
  }
  async suggestNew(name:string,text:string):Promise<Suggested>{
    const path=newSpecPath(name,text)
    const s:Suggested=Object.freeze({kind:'new',id:randomUUID(),path,text})
    this.suggestions.set(s,{})
    requireCurrent(await this.suggestionState(s)==='absent')
    return s
  }
  async suggestionState(s:Suggested):Promise<'present'|'absent'|'unknown'>{
    try{
      const previous=this.suggestions.get(s)
      requireCurrent(previous&&!this.view.pending&&!this.view.readOnly)
      await this.guard()
      requireCurrent(await textAt(this.root,registryFile)===this.registry&&await textAt(this.root,linksFile)===this.manual)
      if(s.kind==='link'){
        const {from,to,source,target,relation,id}=s.item
        requireCurrent(previous.versions?.[0]===this.doc(from).hash&&previous.versions[1]===this.doc(to).hash)
        const next=await this.binding(from,to,source,target,relation,true)
        requireCurrent(next.fromHash===s.item.fromHash&&next.toHash===s.item.toHash)
        const matches=this.links.filter(l=>l.id===id||sameLink(l,s.item))
        if(!matches.length)return 'absent'
        const [item]=matches
        requireCurrent(matches.length===1&&item.id===id&&sameLink(item,s.item)&&
          item.fromHash===s.item.fromHash&&item.toHash===s.item.toHash)
        return 'present'
      }
      const doc=this.view.docs.find(d=>d.id===s.id)
      requireCurrent(!this.view.docs.some(d=>d.id!==s.id&&!d.deleted&&equivalent(d.path,s.path)))
      requireCurrent(!this.links.some(e=>e.from===s.id||e.to===s.id)&&
        !this.view.edges.some(e=>e.from===s.id||e.to===s.id))
      const path=await fileAt(this.root,s.path)
      if(doc)requireCurrent(doc.path===s.path&&doc.hash===digest(s.text)&&doc.kind===kind(s.path))
      if(!doc||doc.deleted){
        requireCurrent(!previous.file&&previous.backup===doc?.deleted&&!await conflicts(this.root,basename(s.path)))
        return 'absent'
      }
      const file=await readSource(path)
      requireCurrent(file.key===previous.file&&file.hash===doc.hash)
      return 'present'
    }catch{return 'unknown'}
  }
  async saveSuggestion(s:Suggested,remove:boolean){
    const previous=this.suggestions.get(s)
    requireCurrent(previous&&await this.suggestionState(s)===(remove?'present':'absent'))
    const title='保存提案批次'
    if(s.kind==='link'){
      const links=remove?this.links.filter(l=>l.id!==s.item.id):[...this.links,s.item]
      this.hooks.checkTabs?.([s.item.from,s.item.to].map(id=>join(this.root,this.doc(id).path)))
      await this.publish(title,[],this.view.docs,links,this.view.folders,undefined,async edges=>{
        requireCurrent(remove||edges.some(e=>e.id===s.item.id&&e.status==='ok'))
        requireCurrent(await this.suggestionState(s)===(remove?'present':'absent'))
      })
      return
    }
    const {id,path,text}=s
    const doc:Doc={id,path,kind:kind(path),hash:digest(text)}
    if(remove){
      if(!await this.hooks.confirm('撤销新建的文档并移至本机恢复区？',path))throw Error('已取消撤销，原件未变化。')
      requireCurrent(await this.suggestionState(s)==='present')
      // Rebuild inbound edges from the registered sources. The graph cache
      // may predate a new reference made outside the application.
      const {files,issues}=await this.sources(this.view.docs)
      requireCurrent(!issues.length)
      const graph=projectGraph(this.view.docs,new Map([...files].map(([p,t])=>[p,raw(t)])),this.links)
      requireCurrent(!graph.some(e=>e.from===id||e.to===id))
      doc.deleted=randomUUID()
      await mkdir(this.cache,{recursive:true,mode:0o700})
      await writeExact(join(this.cache,doc.deleted),text,false)
    }
    const docs=this.view.docs.some(d=>d.id===id)?this.view.docs.map(d=>d.id===id?doc:d):[...this.view.docs,doc]
    this.hooks.checkTabs?.([join(this.root,path)])
    await this.publish(title,[{path,before:remove?text:null,after:remove?null:text}],docs,this.links,this.view.folders,undefined,
      async edges=>{
        // A pre-existing dangling link must not silently become live.
        requireCurrent(!edges.some(e=>e.from===id||e.to===id))
        requireCurrent(await this.suggestionState(s)===(remove?'present':'absent'))
      })
    previous.backup=doc.deleted
    previous.file=remove?undefined:(await readSource(await fileAt(this.root,path))).key
  }
  async unlink(id:string){
    const links=this.links.filter(e=>e.id!==id)
    if(links.length===this.links.length)throw Error('自动关系请从原文修改。')
    await this.publish('移除关系',[],this.view.docs,links)
  }
  async move(id:string,dest:string,repair=true,reconnect=false,hook?:(step:number)=>void){
    const doc=this.doc(id)
    checked(dest)
    if(doc.deleted||doc.path===glossary||this.match(dest)||dest===glossary)throw Error('目标名称已登记，或原文档不支持移动。')
    if(kind(dest)!==kind(doc.path))throw Error('请保留原文件扩展名。')
    const {files}=await this.sources(this.view.docs)
    const previous=files.get(doc.path)
    if(reconnect&&previous!==undefined)throw Error('原件仍在，请使用移动。')
    const body=reconnect?await textAt(this.root,dest):previous
    if(body==null||digest(body)!==doc.hash)throw Error('无法核对原件摘要，请先检查文件或重建图谱。')
    const edits:Edit[]=[],details:string[]=[]
    if(!reconnect)edits.push({path:dest,before:null,after:body})
    files.set(doc.path,body)
    for(const [name,before] of files){
      const after=replaceRefs(raw(before),name,doc.path,dest)
      if(after===raw(before))continue
      const next=(before.startsWith('\ufeff')?'\ufeff':'')+after
      details.push(name)
      if(!repair)continue
      if(name===doc.path&&!reconnect)edits[0].after=next
      else edits.push({path:name===doc.path?dest:name,before,after:next})
    }
    if(!reconnect)edits.push({path:doc.path,before:body,after:null})
    const title=reconnect?'重连外部文件':'移动文档'
    const note=details.length?'\n'+(repair?'同时更新引用':'保留旧引用，可能产生断链')+'（'+details.length+'）\n'+details.join('\n'):''
    if(!await this.hooks.confirm(title+'？',doc.path+'\n→ '+dest+note))return false
    await this.publish(title,edits,this.view.docs.map(d=>d===doc?{...d,path:dest}:d),this.links,this.view.folders,hook)
    return true
  }
  async remove(id:string){
    const doc=this.doc(id)
    if(doc.deleted||doc.path===glossary)throw Error('不能移除此文档。')
    const before=await textAt(this.root,doc.path)
    if(before===null||digest(before)!==doc.hash)throw Error('原件缺失或内容已变化。')
    const affected=impact(this.view.edges,id).map(key=>this.doc(key).path)
    if(!await this.hooks.confirm('移至本机恢复区？',doc.path+'\n受影响文档 '+affected.length+'\n'+affected.join('\n')))return
    const deleted=randomUUID()
    await mkdir(this.cache,{recursive:true,mode:0o700})
    await writeExact(join(this.cache,deleted),before,false)
    await this.publish('移除文档',[{path:doc.path,before,after:null}],this.view.docs.map(d=>d===doc?{...d,deleted}:d))
  }
  async restore(id:string){
    const doc=this.doc(id)
    if(!doc.deleted||this.match(doc.path))throw Error('原路径不可用。')
    const after=await readFile(join(this.cache,doc.deleted),'utf8')
    if(digest(after)!==doc.hash)throw Error('备份校验失败。')
    await this.publish('恢复文档',[{path:doc.path,before:null,after}],this.view.docs.map(d=>d===doc?{...d,deleted:undefined}:d))
  }
  async protectGlossary(text:string){
    parseNative(text)
    const ids=new Set(terms(text).map(t=>t.id))
    const removed=this.view.terms.filter(t=>!ids.has(t.id))
    const impacts=this.view.edges.filter(e=>e.to===this.match(glossary)?.id&&removed.some(t=>t.id===e.target.split('::')[0]))
    if(impacts.length&&!await this.hooks.confirm('删除仍在引用的词条？',impacts.map(e=>this.doc(e.from).path+' → '+e.target).join('\n')))throw Error('已取消，保留未保存的词条编辑。')
  }
}
