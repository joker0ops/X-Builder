import {dialog,type BrowserWindow} from 'electron'
import {lstat,realpath} from 'node:fs/promises'
import {basename,dirname,resolve,relative,sep} from 'node:path'
import {parseDiagram} from '../../../packages/diagram/src'
import {readSource} from '../../../packages/documents/src/open'
import {fileAt,relativeName} from '../../../packages/project/src/paths'
import type {Desk} from './desk'
import type {Project} from '../../../packages/project/src'

export async function schema(owner:BrowserWindow){
  const result=await dialog.showOpenDialog(owner,{title:'选择本地 JSON Schema',filters:[{name:'JSON Schema',extensions:['json']}],properties:['openFile']})
  if(result.canceled||!result.filePaths[0])return null
  const file=await readSource(result.filePaths[0])
  return {text:file.text,name:file.name}
}
export async function reference(owner:BrowserWindow,desk:Desk,p:Project|undefined,id:string,src?:string,open=false){
  const state=desk.state()
  const tab=state.tabs.find(t=>t.id===id)
  if(state.activeId!==id||!tab?.path)throw Error('请先保存当前文档。')
  const current=()=>{
    const next=desk.state()
    return next.activeId===id&&next.tabs.some(t=>t.id===id&&t.path===tab.path&&t.generation===tab.generation)
  }
  const dir=await realpath(dirname(tab.path))
  const root=p&&relativeName(p.root,tab.path)?p.root:dir
  if(src===undefined){
    const result=await dialog.showOpenDialog(owner,{title:'选择要引用的图形',defaultPath:dir,properties:['openFile'],filters:[{name:'图形',extensions:['xdiagram']}]})
    if(result.canceled||!result.filePaths[0]||!current())return null
    src=relative(dir,result.filePaths[0]).split(sep).join('/')
  }
  function nameFrom(origin:string,path:string){
    if(!path||!path.toLowerCase().endsWith('.xdiagram')||path.length>2048||/^\/|[\\:\x00-\x1f]/.test(path))throw Error('仅允许本地相对图形路径。')
    const target=relativeName(root,resolve(origin,path))
    if(!target)throw Error('引用超出了当前文档或项目目录。')
    return target
  }
  const target=nameFrom(dir,src)
  if(open){
    const path=await fileAt(root,target)
    if(current())await desk.open([path])
    return null
  }

  // Cache only completed branches. Remember their full height so revisiting a
  // shared child through a longer path still enforces the five-level limit.
  type Branch={text:string,height:number}
  const cache=new Map<string,Branch>()
  const activeKeys=new Set<string>()
  let size=0,count=0
  async function load(name:string,stack:string[]):Promise<Branch>{
    const cached=cache.get(name)
    if(stack.length+(cached?.height??1)-1>5)throw Error('嵌入最多支持 5 层。')
    if(cached)return cached
    if(++count>48)throw Error('嵌图超过 48 份。')
    const file=await fileAt(root,name)
    const disk=await readSource(file)
    // Recheck directory links and the file identity after the asynchronous read.
    const stat=await lstat(await fileAt(root,name),{bigint:true})
    const key=stat.ino?'file:'+stat.dev+':'+stat.ino:'path:'+await realpath(file)
    if(key!==disk.key||!stat.isFile()||stat.nlink!==1n)throw Error('读取期间图形已改变。')
    if(activeKeys.has(disk.key)||desk.ownerOf(file,disk.key)===id)
      throw Error('检测到嵌入环 '+[...stack,file].map(p=>basename(p)).join(' → '))
    if((size+=disk.size)>16*1024*1024)throw Error('嵌图总量超过 16 MiB。')
    activeKeys.add(disk.key)
    const diagram=parseDiagram(disk.text)
    const children=new Set<string>()
    for(const page of diagram.pages)for(const node of page.nodes){
      if(node.src!==undefined)children.add(nameFrom(dirname(file),node.src))
    }
    const branch={text:disk.text,height:1}
    for(const child of children){
      const nested=await load(child,[...stack,file])
      branch.height=Math.max(branch.height,1+nested.height)
    }
    activeKeys.delete(disk.key)
    cache.set(name,branch)
    return branch
  }
  const {text}=await load(target,[tab.path])
  if(!current())return null
  return {src,text}
}
