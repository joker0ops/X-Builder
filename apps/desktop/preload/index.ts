import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { events, type DeskState, type Desktop } from '../shared'

const pending = new Map<string, { seq:number, text:string }>()
let seq = 0
let last: DeskState | undefined
const desktop: Desktop = {
  subscribe(listener) {
    const receive = (_event: Electron.IpcRendererEvent, state: DeskState, ack:number, metadataOnly:boolean) => {
      const current = state.activeId ? pending.get(state.activeId) : null
      if (metadataOnly && last?.activeId === state.activeId && last) state.text = last.text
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
  activate: id => ipcRenderer.send(events.activate, id),
  close: id => ipcRenderer.send(events.close, id),
  tabMenu: id => ipcRenderer.send(events.tabMenu,id),
  dismiss: () => ipcRenderer.send(events.dismiss),
  newText: () => ipcRenderer.send(events.fresh),
  edit(id, text, generation) {
    if (last && last.activeId === id) last.text = text
    pending.set(id, { seq: ++seq, text })
    ipcRenderer.send(events.edit, { id, text, seq, generation })
  },
  save: as => ipcRenderer.send(events.save, as),
  exportCopy: () => ipcRenderer.send(events.exportCopy),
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
  ipcRenderer.on(events.command,(_e,action:string)=>window.dispatchEvent(new CustomEvent('xb-command',{detail:action})))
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

