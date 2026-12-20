import { posix } from 'node:path'
import { parseJson,type JsonNode } from '../../json/src'
import { digest,checked } from './paths'
import { glossary,type Doc,type Relation,type Binding,type Term } from './types'

type Ref={raw:string,start:number,end:number,embed:boolean,anchor:string,encoded:boolean}
export function references(name:string,body:string):Ref[]{
  const refs:Ref[]=[]
  if(/\.md(?:own)?$|\.markdown$/i.test(name)){
    let fence=''
    for(const line of body.matchAll(/[^\n]+/g)){
      const code=/^ {0,3}(\x60{3,}|~{3,})/.exec(line[0])?.[1]
      if(code){
        if(!fence)fence=code
        else if(fence[0]===code[0]&&fence.length<=code.length)fence=''
        continue
      }
      if(fence)continue
      // Mask closed inline code spans while keeping UTF-16 offsets stable.
      const visible=line[0].replace(/(\x60+)(?!\x60)(.*?)\1(?!\x60)/g,v=>' '.repeat(v.length))
      for(const m of visible.matchAll(/(!?)\[[^\]\n]*\]\(([^()\s]+)\)/g)){
        if((/\\+$/.exec(visible.slice(0,m.index))?.[0].length??0)%2)continue
        const raw=m[2],at=line.index!+m.index!+m[0].length-raw.length-1
        if(/^[a-z][\w+.-]*:/i.test(raw)||raw.startsWith('#'))continue
        refs.push({raw,start:at,end:at+raw.length,embed:!!m[1],anchor:'@'+at,encoded:true})
      }
    }
  }else if(/\.xdiagram$/i.test(name)){
    const parsed=parseJson(body)
    for(const page of parsed.root?.children.find(c=>c.name==='pages')?.children??[]){
      for(const node of page.children.find(c=>c.name==='nodes')?.children??[]){
        const src=node.children.find(c=>c.name==='src'&&c.kind==='string')
        const key=node.children.find(c=>c.name==='id')
        if(!src||!key)continue
        const raw=JSON.parse(body.slice(src.start,src.end))
        refs.push({raw,start:src.start+1,end:src.end-1,embed:true,anchor:JSON.parse(body.slice(key.start,key.end)),encoded:false})
      }
    }
  }
  return refs
}
export function target(name:string,raw:string,encoded=true){
  const path=encoded?raw.split('#')[0]:raw
  const decoded=encoded?decodeURIComponent(path):path
  if(!decoded||decoded.startsWith('/')||/[\\:\0]/.test(decoded))throw Error('无效引用')
  return checked(posix.join(posix.dirname(name),decoded))
}
function href(path:string){
  return path.split('/').map(p=>encodeURIComponent(p).replaceAll('(','%28').replaceAll(')','%29')).join('/')
}
export function replaceRefs(body:string,origin:string,oldName:string,newName:string){
  const moved=origin===oldName?newName:origin
  for(const r of references(origin,body).reverse()){
    let path:string
    try{path=target(origin,r.raw,r.encoded)}catch{continue}
    if(path!==oldName&&origin!==oldName)continue
    const next=posix.relative(posix.dirname(moved),path===oldName?newName:path)
    const fragment=r.encoded?r.raw.indexOf('#'):-1
    const value=(r.encoded?href(next):JSON.stringify(next).slice(1,-1))+(fragment<0?'':r.raw.slice(fragment))
    body=body.slice(0,r.start)+value+body.slice(r.end)
  }
  return body
}

export function terms(text:string):Term[]{
  const t=JSON.parse(text)
  return t.rows.map((row:{id:string,cells:Record<string,string>})=>({
    id:row.id,domain:row.cells.domain??'',name:row.cells.name??'',definition:row.cells.definition??''
  }))
}

function at(node:JsonNode|undefined){return node?{start:node.start,end:node.end}:undefined}
export function locate(path:string,body:string,anchor:string){
  if(!anchor)return {start:0,end:0}
  if(/^@\d+$/.test(anchor)){
    const start=Number(anchor.slice(1))
    return Number.isSafeInteger(start)&&start<body.length?{start,end:start}:undefined
  }
  if(/\.jsonc?$/i.test(path)&&anchor.startsWith('/')){
    const parsed=parseJson(body,path.toLowerCase().endsWith('jsonc'))
    if(parsed.diagnostics.length)return
    let node=parsed.root
    for(const k of anchor.slice(1).split('/')){
      const part=k.replaceAll('~1','/').replaceAll('~0','~')
      node=node?.children.find(n=>n.name===part)
    }
    return at(node)
  }
  if(/\.(xdiagram|xtable)$/i.test(path)){
    const root=parseJson(body).root
    const [id,column]=anchor.split('::')
    function find(node?:JsonNode):JsonNode|undefined{
      if(!node)return
      const key=node.children.find(k=>k.name==='id')
      if(key&&body.slice(key.start,key.end)===JSON.stringify(id)){
        if(column)return node.children.find(k=>k.name==='cells')?.children.find(c=>c.name===column)
        return key
      }
      for(const child of node.children){const n=find(child);if(n)return n}
    }
    return at(find(root))
  }
  const start=body.indexOf(anchor)
  if(start!==-1&&body.indexOf(anchor,start+1)<0)return {start,end:start+anchor.length}
}
export function fingerprint(path:string,body:string,anchor:string){
  const p=locate(path,body,anchor)
  if(!p)return ''
  if(!anchor)return 'document'
  if(/\.(xtable|xdiagram)$/.test(path))return digest(anchor)
  // A unique literal anchor is its own identity. Editing an adjacent link
  // must not invalidate it. JSON array slots also need their value.
  return digest(body.slice(p.start,p.end))
}

export function projectGraph(docs:Doc[],files:Map<string,string>,manual:Binding[]){
  const active=docs.filter(d=>!d.deleted)
  const index=new Map(active.map(d=>[d.id,d]))
  const byPath=new Map(active.map(d=>[d.path,d]))
  const edges:Relation[]=[]
  for(const item of manual){
    const status=(key:string,anchor:string,hash?:string)=>{
      const d=index.get(key)
      const text=d&&files.get(d.path)
      if(!d||text===undefined)return 'broken'
      const stamp=fingerprint(d.path,text,anchor)
      return stamp&&(!hash||hash===stamp)?'ok':'stale'
    }
    const states=[status(item.from,item.source,item.fromHash),status(item.to,item.target,item.toHash)]
    edges.push({...item,origin:'manual',status:states.includes('broken')?'broken':states.includes('stale')?'stale':'ok',detail:'人工确认'})
  }
  for(const doc of active){
    const text=files.get(doc.path)
    if(!text)continue
    function edge(path:string,source:string,anchor:string,relation:string,detail:string){
      const dest=byPath.get(path),value=files.get(path)
      const id=digest(JSON.stringify([doc.id,source,path,anchor,detail])).slice(0,24)
      edges.push({id,from:doc.id,to:dest?.id??'',relation,source,target:anchor,detail,origin:'parsed',
        status:!dest||value===undefined?'broken':locate(path,value,anchor)?'ok':'stale'})
    }
    try{
      for(const ref of references(doc.path,text)){
        let to=''
        try{to=target(doc.path,ref.raw,ref.encoded)}catch{ /* Keep as broken without reading. */ }
        let anchor=ref.encoded?ref.raw.split('#')[1]??'':''
        try{anchor=decodeURIComponent(anchor)}catch{ /* Leave malformed anchors unresolved. */ }
        edge(to,ref.anchor,anchor,ref.embed?'嵌入':'引用',ref.raw)
      }
      if(doc.path.toLowerCase().endsWith('.xtable')){
        const data=JSON.parse(text)
        for(const row of data.rows){
          for(const [key,v] of Object.entries(row.cells)){
            if(typeof v==='string'&&v.startsWith('term:'))edge(glossary,row.id+'::'+key,v.slice(5),'术语',v)
            if(typeof v==='string'&&v.startsWith('doc:')){
              const [id,anchor='']=v.slice(4).split('#')
              edge(index.get(id)?.path??'',row.id+'::'+key,anchor,'引用',v)
            }
          }
        }
      }
    }catch{/* Unparseable documents remain editable. */}
  }
  return edges.sort((a,b)=>a.id.localeCompare(b.id))
}
export function impact(edges:Relation[],id:string){
  const found=new Set([id])
  for(const key of found)for(const e of edges)if(e.to===key)found.add(e.from)
  found.delete(id)
  return [...found]
}
