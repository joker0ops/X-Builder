import {readdir} from 'node:fs/promises'
import {extname} from 'node:path'
import {parseDiagram} from '../../diagram/src'
import {parseJson,type JsonNode} from '../../json/src'
import {parse} from '../../markdown/src'
import {parseNative,validation} from '../../table/src'
import {containsSecret} from '../../access/src/files'
import {checked,fileAt} from './paths'
import {references} from './graph'
import {specs,type Binding} from './types'

export type Suggested={kind:'link',item:Binding}|{kind:'new',id:string,path:string,text:string}

export function requireCurrent(value:unknown):asserts value{
  if(!value)throw Object.assign(Error('建议的目标或引用已变化。请重新比较。'),{code:'BASE_CHANGED'})
}
function valid(value:unknown):asserts value{
  if(!value)throw Object.assign(Error('新文档的文件名、内容或引用无效。请提交独立的规格文档。'),{code:'INVALID_OPERATION'})
}
export const equivalent=(a:string,b:string)=>a.normalize('NFC').toLowerCase()===b.normalize('NFC').toLowerCase()
export async function conflicts(root:string,name:string){
  const dir=await fileAt(root,specs,true,true)
  return (await readdir(dir)).some(entry=>equivalent(name,entry))
}
export const sameLink=(a:Binding,b:Binding)=>a.from===b.from&&a.to===b.to&&a.relation===b.relation&&
  a.source===b.source&&a.target===b.target

// The project's native anchor syntax is unqualified. A node ID repeated
// across pages cannot safely designate a unique endpoint.
export function uniqueAnchor(path:string,body:string,anchor:string){
  if(!anchor||/^@\d+$/.test(anchor))return
  if(/\.jsonc?$/i.test(path)&&anchor.startsWith('/'))requireCurrent(!/~(?![01])/.test(anchor))
  if(!/\.(xtable|xdiagram)$/i.test(path))return
  const parsed=parseJson(body)
  requireCurrent(parsed.root&&!parsed.diagnostics.length)
  const [id,column,...rest]=anchor.split('::')
  requireCurrent(id&&!rest.length&&(column===undefined||column))
  let count=0
  function visit(n:JsonNode){
    if(n.kind==='object'){
      const key=n.children.find(c=>c.name==='id')
      if(key&&JSON.parse(body.slice(key.start,key.end))===id){
        const cells=n.children.find(c=>c.name==='cells')
        if(!column||cells?.children.some(c=>c.name===column))count++
      }
    }
    for(const child of n.children)visit(child)
  }
  visit(parsed.root)
  requireCurrent(count===1)
}

// New specs have no authority to attach other files or to dereference
// remote content. References are proposed separately after registration.
export function newSpecPath(name:string,text:string){
  valid(typeof name==='string'&&name===name.trim()&&name.length<=200&&Buffer.byteLength(name)<=255&&
    !/^[.]|[\\/\u202a-\u202e\u2066-\u2069]/.test(name))
  const path=checked(specs+'/'+name)
  valid(typeof text==='string'&&text.isWellFormed()&&Buffer.byteLength(text)<=256*1024&&
    !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text)&&!containsSecret(text))
  const body=text.replace(/^\ufeff/,'')
  const ext=extname(path)
  if(ext==='.md'){
    valid(!references(path,body).length)
    for(const block of parse(body)){
      for(const field of block.fields)for(const run of field.runs)valid(!run.link)
      if(block.kind==='raw')valid(!/<(?:script|iframe|object|img|embed|a)\b/i.test(block.original??''))
    }
    return path
  }
  valid(['.json','.jsonc','.xdiagram','.xtable'].includes(ext))
  const parsed=parseJson(body,ext==='.jsonc')
  valid(parsed.root&&!parsed.diagnostics.length)
  if(ext==='.xdiagram'){
    const diagram=parseDiagram(body)
    const pages=new Set(diagram.pages.map(p=>p.id))
    for(const page of diagram.pages){
      for(const node of page.nodes)valid(!node.src&&(!node.target||pages.has(node.target)))
      for(const edge of page.edges)valid(edge.from.node&&edge.to.node)
    }
  }
  if(ext==='.xtable'){
    const table=parseNative(body)
    const allowed=(v?:string)=>!v||!/^(?:doc|term):/i.test(v)
    for(const c of table.columns){
      valid(allowed(c.default)&&(!c.default||c.type!=='reference'&&!validation(c,c.default)))
      for(const row of table.rows){
        const value=row.cells[c.id]
        valid(!validation(c,value)&&allowed(value)&&(!value||c.type!=='reference'))
      }
    }
  }
  return path
}
