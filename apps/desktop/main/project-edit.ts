import {checkNewSpec} from '../../../packages/access/src'
import {check,exact,fail,sensitive,type Grant} from '../../../packages/agent/src/grants'
import type {Operation,Change} from '../../../packages/proposal/src'
import {locate} from '../../../packages/project/src/graph'
import type {Project} from '../../../packages/project/src'
import type {Suggested} from '../../../packages/project/src/suggestions'

export type ProjectEdit={suggestion:Suggested,ids:string[],preview:Change}
type Input={docId:string,operations:Operation[]}
const full=(g:Grant,id:string)=>g.context.documents.some(d=>d.docId===id&&!Object.keys(d.anchor).length)

// These operations modify the registry or graph, not a source buffer. Keep
// a single durable boundary per suggestion, with explicit review and save.
export function projectTarget(g:Grant,docs:Input[]){
  if(!docs.some(d=>d.operations.some(o=>o.op==='link.propose'||o.op==='document.proposeNew')))return
  check(docs.length===1&&docs[0].operations.length===1,'INVALID_OPERATION','请将每项关系或新文档建议作为一份独立提案提交。')
  const {docId,operations:[op]}=docs[0]
  check(full(g,docId)&&!Object.hasOwn(op,'expect'),'DENIED')
  if(op.op==='link.propose'){
    exact(op.target,['to','source','target'])
    exact(op.args,['relation'])
    const {to,source,target}=op.target
    if(typeof to!=='string'||to===docId||!full(g,to))fail('DENIED')
    check(typeof source==='string'&&source.length<=4096&&typeof target==='string'&&target.length<=4096&&typeof op.args.relation==='string')
    return [docId,to]
  }
  exact(op.target,['directoryId'])
  exact(op.args,['kind','name','text'])
  check(g.client&&g.context.directoryId==='specs'&&op.target.directoryId===g.context.directoryId,'DENIED')
  const {kind,name,text}=op.args
  check(typeof kind==='string'&&['md','json','jsonc','xdiagram','xtable'].includes(kind)&&
    typeof name==='string'&&name.length<=200&&name.endsWith('.'+kind)&&name.length>kind.length+1&&
    !/[\\/]/.test(name)&&typeof text==='string'&&text.isWellFormed()&&Buffer.byteLength(text)<=256*1024)
  check(!sensitive(op.args),'DENIED')
  return [docId]
}

export async function prepareEdit(p:Project,g:Grant,ids:string[],op:Operation):Promise<ProjectEdit>{
  let suggestion:Suggested,after:string,label:string
  if(op.op==='link.propose'){
    const {source,target}=op.target
    suggestion=await p.suggestLink(ids[0],ids[1],String(source),String(target),String(op.args.relation))
    label='建立关系'
    after=[p.doc(ids[0]).path,source||'整份文档','→',op.args.relation,'→',p.doc(ids[1]).path,target||'整份文档'].join(' ')
  }else{
    const name=String(op.args.name)
    await checkNewSpec(p.root,'.xbuilder/docs/'+name,g.policy)
    suggestion=await p.suggestNew(name,String(op.args.text))
    label='新建 .xbuilder/docs/'+name
    after=String(op.args.text)
  }
  const part=g.context.documents.find(d=>d.docId===ids[0])!
  const source=op.op==='link.propose'?String(op.target.source):''
  const position=locate(p.doc(ids[0]).path,String(part.content),source)??{start:0,end:0}
  return {ids,suggestion,preview:{label,...position,before:'',after,anchor:{}}}
}
