import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { events, type DeskState, type Desktop } from '../shared'

const desktop: Desktop = {
  subscribe(listener) {
    const receive = (_event: Electron.IpcRendererEvent, state: DeskState) => listener(state)
    ipcRenderer.on(events.snapshot, receive)
    ipcRenderer.send(events.ready)
    return () => { ipcRenderer.removeListener(events.snapshot, receive) }
  },
  open: kind => ipcRenderer.send(events.open, kind),
  activate: id => ipcRenderer.send(events.activate, id),
  close: id => ipcRenderer.send(events.close, id),
  dismiss: () => ipcRenderer.send(events.dismiss),
}

if (process.isMainFrame) {
  contextBridge.exposeInMainWorld('desktop', desktop)
  // File paths only originate from an OS drag, never from renderer strings.
  window.addEventListener('dragover', e => e.preventDefault())
  window.addEventListener('drop', e => {
    e.preventDefault()
    if (!e.isTrusted || !e.dataTransfer) return
    const paths = Array.from(e.dataTransfer.files, file => webUtils.getPathForFile(file)).filter(Boolean)
    if (paths.length) ipcRenderer.send(events.drop, paths)
  })
}

