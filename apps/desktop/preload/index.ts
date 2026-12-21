import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { events, type DeskState, type Desktop } from '../shared'

const pending = new Map<string, { seq:number, text:string }>()
let seq = 0
let last: DeskState | undefined
let composing=false
const commit=()=>!composing && window.dispatchEvent(new Event('xb-commit',{cancelable:true}))
const desktop: Desktop = {
  subscribe(listener) {
    const receive = (_event: Electron.IpcRendererEvent, state: DeskState, ack:number, metadataOnly:boolean) => {
      const current = state.activeId ? pending.get(state.activeId) : null
      if(metadataOnly&&last){
        state.project=last.project
        if(last.activeId===state.activeId)state.text=last.text
      }
      if (current && current.seq > ack) state.text = current.text
      for (const [id,item] of pending) if (item.seq <= ack) pending.delete(id)
      last = state
      listener(state)
    }
    ipcRenderer.on(events.snapshot, receive)
    ipcRenderer.send(events.ready)
    return () => { ipcRenderer.removeListener(events.snapshot, receive) }
  },
  open: kind => ipcRenderer.send(events.open, kind),
  activate: id => {if(commit())ipcRenderer.send(events.activate, id)},
  close: id => {if(commit())ipcRenderer.send(events.close, id)},
  tabMenu: id => ipcRenderer.send(events.tabMenu,id),
  dismiss: () => ipcRenderer.send(events.dismiss),
  newText: (kind='any') => {if(commit())ipcRenderer.send(events.fresh,kind)},
  agent:(action,data={})=>action==='view'||commit()?ipcRenderer.invoke(events.agent,action,data):Promise.resolve({ok:false,error:'请先完成当前编辑。'}),
  schema:()=>ipcRenderer.invoke(events.schema),
  reference:(id,src,open)=>ipcRenderer.invoke(events.reference,id,src,open),
  project:request=>commit()?ipcRenderer.invoke(events.project,request):Promise.resolve(false),
  createDocument:(kind,text)=>{if(commit())ipcRenderer.send(events.createDocument,{kind,text})},
  renameDocument:id=>{if(commit())ipcRenderer.send(events.renameDocument,id)},
  image:(id,mode)=>ipcRenderer.invoke(events.image,id,mode),
  previewImage:(id,src)=>ipcRenderer.invoke(events.previewImage,id,src),
  exportFile:(id,ext,data)=>ipcRenderer.invoke(events.exportFile,id,ext,data),
  copyText:text=>ipcRenderer.invoke(events.copyText,text),
  edit(id, text, generation) {
    if (last && last.activeId === id) last.text = text
    pending.set(id, { seq: ++seq, text })
    ipcRenderer.send(events.edit, { id, text, seq, generation })
  },
  save: as => {if(commit())ipcRenderer.send(events.save, as)},
  exportCopy: () => {if(commit())ipcRenderer.send(events.exportCopy)},
  resolve: choice => ipcRenderer.send(events.resolve, choice),
  recover: (id, mode) => ipcRenderer.send(events.recover, { id, mode }),
  find: query=>ipcRenderer.invoke(events.find,query),
  reorder: (from,to)=>ipcRenderer.send(events.reorder,{from,to}),
  reopen: ()=>ipcRenderer.send(events.reopen),
  view: (id,view)=>ipcRenderer.send(events.view,{id,view}),
  locate(id,start,end){
    ipcRenderer.send(events.activate,id)
    window.dispatchEvent(new CustomEvent('xb-locate',{detail:{id,start,end}}))
  },
}

if (process.isMainFrame) {
  contextBridge.exposeInMainWorld('desktop', desktop)
  window.addEventListener('compositionstart',()=>{composing=true},true)
  window.addEventListener('compositionend',()=>{composing=false},true)
  window.addEventListener('blur',()=>{composing=false})
  ipcRenderer.on(events.command,(_e,action:string)=>{
    if(action==='prepare-close'){ipcRenderer.send(events.finish,commit());return}
    if(composing)return
    if(action==='save'||action==='saveAs'){desktop.save(action==='saveAs');return}
    if(action==='export'){desktop.exportCopy();return}
    if(action==='close'){if(last?.activeId)desktop.close(last.activeId);return}
    if(action.startsWith('create-')){desktop.newText(action.slice(7) as import('../shared').FileKind);return}
    window.dispatchEvent(new CustomEvent('xb-command',{detail:action}))
  })
  ipcRenderer.on('desk:locate',(_e,detail)=>window.dispatchEvent(new CustomEvent('xb-locate',{detail})))
  ipcRenderer.on(events.history, (_e, redo:boolean) =>
    window.dispatchEvent(new CustomEvent('xb-history', {detail:redo})))
  // File paths only originate from an OS drag, never from renderer strings.
  window.addEventListener('dragover', e => e.preventDefault())
  window.addEventListener('drop', e => {
    e.preventDefault()
    if (!e.isTrusted || !e.dataTransfer) return
    const paths = Array.from(e.dataTransfer.files, file => webUtils.getPathForFile(file)).filter(Boolean)
    if (paths.length) ipcRenderer.send(events.drop, paths)
  })
}
