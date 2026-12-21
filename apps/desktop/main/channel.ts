import {randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {mkdir,opendir,readFile} from 'node:fs/promises'
import {Handoffs} from '../../../packages/handoff/src'
import {authorizeRead,previewAccess} from '../../../packages/access/src'
import {anchors,operations,type Anchor} from '../../../packages/proposal/src'
import {type Project} from '../../../packages/project/src'
import {writeExact,json} from '../../../packages/project/src/paths'
import {prepare,validate,check,key,fail,lf,grantInfo,hash,record,exact,sensitive,maxExchange,type Grant,type Choice} from '../../../packages/agent/src/grants'
import {observations} from '../../../packages/agent/src/drafts'
import {Book} from './book'
import type {Desk} from './desk'

type Args=Record<string,unknown>
type Saved={exchangeId:string,contextHash:string,policy:string,projectId:string,scope:string,epoch:number,
  choices:Choice[],ops:string[],purpose:string,expiresAt:string,closed:boolean}
export type Draft={client:string,choices:Choice[],purpose:string,ops:string[],report?:boolean}
const noData='请先选择获准读取的文档。'
const full=(anchor:Anchor)=>!Object.keys(anchor).length
function limit(value:unknown){return Buffer.byteLength(JSON.stringify(JSON.stringify(value)))<460000}
export class Channel{
  readonly book:Book
  readonly handoffs:Handoffs
  private draft?:Grant
  private grants=new Map<string,Grant>()
  private cursors=new Map<string,{key:string,offset:number,grant:string}>()
  private reports=new Map<string,{signature:string,receipt:unknown}>()
  private disposed=false
  private epoch=Date.now()
  constructor(readonly project:Project,private desk:Desk,private storage:string){
    this.book=new Book(project,this.epoch,desk)
    this.handoffs=new Handoffs(project.view,storage)
  }
  info(){return {projectId:this.project.info.projectId,contextEpoch:this.epoch}}
  view(){
    return {...this.info(),grants:[...this.grants.values()].map(grantInfo).reverse(),proposals:this.book.summaries(),handoff:this.handoffs.view()}
  }
  dispose(){
    this.disposed=true;this.draft=undefined
    for(const g of this.grants.values())this.book.revoke(g)
    this.cursors.clear()
  }
  private async guard(){
    const p=this.project
    try{
      check(!this.disposed&&!p.view.frozen&&!p.view.pending,'CONTEXT_CHANGED')
      await p.guard()
      check(!this.disposed,'CONTEXT_CHANGED')
    }catch{
      this.draft=undefined
      for(const g of this.grants.values())this.book.revoke(g)
      this.cursors.clear()
      fail('CONTEXT_CHANGED')
    }
  }
  private path(exchangeId:string){
    check(/^[a-f0-9-]{36}$/i.test(exchangeId))
    return join(this.storage,'exchanges',exchangeId+'.json')
  }
  private persist(g:Grant,closed:boolean){
    const c=g.context
    const data:Saved={exchangeId:c.exchangeId,contextHash:g.contextHash,policy:g.policy,projectId:c.projectId,epoch:c.contextEpoch,
      choices:c.documents.map(d=>({id:d.docId,anchor:d.anchor})),ops:c.allowedOps,purpose:c.purpose,scope:this.project.context.key,expiresAt:c.expiresAt,closed}
    return writeExact(this.path(c.exchangeId),json(data),closed)
  }
  async choices(id:string){
    await this.guard()
    const p=this.project,d=p.doc(id)
    const scope=await previewAccess(p.root,[d])
    const auth=await authorizeRead(p.root,[d],scope.digest,p.context.key)
    try{
      const file=await auth.read(id)
      check(file.diskHash===d.hash,'BASE_CHANGED','磁盘文件已变化，请先重建图谱。')
      const options=[{label:'完整文档',anchor:{}},...anchors(d.kind,lf(file.content))]
      return options.map(o=>({...o,ops:operations(d.kind,o.anchor)}))
    }finally{auth.revoke()}
  }
  async analysis(choices:Choice[]){
    await this.guard()
    const p=this.project
    if(choices.length){
      const g=await prepare(p,this.epoch,'',choices,'本机静态核对',[])
      await this.guard()
      return observations(g.context)
    }
    const docs=p.view.docs.filter(d=>!d.deleted&&d.path!=='.xbuilder/glossary.xtable')
    if(docs.length){
      const scope=await previewAccess(p.root,docs)
      if(scope.error||!scope.permitted.length)return '已登记的业务文档均被排除或不可读。请检查读取规则，不能据此判断项目为空。'
      return '请选择至少一份可读取的文档，并核对范围。'
    }
    // Only check for entries, never read or execute unregistered files.
    for await(const entry of await opendir(p.root)){
      if(!['.git','.xbuilder'].includes(entry.name))
        return '目录中有其他内容，尚未登记业务文档。请在项目面板登记需要分析的文件。'
    }
    return '空白项目。项目根目录只有管理内容，尚未登记业务文档。可先新建需求草稿。'
  }
  async preview(input:Draft){
    this.draft=undefined
    await this.guard()
    check(input.choices.length,'DENIED',noData)
    const g=await prepare(this.project,this.epoch,input.client,input.choices,input.purpose,input.ops,input.report===true)
    check(!g.report||g.client&&g.context.documents.every(d=>full(d.anchor)), 'DENIED','开发交接要求授权完整规格。')
    this.draft=g
    return {...grantInfo(g),contextHash:g.contextHash,encoded:g.encoded,
      dirty:g.context.documents.filter(d=>this.desk.buffer(join(this.project.root,this.project.doc(d.docId).path))?.dirty).map(d=>d.docId)}
  }
  async grant(id:string,client:string,output?:string){
    const g=this.draft
    if(!g||g.context.exchangeId!==id||g.client!==client)fail('DENIED')
    check(this.grants.size<100,'LIMIT_EXCEEDED')
    this.draft=undefined
    await validate(this.project,this.epoch,g)
    await this.guard()
    if(!g.client){
      check(output&&output.toLowerCase().endsWith('.xbcontext.json'),'INVALID_OPERATION','请选择新的 .xbcontext.json 文件。')
      await mkdir(join(this.storage,'exchanges'),{recursive:true,mode:0o700})
      await this.persist(g,false)
      try{await writeExact(output!,g.encoded,false,async()=>{await validate(this.project,this.epoch,g);await this.guard()})}
      catch(e){await this.persist(g,true);throw e}
    }else this.disconnect(g.client)
    this.track(id,g)
    return grantInfo(g)
  }
  private track(id:string,g:Grant){
    this.grants.set(id,g)
    g.invalidate=()=>this.revoke(id)
  }
  disconnect(client:string){
    if(this.draft?.client===client)this.draft=undefined
    for(const g of this.grants.values())if(client&&g.client===client)this.book.revoke(g)
  }
  async revoke(id:string){
    const g=this.grants.get(id)??fail('DENIED')
    this.book.revoke(g)
    for(const [token,cursor] of this.cursors)if(cursor.grant===id)this.cursors.delete(token)
    if(!g.client)await this.persist(g,true)
  }
  async receive(text:string,confirm:(description:string)=>Promise<boolean>){
    await this.guard()
    check(Buffer.byteLength(text)<=maxExchange,'LIMIT_EXCEEDED')
    const result=JSON.parse(text)
    exact(result,['contractVersion','exchangeId','contextHash','proposal'])
    check(result.contractVersion===1&&typeof result.exchangeId==='string'&&record(result.proposal))
    let g=this.grants.get(result.exchangeId)
    if(!g){
      const saved:Saved=JSON.parse(await readFile(this.path(result.exchangeId),'utf8').catch(()=>fail('DENIED')))
      check(!saved.closed&&saved.exchangeId===result.exchangeId&&saved.contextHash===result.contextHash&&
        saved.scope===this.project.context.key&&saved.projectId===this.project.info.projectId&&Date.parse(saved.expiresAt)>Date.now(),'DENIED')
      const restored=await prepare(this.project,this.epoch,'',saved.choices,saved.purpose,saved.ops)
      const c={...restored.context,contextEpoch:saved.epoch,exchangeId:saved.exchangeId,expiresAt:saved.expiresAt}
      const encoded=JSON.stringify(c,null,2)+'\n'
      const {digest}=await import('../../../packages/access/src/files')
      check(digest(encoded)===saved.contextHash&&restored.policy===saved.policy,'BASE_CHANGED')
      check(await confirm(saved.purpose+'\n'+saved.choices.map(item=>this.project.doc(item.id).path+' '+JSON.stringify(item.anchor)).join('\n')+
        '\n允许操作 '+saved.ops.join('、')+'\n有效期 '+saved.expiresAt),'DENIED')
      restored.context={...c,contextEpoch:this.epoch}
      g={...restored,contextHash:saved.contextHash,encoded}
      this.track(result.exchangeId,g)
    }
    check(!g.client&&g.contextHash===result.contextHash,'DENIED')
    const source=JSON.parse(g.encoded)
    check(result.proposal.contextEpoch===source.contextEpoch,'CONTEXT_CHANGED')
    const receipt=await this.book.submit(g,{...result.proposal,contextEpoch:this.epoch})
    // Keep the in-process idempotent response but prevent reapplication
    // after restart, even with a new request ID.
    await this.persist(g,true)
    return receipt
  }
  private current(client:string){
    return [...this.grants.values()].findLast(g=>g.client===client&&!g.revoked)
  }
  private async capabilities(client:string){
    const g=this.current(client),tools=['xb_capabilities','xb_project_select']
    if(g)try{
      await validate(this.project,this.epoch,g,[])
      tools.push('xb_context','xb_inventory','xb_document_read','xb_find','xb_links')
      if(g.context.allowedOps.length)tools.push('xb_propose','xb_proposal_status')
      if(g.report)tools.push('xb_handoff_read','xb_report')
    }catch{this.book.revoke(g)}
    const live=g&&!g.revoked?g:undefined
    return {ok:true,contractVersion:1,...this.info(),authorized:!!live,tools,allowedOps:live?.context.allowedOps??[],
      limits:{documents:50,operations:200,items:200,bytes:524288,exchangeBytes:maxExchange}}
  }
  async call(client:string,name:string,input:Args){
    check(client&&input.contractVersion===1)
    await this.guard()
    if(name==='xb_capabilities')return this.capabilities(client)
    const g=this.current(client)??fail('DENIED')
    check(input.projectId===this.info().projectId&&input.contextEpoch===this.epoch,'CONTEXT_CHANGED')
    const docs=g.context.documents,doc=docs.find(d=>d.docId===input.docId)
    if(name==='xb_propose')return this.book.submit(g,input)
    if(name==='xb_proposal_status')return this.book.query(g,input.proposalId)
    await validate(this.project,this.epoch,g,name==='xb_context'?[]:undefined)
    check(!this.disposed&&!g.revoked,'DENIED')
    const meta={ok:true,contractVersion:1,...this.info()}
    const context=this.project.context
    if(name==='xb_context')return {...meta,worktree:context.worktree,ref:context.ref,head:context.head,
      grant:grantInfo(g),unreadable:'未授权的文档不在清单中'}
    if(name==='xb_handoff_read'||name==='xb_report'){
      check(g.report&&typeof input.handoffId==='string','DENIED')
      const ids=docs.map(d=>d.docId)
      await this.handoffs.update(this.project.view)
      if(name==='xb_handoff_read'){
        const task=await this.handoffs.read(String(input.handoffId),ids)
        check(limit(task),'LIMIT_EXCEEDED')
        check(!sensitive(task)&&!g.revoked,'DENIED')
        return {...meta,task}
      }
      check(key(input.requestId))
      const k=g.context.exchangeId+'/'+input.requestId
      const old=this.reports.get(k)
      if(old){check(old.signature===hash(input),'REQUEST_ID_REUSED');return old.receipt}
      const receipt={...meta,report:await this.handoffs.report(input,ids)}
      this.reports.set(k,{signature:hash(input),receipt})
      return receipt
    }
    const {cursor,...args}=input
    const query=hash([g.context.exchangeId,name,args])
    let offset=0
    if(cursor!==undefined){
      const previous=this.cursors.get(String(cursor))
      if(previous?.key!==query)fail('DENIED')
      offset=previous.offset
      this.cursors.delete(String(cursor))
    }
    const page=(end:number,total:number)=>{
      if(end>=total)return {truncated:false,next:null}
      const next=randomUUID()
      if(this.cursors.size>=256)this.cursors.delete(this.cursors.keys().next().value!)
      this.cursors.set(next,{key:query,offset:end,grant:g.context.exchangeId})
      return {truncated:true,next}
    }
    const count=Number(input.limit??50)
    check(Number.isSafeInteger(count)&&count>=1&&count<=200)
    let items:unknown[]
    if(name==='xb_inventory')items=docs.map(({content,...d})=>({...d,version:d.diskHash,excerpt:(typeof content==='string'?content:JSON.stringify(content)).slice(0,160)}))
    else if(name==='xb_document_read'){
      if(!doc)fail('DENIED')
      if(typeof doc.content!=='string'){
        check(limit(doc),'LIMIT_EXCEEDED')
        return {...meta,...doc,version:doc.diskHash,...page(1,1)}
      }
      let end=Math.min(offset+32000,doc.content.length)
      if(/[\ud800-\udbff]/.test(doc.content[end-1]??''))end--
      return {...meta,...doc,content:doc.content.slice(offset,end),version:doc.diskHash,offset,...page(end,doc.content.length)}
    }else if(name==='xb_find'){
      check(typeof input.term==='string'&&input.term)
      items=docs.flatMap(d=>{
        const text=typeof d.content==='string'?d.content:JSON.stringify(d.content)
        const at=text.indexOf(String(input.term))
        return at<0?[]:[{docId:d.docId,version:d.diskHash,anchor:d.anchor,offset:at}]
      })
    }else if(name==='xb_links'){
      check(doc,'DENIED')
      const ids=new Set(docs.filter(d=>full(d.anchor)).map(d=>d.docId))
      items=this.project.view.edges.filter(e=>ids.has(e.from)&&ids.has(e.to)&&(!input.relation||input.relation===e.relation)&&
        (input.direction!=='in'&&e.from===input.docId||input.direction!=='out'&&e.to===input.docId))
        .map(({id,from,to,relation,status,origin})=>({id,from,to,relation,status,origin}))
    }else fail('DENIED')
    const result=items.slice(offset,offset+count)
    while(result.length&&!limit(result))result.pop()
    check(result.length||!items.length,'LIMIT_EXCEEDED')
    return {...meta,items:result,...page(offset+result.length,items.length)}
  }
}
