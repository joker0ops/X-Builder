import {randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {readSource,type SourceFile} from '../../../packages/documents/src/open'
import {encode} from '../../../packages/documents/src/save'
import {digest} from '../../../packages/access/src/files'
import {applyOperations,type Operation} from '../../../packages/proposal/src'
import {validate,exact,key,check,hash,record,lf,fail,type Grant} from '../../../packages/agent/src/grants'
import {target} from '../../../packages/project/src/graph'
import type {Project} from '../../../packages/project/src'
import {applyTerms} from '../../../packages/proposal/src/term'
import {projectTarget,prepareEdit,type ProjectEdit} from './project-edit'
import type {Desk} from './desk'

type Op=Operation & {dependsOn?:string[]}
type Payload={requestId:string,projectId:string,contextEpoch:number,contractVersion:number,reason:string,
  documents:{docId:string,diskHash:string,operations:Op[]}[]}
type State='pending'|'stale'|'cancelled'|'rejected'|'applied'|'saved'|'undone'
type Disk='absent'|'partial'|'present'|'unknown'
type Group={group:string,status:State,batchId:string|null,onDisk:Disk,eventSeq:number,dependsOn:string[]}
type Diff=ReturnType<typeof applyOperations>['changes'][number]&{docId:string,path:string,group:string,anchor:Record<string,unknown>}
type Proposal={id:string,grant:Grant,request:Payload,diffs:Diff[],edit?:ProjectEdit,groups:Group[],events:Group[],versions:Map<string,string>}
type Item={id:string,path:string,tab:string,before:string,after:string,revision:number,diskHash:string,onDisk:Disk}
type Batch={id:string,proposal:Proposal,groups:Group[],items:Item[],projectDisk?:Disk,undone:boolean}
function setState(p:Proposal,g:Group,status:State,onDisk=g.onDisk){
  if(g.status===status&&g.onDisk===onDisk&&g.eventSeq)return
  g.status=status;g.onDisk=onDisk;g.eventSeq=p.events.length+1
  p.events.push({...g})
}
function status(p:Proposal){
  return {proposalId:p.id,status:p.groups.every(g=>g.status===p.groups[0].status)?p.groups[0].status:'mixed',
    groups:p.groups.map(g=>({...g})),events:p.events.slice(-100)}
}
const invalid='INVALID_OPERATION'
const active=(g:Group)=>g.status==='saved'||g.status==='applied'
const disallowed=(g:Group)=>['cancelled','rejected','stale'].includes(g.status)
function validateGroups(payload:Payload,g:Grant){
  exact(payload,['contractVersion','requestId','projectId','contextEpoch','reason','documents'])
  check(payload.contractVersion===1&&key(payload.requestId)&&typeof payload.reason==='string'&&payload.reason.trim()&&payload.reason.length<=2048)
  check(payload.projectId===g.context.projectId&&payload.contextEpoch===g.context.contextEpoch,'CONTEXT_CHANGED')
  check(Array.isArray(payload.documents)&&payload.documents.length>0&&payload.documents.length<=50)
  const map=new Map<string,Set<string>>(),ids=new Set<string>()
  let count=0
  for(const doc of payload.documents){
    exact(doc,['docId','diskHash','operations'])
    check(!ids.has(doc.docId)&&Array.isArray(doc.operations)&&doc.operations.length>0)
    ids.add(doc.docId)
    const part=g.context.documents.find(d=>d.docId===doc.docId)??fail('DENIED')
    check(doc.diskHash===part.diskHash,'BASE_CHANGED')
    for(const op of doc.operations){
      exact(op,['group','op','target','expect','args','dependsOn'])
      check(typeof op.group==='string'&&/^[\p{L}\p{N}_.-]{1,80}$/u.test(op.group)&&record(op.target)&&record(op.args)&&
        (!Object.hasOwn(op,'expect')||record(op.expect))&&(!Object.hasOwn(op,'dependsOn')||Array.isArray(op.dependsOn)))
      check(g.context.allowedOps.includes(op.op),'DENIED')
      check(++count<=200,'LIMIT_EXCEEDED')
      const deps=map.get(op.group)??new Set<string>()
      for(const dep of op.dependsOn??[]){check(typeof dep==='string');deps.add(dep)}
      map.set(op.group,deps)
    }
  }
  const done=new Set<string>(),stack=new Set<string>()
  function visit(name:string){
    if(done.has(name))return
    check(map.has(name)&&!stack.has(name),invalid,'操作组存在循环或缺失依赖。')
    stack.add(name)
    for(const dep of map.get(name)!)visit(dep)
    stack.delete(name);done.add(name)
  }
  for(const name of map.keys())visit(name)
  return Array.from(done,group=>({group,status:'pending' as const,batchId:null,onDisk:'absent' as const,eventSeq:0,dependsOn:[...map.get(group)!]}))
}

export class Book{
  private proposals=new Map<string,Proposal>()
  private batches:Batch[]=[]
  private requests=new Map<string,{hash:string,id:string}>()
  private saving=false
  constructor(readonly project:Project,readonly epoch:number,private desk:Desk){}
  private path(id:string){return join(this.project.root,this.project.doc(id).path)}
  private version(id:string){
    const buf=this.desk.buffer(this.path(id))
    if(!buf)return ''
    check(!buf.blocked&&!buf.dirty,'DIRTY_BUFFER')
    return buf.id+':'+buf.revision
  }
  private proposal(id:unknown){return typeof id==='string'&&this.proposals.get(id)||fail('DENIED')}
  summaries(){
    return [...this.proposals.values()].reverse().map(p=>({...status(p),reason:p.request.reason,client:p.grant.client,
      projectEffect:p.edit?.suggestion.kind,grantId:p.grant.context.exchangeId,diffs:p.diffs,requestId:p.request.requestId}))
  }
  get unsavedProject(){
    return this.batches.some(b=>b.projectDisk&&b.projectDisk!==(b.undone?'absent':'present'))
  }
  count(){let n=0;for(const p of this.proposals.values())if(p.groups.some(g=>g.status==='pending'))n++;return n}
  revoke(g:Grant){
    g.revoked=true
    for(const p of this.proposals.values())if(p.grant===g){
      for(const group of p.groups)if(group.status==='pending')setState(p,group,'cancelled')
    }
  }
  private compute(p:Proposal,id:string,text:string,ops:Op[]){
    const d=this.project.doc(id)
    for(const op of ops)if(op.op==='markdown.linkDocument'){
      const path=target(d.path,String(op.args.path),false)
      check(p.grant.context.documents.some(part=>this.project.doc(part.docId).path===path&&!Object.keys(part.anchor).length),'BROKEN_REFERENCE')
    }
    const part=p.grant.context.documents.find(d=>d.docId===id)!
    const terms=ops.some(o=>o.op==='term.propose')
    if(terms)check(d.path==='.xbuilder/glossary.xtable'&&!Object.keys(part.anchor).length&&ops.every(o=>o.op==='term.propose'),'DENIED')
    const plain=ops.map(({dependsOn,...op})=>op)
    const result=terms?applyTerms(text,plain):applyOperations(d.kind,text,plain,part.anchor)
    check(result.text!==text&&result.changes.length>0,invalid,'提案没有实际变化。')
    check(result.text.isWellFormed()&&Buffer.byteLength(result.text)<=8388608,'LIMIT_EXCEEDED')
    return result
  }
  async submit(g:Grant,input:unknown){
    const request=input as Payload
    const groups=validateGroups(request,g)
    const docs=request.documents
    const projectIds=projectTarget(g,docs)
    const requestKey=(g.client||g.context.exchangeId)+'/'+request.requestId
    const old=this.requests.get(requestKey)
    const signature=hash(input)
    if(old){
      await validate(this.project,this.epoch,g,[])
      check(old.hash===signature&&this.proposal(old.id).grant===g,'REQUEST_ID_REUSED')
      return this.receipt(this.proposal(old.id))
    }
    check(![...this.proposals.values()].some(p=>!g.client&&p.grant===g),'REQUEST_ID_REUSED')
    check(this.proposals.size<80,'LIMIT_EXCEEDED')
    const texts=await validate(this.project,this.epoch,g,projectIds??docs.map(d=>d.docId))
    const p:Proposal={id:randomUUID(),grant:g,request,groups,events:[],diffs:[],versions:new Map()}
    if(projectIds){
      const {docId,operations:[op]}=docs[0]
      for(const id of projectIds)p.versions.set(id,this.version(id))
      p.edit=await prepareEdit(this.project,g,projectIds,op)
      check(!g.revoked,'DENIED')
      p.diffs.push({...p.edit.preview,group:op.group,docId,path:this.project.doc(docId).path})
    }else for(const {docId:id,operations:ops} of docs){
      const value=texts.get(id)!
      p.versions.set(id,this.version(id))
      for(const {group} of groups){
        const subset=ops.filter(op=>op.group===group)
        if(!subset.length)continue
        const result=this.compute(p,id,value,subset)
        result.changes.forEach(diff=>p.diffs.push({...diff,group,docId:id,path:this.project.doc(id).path}))
      }
    }
    check(Buffer.byteLength(JSON.stringify(p.diffs))<=2*1024*1024,'LIMIT_EXCEEDED')
    for(const group of p.groups)setState(p,group,'pending')
    this.requests.set(requestKey,{hash:signature,id:p.id})
    this.proposals.set(p.id,p)
    return this.receipt(p)
  }
  private receipt(p:Proposal){
    return {ok:true,requestId:p.request.requestId,proposalId:p.id,status:'pending',changedOnDisk:false,warnings:[]}
  }
  async query(g:Grant,id:unknown){
    const p=this.proposal(id)
    check(p.grant===g,'DENIED')
    await validate(this.project,this.epoch,g,[])
    for(const b of this.batches)if(b.proposal===p){
      if(p.edit)b.projectDisk=await this.project.suggestionState(p.edit.suggestion)
      for(const item of b.items){
        const disk=await readSource(item.path).catch(()=>undefined)
        if(!disk||disk.hash!==item.diskHash)item.onDisk='unknown'
      }
      this.reflect(b)
    }
    check(!g.revoked,'DENIED')
    return {ok:true,...status(p)}
  }
  reject(id:string,names:string[],cancel=false){
    const p=this.proposal(id)
    for(const g of p.groups)if(g.status==='pending'&&(cancel||names.includes(g.group)))setState(p,g,cancel?'cancelled':'rejected')
    this.invalidate(p)
  }
  private invalidate(p:Proposal){
    for(const g of p.groups)if(g.status==='pending'&&p.groups.some(a=>disallowed(a)&&g.dependsOn.includes(a.group)))setState(p,g,'stale')
  }
  private async checkEdit(p:Proposal,edit:ProjectEdit){
    await validate(this.project,this.epoch,p.grant,edit.ids)
    for(const id of edit.ids){
      const prev=p.versions.get(id),now=this.version(id)
      check(prev===now||!prev&&now.endsWith(':0'),'DIRTY_BUFFER')
    }
    check(!p.grant.revoked,'DENIED')
  }
  async apply(id:string,names:string[]){
    const p=this.proposal(id)
    const selected=p.groups.filter(g=>names.includes(g.group))
    check(selected.length&&selected.length===names.length&&selected.every(g=>g.status==='pending'))
    for(const g of selected)for(const dep of g.dependsOn)check(names.includes(dep)||p.groups.some(x=>x.group===dep&&active(x)),invalid,'需先接受依赖组 '+dep)
    const targets=p.request.documents.filter(d=>d.operations.some(o=>names.includes(o.group))).sort((a,b)=>a.docId.localeCompare(b.docId))
    try{
      if(p.edit){
        const disk=await this.project.suggestionState(p.edit.suggestion)
        check(disk==='absent','BASE_CHANGED','关系或文档已存在，或来源版本发生变化，请重新比较。')
        await this.checkEdit(p,p.edit)
        check(!this.saving&&selected.every(g=>g.status==='pending'),'BUSY')
        const batch:Batch={id:randomUUID(),proposal:p,groups:selected,items:[],undone:false,projectDisk:disk}
        this.batches.push(batch)
        for(const g of selected){g.batchId=batch.id;setState(p,g,'applied')}
        return
      }
      for(const d of targets){
        const prev=p.versions.get(d.docId)
        const now=this.version(d.docId)
        check(prev===now||!prev&&now.endsWith(':0'),'DIRTY_BUFFER')
      }
      await this.desk.open(targets.map(d=>this.path(d.docId)))
      const texts=await validate(this.project,this.epoch,p.grant,targets.map(d=>d.docId))
      const items:Item[]=targets.map(({docId,operations,diskHash})=>{
        const path=this.path(docId)
        const b=this.desk.buffer(path)??fail('BUSY','请先关闭其他窗口中的目标文档。')
        const prev=p.versions.get(docId)
        check(!b.blocked&&!b.dirty&&b.base.hash===diskHash&&b.text===texts.get(docId)&&
          (prev?this.version(docId)===prev:b.revision===0),'DIRTY_BUFFER')
        const chosen=operations.filter(o=>names.includes(o.group))
        const result=this.compute(p,docId,b.text,chosen)
        const displayed=p.diffs.filter(d=>d.docId===docId&&names.includes(d.group))
        // The separator for an appended glossary row depends on which
        // other additions are accepted in this batch. Compare the complete
        // inserted row, independent of that one structural comma.
        const terms=chosen.every(o=>o.op==='term.propose')
        const shape=({before,after}:{before:string,after:string})=>JSON.stringify([before,terms?after.replace(/^,/,''):after])
        check(hash(displayed.map(shape).sort())===hash(result.changes.map(shape).sort()),'BASE_CHANGED','合并后差异发生变化，请重新提交。')
        return {id:docId,path,tab:b.id,before:b.text,after:result.text,revision:b.revision+1,diskHash,onDisk:'absent'}
      })
      check(!this.saving,'BUSY')
      this.desk.replaceGroup(items.map(i=>({id:i.tab,old:i.before,text:i.after,revision:i.revision-1})))
      const batch:Batch={id:randomUUID(),proposal:p,groups:selected,items,undone:false}
      this.batches.push(batch)
      for(const g of selected){g.batchId=batch.id;setState(p,g,'applied')}
      for(const other of this.proposals.values()){
        for(const g of other.groups)if(g.status==='pending'&&other.diffs.some(d=>d.group===g.group&&items.some(i=>i.id===d.docId)))setState(other,g,'stale')
        this.invalidate(other)
      }
    }catch(err){
      const code=(err as {code?:string}).code
      if(code&&['BASE_CHANGED','CONTEXT_CHANGED','POLICY_CHANGED','DIRTY_BUFFER','DENIED'].includes(code)){
        for(const g of selected)if(g.status==='pending')setState(p,g,'stale')
        this.invalidate(p)
      }
      throw err
    }
  }
  private reflect(b:Batch){
    const disks=new Set(b.items.map(i=>i.onDisk))
    const onDisk=b.projectDisk??(disks.has('unknown')?'unknown':disks.size>1?'partial':b.items[0].onDisk)
    for(const g of b.groups)setState(b.proposal,g,b.undone?'undone':onDisk==='present'?'saved':'applied',onDisk)
  }
  saved(...files:SourceFile[]){
    const byPath=new Map(files.map(f=>[f.path,f]))
    for(const b of this.batches){
      for(const i of b.items){
        const file=byPath.get(i.path)
        if(!file)continue
        const text=lf(file.text)
        i.onDisk=text===i.after?'present':text===i.before?'absent':'unknown'
        i.diskHash=file.hash
      }
      this.reflect(b)
    }
  }
  private getBatch(id:string){return this.batches.find(b=>b.id===id)??fail('DENIED')}
  private top(tab:string){
    return this.batches.findLast(b=>b.items.some(i=>i.tab===tab))
  }
  private members(b:Batch){
    return b.items.map(i=>{
      const e=this.desk.buffer(i.path)
      if(!e||e.id!==i.tab||e.blocked||e.base.hash!==i.diskHash||e.text!==(b.undone?i.before:i.after)||this.top(i.tab)!==b)
        fail('DIRTY_BUFFER','批次成员已关闭、移动或已有后续编辑，请先处理 '+this.project.doc(i.id).path)
      return e
    })
  }
  async history(id:string,redo:boolean){
    check(!this.saving,'BUSY')
    const b=this.getBatch(id)
    check(redo===b.undone)
    check(!this.project.view.pending,'BUSY')
    await this.project.guard()
    if(b.proposal.edit){
      const edit=b.proposal.edit
      const disk=await this.project.suggestionState(edit.suggestion)
      check(disk!=='unknown'&&disk===b.projectDisk,'BASE_CHANGED')
      if(redo)await this.checkEdit(b.proposal,edit)
      b.undone=!redo
      this.reflect(b)
      return
    }
    this.members(b)
    if(!redo)check(!b.proposal.groups.some(g=>active(g)&&!b.groups.includes(g)&&b.groups.some(dep=>g.dependsOn.includes(dep.group))),
      invalid,'请先撤销依赖此批次的后续操作。')
    const files=await Promise.all(b.items.map(i=>readSource(i.path)))
    const entries=this.members(b)
    check(entries.every((e,j)=>e.base.key===files[j].key&&e.base.hash===files[j].hash),'BASE_CHANGED')
    this.desk.replaceGroup(entries.map((e,j)=>({id:e.id,revision:e.revision,old:e.text,text:redo?b.items[j].after:b.items[j].before})))
    b.undone=!redo
    this.reflect(b)
  }
  async historyFor(tab:string,redo:boolean){
    const b=this.top(tab)
    if(b&&b.undone===redo)await this.history(b.id,redo)
  }
  async save(id:string){
    const b=this.getBatch(id)
    if(b.proposal.edit){
      check(!this.saving&&!this.project.view.pending,'BUSY')
      this.saving=true
      const edit=b.proposal.edit
      try{
        await this.project.guard()
        const current=await this.project.suggestionState(edit.suggestion)
        check(current!=='unknown'&&current===b.projectDisk,'BASE_CHANGED')
        const desired=b.undone?'absent':'present'
        if(desired===current)return
        if(!b.undone)await this.checkEdit(b.proposal,edit)
        await this.project.saveSuggestion(edit.suggestion,b.undone)
        b.projectDisk=await this.project.suggestionState(edit.suggestion)
        this.reflect(b)
        check(b.projectDisk===desired,'BASE_CHANGED','操作未完成，已保留原记录。')
      }catch(err){
        await this.project.reload().catch(()=>{})
        b.projectDisk=await this.project.suggestionState(edit.suggestion).catch(()=>'unknown' as const)
        this.reflect(b)
        throw err
      }finally{this.saving=false}
      return
    }
    this.members(b)
    if(b.items.length===1){
      this.desk.activate(b.items[0].tab)
      await this.desk.save()
    }else await this.saveAll(b)
  }
  async beforeSave(tab:string,close:boolean,ask:()=>Promise<'save'|'undo'|'cancel'>){
    const b=this.top(tab)
    if(!b||b.items.length<2||b.items.every(i=>i.onDisk===(b.undone?'absent':'present')))return undefined
    if(close&&this.project.view.pending)return undefined
    const choice=close?await ask():'save'
    if(choice==='cancel')return false
    if(choice==='undo')await this.history(b.id,b.undone)
    else await this.saveAll(b)
    return true
  }
  private async saveAll(b:Batch){
    check(!this.saving,'BUSY')
    this.saving=true
    try{
      const p=this.project
      await p.guard()
      const entries=this.members(b)
      const items=b.items.map((i,j)=>{
        const e=entries[j]
        return {id:i.id,before:(e.base.bom?'\ufeff':'')+e.base.text,after:encode(e.text,e.base).toString('utf8')}
      })
      for(const item of items)if(p.doc(item.id).path==='.xbuilder/glossary.xtable')await p.protectGlossary(item.after.replace(/^\ufeff/,''))
      this.members(b)
      await p.saveProposal(items)
      const files=await Promise.all(b.items.map(i=>readSource(i.path)))
      check(files.every((f,j)=>f.hash===digest(items[j].after)),'BASE_CHANGED')
      await this.desk.savedGroup(entries.map((e,j)=>({id:e.id,revision:e.revision,file:files[j]})))
      this.saved(...files)
    }catch(err){
      await this.project.reload().catch(()=>{})
      if((err as {code?:string}).code==='BATCH_ROLLED_BACK'){
        // Atomic replacement can change a file's identity even when rollback
        // restored its exact bytes. Rebind only that prior base, never edits.
        const files=await Promise.all(b.items.map(i=>readSource(i.path)))
        if(files.every((f,j)=>f.hash===b.items[j].diskHash))
          this.desk.restoredBases(b.items.map((i,j)=>({id:i.tab,file:files[j]})))
      }
      if(this.project.view.pending){
        for(const i of b.items){
          const file=await readSource(i.path).catch(()=>undefined)
          i.onDisk=!file?'unknown':lf(file.text)===i.after?'present':lf(file.text)===i.before?'absent':'unknown'
        }
        this.reflect(b)
      }
      throw err
    }finally{this.saving=false}
  }
}
