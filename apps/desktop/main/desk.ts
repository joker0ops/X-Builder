import { parseJson } from '../../../packages/json/src/index'
import { randomUUID } from 'node:crypto'
import { basename, extname } from 'node:path'
import { readSource, type SourceFile } from '../../../packages/documents/src/open'
import type { DeskState, FileKind, View } from '../shared'
import { findInDocuments } from '../../../packages/documents/src/find'
import type { Session } from './session'

export const filters: Record<FileKind, { name: string, extensions: string[] }> = {
  diagram: { name: '图形', extensions: ['xdiagram'] },
  markdown: { name: 'Markdown', extensions: ['md', 'markdown'] },
  json: { name: 'JSON', extensions: ['json', 'jsonc'] },
  table: { name: '表格', extensions: ['xtable', 'csv', 'tsv'] },
  any: { name: '所有文件', extensions: ['*'] },
}

function kindOf(name: string): FileKind {
  const ext = extname(name).slice(1).toLowerCase()
  return (Object.keys(filters) as FileKind[]).find(kind => filters[kind].extensions.includes(ext)) ?? 'any'
}

import { lstat } from 'node:fs/promises'
import { watch, type FSWatcher } from 'node:fs'
import { SaveConflict, type saveSource } from '../../../packages/documents/src/save'
import type { Recovery, RecoveryStore } from '../../../packages/documents/src/recovery'

export interface DeskHost {
  store: RecoveryStore
  remember?: (session:Session)=>Promise<void>
  heldElsewhere?:(path:string,key:string,focus:boolean)=>boolean
  save: typeof saveSource
  beforeRefresh?:(file:SourceFile)=>Promise<boolean>
  scope?:(file:SourceFile)=>string|undefined
  stale?:(file:SourceFile,scope:string)=>Promise<boolean>
  batch?:(id:string,close:boolean)=>Promise<boolean|undefined>
  afterSave?:(file:SourceFile)=>Promise<void>
  pick: (name:string, copy:boolean) => Promise<string|null>
  confirm: (message:string, detail:string) => Promise<boolean>
  onClose: (name:string) => Promise<'save'|'discard'|'cancel'>
}

type Entry = {
  id:string
  name:string
  base:SourceFile|null
  text:string
  revision:number
  savedRevision?:number
  generation?:number
  previousBase?:SourceFile
  detachedDraft?:boolean
  initialView?:View
  view?:View
  conflict?: { disk: SourceFile|null }
  dismissed?:string
  timer?:NodeJS.Timeout
  firstChange?:number
  watcher?:FSWatcher
  debounce?:NodeJS.Timeout
}

const lf = (s:string) => s.replace(/\r\n?/g,'\n')
const original = (e:Entry) => lf(e.base?.text ?? '')
const versions=new WeakMap<SourceFile,boolean>()
function isReadOnly(entry:Entry){
  const file=entry.base
  if(!file || !/\.(xdiagram|xtable)$/i.test(file.name))return false
  const known=versions.get(file)
  if(known!==undefined)return known
  let unknown=false
  try{
    const data=JSON.parse(file.text)
    unknown=['x-builder.diagram','x-builder.table'].includes(data?.format) && data.version!==1
  }catch{/* Invalid syntax may still be repaired in source mode. */}
  versions.set(file,unknown)
  return unknown
}
const dirty = (e:Entry) => !e.base || original(e) !== e.text
const reason = (err:unknown) => err instanceof Error ? err.message : '操作未完成，请重试。'
const same = (a:SourceFile,b:SourceFile) => a.key === b.key && a.hash === b.hash
const stamp = (disk:SourceFile|null) => disk ? disk.key + ':' + disk.hash : 'missing'

export class Desk {
  private entries:Entry[]=[]
  private active?: Entry
  private message:string|null=null
  private pending:Recovery[]=[]
  private tail:Promise<void>=Promise.resolve()
  private writing=false
  private number=0
  private disposed=false
  private closed:Session['files']=[]

  constructor(private changed:(metadataOnly?:boolean)=>void, private host:DeskHost) {}

  async init() {
    try {
      this.pending=await this.host.store.list()
      if (this.host.store.damaged) this.notify('有恢复文件损坏，已保留原文件。其他草稿可以正常恢复。')
      else this.changed()
    } catch (err) { this.notify('恢复目录读取失败。'+reason(err)) }
  }

  state(): DeskState {
    const entry=this.active
    return {
      tabs:this.entries.map(e=>({
        id:e.id,name:e.name,path:e.base?.path??'',kind:kindOf(e.name),
        size:dirty(e)?Buffer.byteLength(e.text):e.base!.size,
        bom:e.base?.bom??false,eol:e.base?.eol??'LF',dirty:dirty(e),untitled:!e.base,
        revision:e.revision,savedRevision:e.savedRevision??0,generation:e.generation??0,
        initialView:e.initialView,readOnly:isReadOnly(e),
      })),
      activeId:entry?.id??null,text:entry?.text??'',error:this.message,busy:this.writing,
      conflict:entry?.conflict ? {base:original(entry),disk:entry.conflict.disk?lf(entry.conflict.disk.text):null}:null,
      recoveries:this.pending.map(({id,name,base,updated})=>({id,name,path:base?.path??null,updated})),
    }
  }

  // Filesystem operations and confirmation dialogs run in order. Typing does
  // not join this queue: an in-flight save owns a frozen snapshot only.
  private queue(action:()=>Promise<void>) {
    this.tail=this.tail.then(action).catch(err=>this.notify(reason(err)))
    return this.tail
  }
  notify(message:string|null=null) { this.message=message; this.changed() }
  find(query:string) { return findInDocuments(this.entries,query) }
  view(id:string,view:View) {
    const e=this.entries.find(t=>t.id===id)
    if(e)e.view=view
  }
  reorder(from:string,to:string){
    const i=this.entries.findIndex(t=>t.id===from)
    const j=this.entries.findIndex(t=>t.id===to)
    if(i<0||j<0||i===j)return
    const [e]=this.entries.splice(i,1)
    this.entries.splice(j,0,e)
    this.changed()
  }
  async restore(session:Session) {
    if(this.entries.length||this.pending.length||!session.files.length)return
    await this.open(session.files.map(f=>f.path),session.files)
    this.active=this.entries.find(t=>t.base?.path===session.active)??this.active
    this.changed()
  }
  async reopen(){
    const item=this.closed.pop()
    if(!item){this.notify('没有最近关闭的文档。');return}
    await this.open([item.path],[item])
  }
  buffer(path:string){
    const e=this.entries.find(t=>t.base?.path===path)
    if(!e?.base)return
    return {id:e.id,revision:e.revision,base:e.base,text:e.text,dirty:dirty(e),blocked:!!e.conflict||!!e.detachedDraft||isReadOnly(e)}
  }
  // Validate every participant before the first mutation. In particular no
  // await, modal or renderer IPC is allowed between these two passes.
  replaceGroup(items:{id:string,revision:number,old:string,text:string}[]){
    if(!items.length||this.writing||this.disposed||new Set(items.map(i=>i.id)).size!==items.length)throw Error('文档忙，请稍后再试。')
    const group=items.map(i=>{
      const e=this.entries.find(t=>t.id===i.id)
      if(!e?.base||e.conflict||e.detachedDraft||isReadOnly(e)||e.revision!==i.revision||e.text!==i.old)
        throw Error('目标已有其他修改，请重新比较。')
      return e
    })
    group.forEach((e,i)=>{
      e.text=items[i].text
      e.revision++
      e.generation=(e.generation??0)+1
      e.previousBase=undefined
      this.schedule(e)
    })
    this.active=group[0]
    this.notify()
  }
  restoredBases(items:{id:string,file:SourceFile}[]){
    for(const {id,file} of items){
      const e=this.entries.find(t=>t.id===id)
      if(!e?.base||e.base.path!==file.path||e.base.hash!==file.hash)continue
      e.base=file
      e.conflict=undefined
      e.dismissed=undefined
      this.observe(e)
    }
    this.changed()
  }
  async savedGroup(items:{id:string,revision:number,file:SourceFile}[]){
    const entries=items.map(i=>{
      const e=this.entries.find(t=>t.id===i.id)
      if(!e||e.base?.path!==i.file.path)throw Error('保存时标签已关闭，请重开比较。')
      return e
    })
    entries.forEach((e,i)=>{
      e.base=items[i].file
      e.conflict=undefined;e.dismissed=undefined;e.savedRevision=items[i].revision
      this.observe(e)
    })
    this.changed()
    await Promise.all(entries.map(e=>this.flush(e)))
  }
  matchesBase(id:string,file:SourceFile){
    const entry=this.entries.find(e=>e.id===id)
    return !!entry?.base&&!dirty(entry)&&same(entry.base,file)
  }
  ownerOf(path:string,key:string){
    return this.entries.find(e=>e.base&&(e.base.path===path||e.base.key===key))?.id
  }
  activate(id:string) {
    const next=this.entries.find(e=>e.id===id)
    if (next) {this.active=next; this.notify(); void this.check(next)}
  }
  newText(kind:FileKind='any',initialText?:string) {
    const ext=kind==='any'?'txt':filters[kind].extensions[0]
    const initial=kind==='diagram'?{format:'x-builder.diagram',version:1,pages:[{id:'page1',name:'页面 1',nodes:[],edges:[]}]}:
      kind==='table'?{format:'x-builder.table',version:1,
        columns:['A','B','C'].map((name,i)=>({id:'c'+(i+1),name,type:'text'})),
        rows:Array.from({length:5},(_,i)=>({id:'r'+(i+1),cells:{}}))}:kind==='json'?{}:null
    const text=initialText??(initial?JSON.stringify(initial,null,2):'')
    this.add({id:randomUUID(),name:'未命名 '+(++this.number)+'.'+ext,base:null,text,revision:0})
    this.notify()
  }
  private add(entry:Entry) {
    this.entries.push(entry)
    this.active=entry
    this.observe(entry)
  }
  private observe(e:Entry) {
    e.watcher?.close()
    if (!e.base || this.disposed) return
    try {
      const watcher=watch(e.base.path,{persistent:false},()=>{
        clearTimeout(e.debounce)
        e.debounce=setTimeout(()=>void this.check(e),150)
      })
      watcher.on('error',()=>watcher.close())
      e.watcher=watcher
    } catch { /* Focus, tab activation and saves always recheck the disk. */ }
  }
  private update(e:Entry,disk:SourceFile|null) {
    if (!e.base || !this.entries.includes(e)) return
    if (disk && same(e.base,disk)) {
      e.dismissed=undefined
      if(e.conflict) {e.conflict=undefined; this.changed()}
      return
    }
    // A dismissed comparison stays closed until the observed disk revision
    // changes. Save still checks the original base on every attempt.
    if (e.dismissed===stamp(disk) || (e.conflict && stamp(e.conflict.disk)===stamp(disk)))return
    e.dismissed=undefined
    if(disk && !dirty(e)) {
      e.previousBase=e.base
      e.generation=(e.generation??0)+1
      e.base=disk
      e.detachedDraft=false
      e.text=lf(disk.text)
      e.revision++
      e.savedRevision=e.revision
      e.conflict=undefined
      this.observe(e)
    } else e.conflict={disk}
    this.changed()
  }
  check(only?:Entry) {
    return this.queue(async()=>{
      for(const e of only?[only]:this.entries) {
        if(!e.base || !this.entries.includes(e)) continue
        if(this.host.beforeRefresh&&!await this.host.beforeRefresh(e.base))continue
        this.update(e,await readSource(e.base.path).catch(()=>null))
      }
    })
  }
  open(paths:readonly string[], restore:Session['files']=[]) {
    if(!paths.length) return this.tail
    return this.queue(async()=>{
      const errors:string[]=[]
      for(const path of paths) {
        try {
          const file=await readSource(path)
          if(this.host.heldElsewhere?.(file.path,file.key,true))continue
          const other=this.entries.find(e=>e.base?.key===file.key || e.base?.path===file.path)
          if(other) {
            this.active=other
            this.update(other,file.path===other.base!.path ? file : await readSource(other.base!.path).catch(()=>null))
          } else {
            const view=restore.find(r=>r.path===file.path && r.hash===file.hash)?.view
            this.add({id:randomUUID(),name:file.name,base:file,text:lf(file.text),revision:0,initialView:view,view})
          }
        } catch(err) { errors.push(basename(path)+' · '+reason(err)) }
      }
      this.notify(errors.length>1 ? errors[0]+'（共 '+errors.length+' 项未打开）' : errors[0])
    })
  }

  edit(id:string,text:string,generation?:number) {
    const e=this.entries.find(item=>item.id===id)
    if(!e || e.text===text || (isReadOnly(e)&&generation===(e.generation??0))) return
    // The native editor can still contain the old document for one IPC
    // round trip after an external clean reload. Never rebase that edit silently.
    if(generation!==undefined && generation!==(e.generation??0) && e.previousBase && e.base){
      e.conflict={disk:e.base}
      e.base=e.previousBase
      e.previousBase=undefined
    }
    e.text=text
    e.revision++
    this.schedule(e)
    this.changed(true)
  }
  private resetTimer(e:Entry) {
    clearTimeout(e.timer)
    e.timer=undefined
    e.firstChange=undefined
  }
  private schedule(e:Entry) {
    clearTimeout(e.timer)
    e.firstChange??=Date.now()
    const wait=Math.max(0,Math.min(1000,e.firstChange+10000-Date.now()))
    e.timer=setTimeout(()=>{void this.flush(e).catch(err=>this.notify('恢复稿写入失败。'+reason(err)))},wait)
    e.timer.unref()
  }
  private async flush(e:Entry) {
    this.resetTimer(e)
    if(!dirty(e)) return this.host.store.remove(e.id)
    await this.host.store.put({id:e.id,name:e.name,text:e.text,base:e.base,updated:Date.now(),scope:e.detachedDraft?'detached':e.base?this.host.scope?.(e.base):undefined})
  }
  async flushAll() { await Promise.all(this.entries.filter(dirty).map(e=>this.flush(e))) }

  recover(id:string,mode:'restore'|'discard') {
    return this.queue(async()=>{
      const draft=this.pending.find(d=>d.id===id)
      if(!draft) return
      if(mode==='discard') {
        if(!await this.host.confirm('放弃这份恢复稿？',draft.name+' 的未保存修改将被移除，磁盘原件不受影响。')) return
        await this.host.store.remove(id)
      } else {
        const disk=draft.base?await readSource(draft.base.path).catch(()=>null):null
        if(draft.base&&this.host.heldElsewhere?.(draft.base.path,disk?.key??draft.base.key,false)){
          this.notify('请先关闭另一窗口中的原件。恢复稿已保留。');return
        }
        const opened=draft.base && this.entries.find(e=>e.base?.path===draft.base!.path || (disk && e.base?.key===disk.key))
        if(opened && dirty(opened)) {
          this.active=opened
          this.notify('同一文件已有未保存的修改。请先保存或关闭当前标签，恢复稿已保留。')
          return
        }
        if(opened) this.forget(opened)
        const entry:Entry={...draft,revision:1}
        if(draft.base&&draft.scope&&await this.host.stale?.(draft.base,draft.scope))entry.detachedDraft=true
        if(draft.base && (entry.detachedDraft || !disk || !same(draft.base,disk))) entry.conflict={disk}
        this.add(entry)
      }
      this.pending=this.pending.filter(d=>d.id!==id)
      this.notify()
    })
  }

  save(as=false,copy=false) {
    const e=this.active
    return this.queue(async()=>{ if(e && this.entries.includes(e)) await this.persist(e,as||copy,copy) })
  }
  private async persist(e:Entry,as=false,copy=false,force?:SourceFile):Promise<boolean> {
    if(e.detachedDraft&&!as){this.notify('这是其他上下文的草稿，请先比较并另存为新文件。');return false}
    if(isReadOnly(e)&&!copy){this.notify('不支持的文件版本，已按只读方式打开。可导出原文副本。');return false}
    try {
      if(!as&&this.host.batch){
        const handled=await this.host.batch(e.id,false)
        if(handled!==undefined)return handled
      }
      this.writing=true
      this.notify()
      const path=as||!e.base?await this.host.pick(e.name,copy):e.base.path
      if(!path) return false
      let base=force??e.base
      if(path!==e.base?.path) {
        const exists=await lstat(path).catch(err=>{ if(err.code==='ENOENT')return null; throw err })
        if(exists) {
          const dest=await readSource(path)
          if(this.host.heldElsewhere?.(path,dest.key,false)||this.entries.some(other=>other.base?.key===dest.key || other.base?.path===path))
            throw Error('目标文件已打开，请选择其他文件名。')
          if(!await this.host.confirm('确认替换现有文件？',path)) return false
          base=dest
        }
      } else if(as) throw Error('请为副本选择与原件不同的路径。')
      const text=e.text, revision=e.revision
      if(kindOf(path)==='json'){
        const issue=parseJson(text,path.toLowerCase().endsWith('.jsonc')).diagnostics[0]
        if(issue && !await this.host.confirm('JSON 语法不完整，仍按原文保存？',issue.message+' · 第 '+issue.line+' 行'))return false
      }
      const saved=await this.host.save(path,text,base)
      if(!copy) {
        e.savedRevision=revision
        e.dismissed=undefined
        e.base=saved
        e.detachedDraft=false
        e.name=saved.name
        e.conflict=undefined
        this.observe(e)
        await this.flush(e)
        try{await this.host.afterSave?.(saved)}catch(err){this.notify("文件已保存，项目索引待刷新。"+reason(err))}
      }
      return true
    } catch(err) {
      if(err instanceof SaveConflict && e.base && !as) {
        e.conflict={disk:await readSource(e.base.path).catch(()=>null)}
        this.active=e
      } else this.notify('未能完成保存。'+reason(err))
      return false
    } finally { this.writing=false; this.changed() }
  }
  resolve(choice:'mine'|'disk'|'copy'|'dismiss') {
    const e=this.active, conflict=e?.conflict
    const revision=e?.revision
    return this.queue(async()=>{
      if(!e || !conflict || e.conflict!==conflict || !this.entries.includes(e) || e.revision!==revision) return
      if(choice==='copy') {await this.persist(e,true);return}
      if(choice==='dismiss') {e.dismissed=stamp(conflict.disk);e.conflict=undefined; this.notify();return}
      const current=conflict.disk
      if(!current || !e.base) return
      if(choice==='mine') {await this.persist(e,false,false,current);return}
      const disk=await readSource(e.base.path).catch(()=>null)
      if(e.revision!==revision) {this.notify('比较时文档又有修改，请重新确认。');return}
      if(!disk || !same(current,disk)) {e.conflict={disk};this.changed();return}
      e.previousBase=e.base
      e.generation=(e.generation??0)+1
      e.base=disk
      e.text=lf(disk.text)
      e.revision++
      e.savedRevision=e.revision
      e.conflict=undefined
      this.observe(e)
      this.notify()
      await this.flush(e)
    })
  }
  async remap(before:string,after?:string) {
    await this.queue(async()=>{
      const e=this.entries.find(e=>e.base?.path===before)
      if(!e)return
      if(dirty(e)){await this.flush(e);this.notify('文件位置发生变化，已保留编辑稿，请比较后另存。');return}
      if(!after)this.forget(e)
      else{
        const disk=await readSource(after)
        if(dirty(e))return
        e.base=disk;e.name=disk.name;e.text=lf(disk.text)
        e.generation=(e.generation??0)+1;e.revision++;e.savedRevision=e.revision
        e.conflict=undefined;e.dismissed=undefined
        this.observe(e)
      }
      this.changed()
    })
  }
  resetClosed(){this.closed=[]}
  private forget(e:Entry) {
    const i=this.entries.indexOf(e)
    if(i<0) return
    this.resetTimer(e)
    clearTimeout(e.debounce)
    e.watcher?.close()
    this.entries.splice(i,1)
    if(this.active===e) this.active=this.entries[i]??this.entries[i-1]
  }
  private async canClose(e:Entry) {
    if(!dirty(e)) return true
    const handled=await this.host.batch?.(e.id,true)
    if(handled!==undefined)return handled&&!dirty(e)
    const before=e.revision
    const answer=await this.host.onClose(e.name)
    if(answer==='cancel' || e.revision!==before) return false
    if(answer==='save') return (await this.persist(e)) && !dirty(e)
    return true
  }
  close(id=this.active?.id, others=false) {
    return this.queue(async()=>{
      if(!this.entries.some(t=>t.id===id))return
      const accepted=new Map<Entry,number>()
      for(const e of this.entries.filter(t=>others?t.id!==id:t.id===id)){
        if(!await this.canClose(e)) return
        accepted.set(e,e.revision)
      }
      for(const [e,revision] of accepted) if(e.revision!==revision)return
      for(const [e,revision] of accepted){
        if(e.revision!==revision)continue
        await this.release(e)
        if(e.base && !this.entries.includes(e)){
          this.closed.push({path:e.base.path,hash:e.base.hash,view:e.view})
          if(this.closed.length>30)this.closed.shift()
        }
      }
      if(!this.entries.length) await this.host.remember?.({files:[],active:null})
      this.notify()
    })
  }
  private async release(e:Entry) {
    const before=e.revision
    this.resetTimer(e)
    await this.host.store.remove(e.id)
    if(before===e.revision) this.forget(e)
    else this.schedule(e)
  }
  closeAll() {
    return this.queue(async()=>{
      const accepted=new Map<Entry,number>()
      for(const e of [...this.entries]) {
        if(!await this.canClose(e)) return
        accepted.set(e,e.revision)
      }
      if(this.entries.some(e=>accepted.get(e)!==e.revision))return
      await this.host.remember?.({
        active:this.active?.base?.path??null,
        files:this.entries.flatMap(e=>e.base?[{path:e.base.path,hash:e.base.hash,view:e.view}]:[]),
      })
      for(const e of accepted.keys()) if(accepted.get(e)===e.revision) await this.release(e)
      this.notify()
    })
  }
  dispose() {
    this.disposed=true
    for(const e of [...this.entries]) this.forget(e)
  }
}
