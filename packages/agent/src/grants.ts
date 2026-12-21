import {randomUUID} from 'node:crypto'
import {authorizeRead,previewAccess} from '../../access/src'
import {containsSecret,digest} from '../../access/src/files'
import {operations,projectContent,type Anchor} from '../../proposal/src'
import type {Project} from '../../project/src'

export function fail(code:string,message?:string):never{
  const messages:Record<string,string>={
    DENIED:'此操作未获授权，或授权已撤销、过期。请重新预览。',BASE_CHANGED:'磁盘版本已变化，请重新读取并比较。',
    DIRTY_BUFFER:'本地编辑已变化，请先保存或处理修改，再建立新提案。',CONTEXT_CHANGED:'项目或分支已变化，请重新连接。',
    INVALID_OPERATION:'请求包含无效操作或字段。',REQUEST_ID_REUSED:'同一请求标识已用于不同内容。',
    POLICY_CHANGED:'读取规则已变动，请重新授权。',LIMIT_EXCEEDED:'内容过大，请缩小范围后分批处理。',
    BUSY:'请等待当前操作完成。',AMBIGUOUS_TARGET:'无法唯一定位目标。',BROKEN_REFERENCE:'引用缺失或未获授权。',
  }
  throw Object.assign(Error(message??messages[code]??messages.DENIED),{code})
}
export const check=(condition:unknown,code='INVALID_OPERATION',message?:string)=>{if(!condition)fail(code,message)}
export const record=(input:unknown):input is Record<string,unknown>=>!!input&&typeof input==='object'&&!Array.isArray(input)
export const exact=(input:unknown,keys:string[])=>check(record(input)&&Object.keys(input).every(k=>keys.includes(k)))
export const lf=(s:string)=>s.replace(/\r\n?/g,'\n')
export const key=(s:unknown)=>typeof s==='string'&&/^[\w.-]{1,100}$/.test(s)
export const maxExchange=8*1024*1024
export function sensitive(input:unknown):boolean{
  if(typeof input==='string')return containsSecret(input)||/(?:(?<![A-Za-z])[A-Za-z]:[\\/]|\\\\[^\\ ]+\\|file:\/\/|(?:^|[\s"'(=])\/(?:Users|home|mnt|etc|tmp|private|var|opt|root|Volumes|run|media|srv)\/)/im.test(input)
  return record(input)||Array.isArray(input)?Object.entries(input).some(([k,v])=>sensitive(k)||sensitive(v)):false
}

export type Choice={id:string,anchor:Anchor}
export type Part={docId:string,kind:string,diskHash:string,anchor:Anchor,content:unknown}
export type Context={contractVersion:1,exchangeId:string,projectId:string,contextEpoch:number,expiresAt:string,
  purpose:string,allowedOps:string[],directoryId?:string,glossaryId?:string,documents:Part[]}
export type Grant={client:string,scope:string,invalidate?:()=>Promise<void>,policy:string,context:Context,contextHash:string,encoded:string,report:boolean,revoked:boolean,last:number}
export const hash=(v:unknown)=>digest(JSON.stringify(v))
export function grantInfo(g:Grant){
  const c=g.context
  return {id:c.exchangeId,client:g.client,purpose:c.purpose,expiresAt:c.expiresAt,ops:c.allowedOps,
    directoryId:c.directoryId,glossaryId:c.glossaryId,ids:c.documents.map(d=>d.docId),report:g.report,revoked:g.revoked,bytes:Buffer.byteLength(g.encoded)}
}

export async function prepare(p:Project,epoch:number,client:string,choices:Choice[],purpose:string,allowedOps:string[],report=false):Promise<Grant>{
  check(Array.isArray(choices)&&choices.length>0&&choices.length<=50&&new Set(choices.map(d=>d.id)).size===choices.length)
  check(typeof purpose==='string'&&purpose.trim()&&purpose.length<=512&&Array.isArray(allowedOps))
  check(!p.view.frozen&&!p.view.pending,'CONTEXT_CHANGED')
  await p.guard()
  const docs=choices.map(({id})=>p.doc(id))
  const scope=await previewAccess(p.root,docs)
  check(!scope.error&&scope.permitted.length===docs.length,'DENIED')
  const reader=await authorizeRead(p.root,docs,scope.digest,p.context.key)
  const documents:Part[]=[]
  const ops=new Set<string>()
  let total=0
  try{
    for(const [i,d] of docs.entries()){
      const {content,diskHash}=await reader.read(d.id)
      check(!d.deleted&&d.hash===diskHash,'BASE_CHANGED','已登记的摘要与磁盘不一致，请先重建图谱。')
      const anchor=choices[i].anchor
      check(record(anchor))
      const part=projectContent(d.kind,lf(content),anchor)
      for(const op of operations(d.kind,anchor))ops.add(op)
      total+=Buffer.byteLength(JSON.stringify(part))
      check(total<=maxExchange,'LIMIT_EXCEEDED')
      documents.push({docId:d.id,kind:d.kind,diskHash,anchor,content:part})
    }
  }finally{reader.revoke()}
  const whole=docs.filter((_,i)=>!Object.keys(choices[i].anchor).length)
  if(whole.length>=2)ops.add('link.propose')
  if(whole.some(d=>d.path==='.xbuilder/glossary.xtable'))ops.add('term.propose')
  if(client&&whole.length)ops.add('document.proposeNew')
  check(allowedOps.every(op=>ops.has(op)),'DENIED')
  const context:Context={contractVersion:1,exchangeId:randomUUID(),projectId:p.info.projectId,contextEpoch:epoch,
    expiresAt:new Date(Date.now()+86400000).toISOString(),purpose,allowedOps:[...new Set(allowedOps)],documents}
  if(allowedOps.includes('term.propose'))context.glossaryId=whole.find(d=>d.path==='.xbuilder/glossary.xtable')!.id
  if(allowedOps.includes('document.proposeNew'))context.directoryId='specs'
  check(!sensitive(context),'DENIED','授权内容、范围或用途含敏感信息或绝对路径，请缩小范围。')
  const encoded=JSON.stringify(context,null,2)+'\n'
  check(Buffer.byteLength(encoded)<=maxExchange,'LIMIT_EXCEEDED')
  return {client,scope:p.context.key,policy:scope.digest,context,contextHash:digest(encoded),encoded,report,revoked:false,last:Date.now()}
}

// Reopen R2's read guard on every invocation. A cached selection never extends
// a grant to a changed file, an aliased path or a new worktree.
export async function validate(p:Project,epoch:number,g:Grant,ids?:string[]){
  try{return await checkedRead(p,epoch,g,ids)}catch(error){
    const code=(error as {code?:string}).code
    if(!g.revoked&&['POLICY_CHANGED','CONTEXT_CHANGED','DENIED'].includes(code??'')){
      g.revoked=true
      await g.invalidate?.()
    }
    throw error
  }
}
async function checkedRead(p:Project,epoch:number,g:Grant,ids?:string[]){
  const c=g.context
  const active=()=>{
    check(!g.revoked&&Date.parse(c.expiresAt)>Date.now()&&(!g.client||Date.now()-g.last<1800000),'DENIED')
    check(g.scope===p.context.key&&p.info.projectId===c.projectId&&epoch===c.contextEpoch&&!p.view.frozen&&!p.view.pending,'CONTEXT_CHANGED')
  }
  active()
  await p.guard().catch(()=>fail('CONTEXT_CHANGED'))
  const parts=ids?ids.map(id=>c.documents.find(d=>d.docId===id)??fail('DENIED')):c.documents
  const docs=parts.map(d=>p.doc(d.docId))
  const session=await authorizeRead(p.root,docs,g.policy,p.context.key)
  const texts=new Map<string,string>()
  try{
    if(!docs.length)await session.inventory()
    for(const d of parts){
      const file=await session.read(d.docId)
      check(file.diskHash===d.diskHash,'BASE_CHANGED')
      texts.set(d.docId,lf(file.content))
    }
    active()
    if(!ids||ids.length)g.last=Date.now()
    return texts
  }finally{session.revoke()}
}
export function safeError(err:unknown){
  const e=err as {code?:string}
  const code=e?.code&&/^(BUSY|BASE_CHANGED|INVALID_OPERATION|AMBIGUOUS_TARGET|LIMIT_EXCEEDED|DIRTY_BUFFER|DENIED|REQUEST_ID_REUSED|POLICY_CHANGED|CONTEXT_CHANGED|BROKEN_REFERENCE)$/.test(e.code)?e.code:'DENIED'
  let message=''
  try{fail(code)}catch(error){message=(error as Error).message}
  return {ok:false,error:{code,message,retryable:code==='BUSY',action:code==='BUSY'?'retry':code==='BASE_CHANGED'?'read_and_rebase':'review'}}
}
