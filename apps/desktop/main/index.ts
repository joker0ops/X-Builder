import {
  app, BrowserWindow, dialog, ipcMain, Menu, protocol, session,
  type IpcMainEvent, type MenuItemConstructorOptions,
} from 'electron'
import { isAbsolute, join } from 'node:path'
import { readFile } from 'node:fs/promises'
import { launchPaths } from '../../../packages/documents/src/open'
import { saveSource } from '../../../packages/documents/src/save'
import { RecoveryStore } from '../../../packages/documents/src/recovery'
import { events, kinds, type FileKind } from '../shared'
import { Desk, filters } from './desk'
import {remember,loadSession,validView} from './session'
const stateFile=()=>join(app.getPath('userData'),'state','session.json')

const home = 'xb://desktop/index.html'
const mac = process.platform === 'darwin'
let win: BrowserWindow | null = null
let listening = false
let picking = false
let editSequence = 0
let quitRequested = false
let closing = false
app.setName('X-Builder')
let recovery: RecoveryStore | undefined
const desk:Desk = new Desk(refresh,{
  get store() { return recovery ??= new RecoveryStore(join(app.getPath('userData'),'recovery')) },
  save:saveSource,
  remember:session=>remember(stateFile(),session).catch(()=>desk.notify('保存窗口会话失败。')),
  async pick(name,copy) {
    if(!win) return null
    const result=await dialog.showSaveDialog(win,{
      title:copy?'导出文本副本':'保存文件',defaultPath:name,
      properties:['showOverwriteConfirmation','createDirectory'],
    })
    return result.canceled ? null : result.filePath??null
  },
  async confirm(message,detail) {
    if(!win) return false
    const answer=await dialog.showMessageBox(win,{
      type:'warning',buttons:['取消','确认'],defaultId:0,cancelId:0,message,detail,
    })
    return answer.response===1
  },
  async onClose(name) {
    if(!win) return 'cancel'
    const answer=await dialog.showMessageBox(win,{
      type:'question',message:'要保存对“'+name+'”的更改吗？',detail:'不保存将放弃此文档尚未保存的修改。',
      buttons:['保存','不保存','取消'],defaultId:0,cancelId:2,
    })
    return (['save','discard','cancel'] as const)[answer.response]??'cancel'
  },
})
const startup = launchPaths(process.argv, process.cwd(), app.isPackaged)

function refresh(metadataOnly=false) {
  if (!listening || !win || win.isDestroyed()) return
  const snapshot = desk.state()
  const tab = snapshot.tabs.find(t => t.id === snapshot.activeId)
  win.setTitle(tab ? (tab.dirty?'● ':'') + tab.name + ' — X-Builder' : 'X-Builder')
  if(metadataOnly) snapshot.text=''
  win.webContents.send(events.snapshot, snapshot, editSequence, metadataOnly)
}

function receive(paths: string[]) {
  void desk.open(paths).catch(() => desk.notify('无法打开文件，请重新选择。'))
}

async function choose(kind: FileKind = 'any') {
  if (!win || picking) return
  const owner = win
  picking = true
  try {
    const result = await dialog.showOpenDialog(owner, {
      title: '打开文件', properties: ['openFile', 'multiSelections'],
      filters: kind === 'any'
        ? [{ name: '文档', extensions: kinds.flatMap(k => k === 'any' ? ['txt'] : filters[k].extensions) }, filters.any]
        : [filters[kind], filters.any],
    })
    if (!result.canceled && owner === win && result.filePaths.length) receive(result.filePaths)
  } catch {
    desk.notify('系统文件选择器不可用，请重试或拖入文件。')
  } finally {
    picking = false
  }
}

function menus() {
  const command=(name:string)=>()=>win?.webContents.send(events.command,name)
  const items: MenuItemConstructorOptions[] = []
  if (mac) items.push({ role: 'appMenu' })
  items.push(
    { label: '文件', submenu: [
      { label: '新建文本', id: 'file.new', accelerator:'CmdOrCtrl+N', click: () => desk.newText() },
      { label: '打开文件…', id: 'file.open', accelerator: 'CmdOrCtrl+O', click: () => void choose() },
      { label: '按类型打开', submenu: kinds.filter(k => k !== 'any').map(k => ({
        label: filters[k].name + '…', click: () => void choose(k),
      })) },
      { type: 'separator' },
      { label:'保存', id:'file.save', accelerator:'CmdOrCtrl+S', click:()=>void desk.save() },
      { label:'另存为…', id:'file.saveas', accelerator:'CmdOrCtrl+Shift+S', click:()=>void desk.save(true) },
      { label:'导出文本副本…', id:'file.export', click:()=>void desk.save(true,true) },
      { type:'separator' },
      { label: '关闭标签页', id: 'file.close', accelerator: 'CmdOrCtrl+W', click: () => desk.close() },
      { label:'重新打开关闭的标签页',id:'file.reopen',accelerator:'CmdOrCtrl+Shift+T',click:()=>void desk.reopen() },
      { type: 'separator' },
      mac ? { role: 'close', label: '关闭窗口', accelerator: 'CmdOrCtrl+Shift+W' }
        : { role: 'quit', label: '退出', accelerator: 'Ctrl+Q' },
    ] },
    { label: '编辑', submenu: [
      { id:'edit.undo', label:'撤销', accelerator:'CmdOrCtrl+Z', click:()=>win?.webContents.send(events.history,false) },
      { id:'edit.redo', label:'重做', accelerator:'CmdOrCtrl+Shift+Z', click:()=>win?.webContents.send(events.history,true) },
      { type:'separator' }, {role:'cut',label:'剪切'},
      { role: 'copy', label: '复制' }, { role:'paste',label:'粘贴' }, { role: 'selectAll', label: '全选' },
      {type:'separator'},
      {label:'在文档中查找',id:'edit.find',accelerator:'CmdOrCtrl+F',click:command('find')},
      {label:'替换',id:'edit.replace',accelerator:mac?'Cmd+Alt+F':'Ctrl+H',click:command('replace')},
    ] },
    { label: '视图', submenu: [
      {label:'文件树',id:'view.tree',accelerator:'CmdOrCtrl+B',click:command('tree')},
      {label:'搜索打开的文档',id:'view.search',accelerator:'CmdOrCtrl+Shift+F',click:command('search')},
      {label:'快速打开',id:'view.quick',accelerator:'CmdOrCtrl+P',click:command('quick')},
      {label:'命令面板',id:'view.commands',accelerator:'CmdOrCtrl+Shift+P',click:command('commands')},
      {label:'切换明暗主题',id:'view.theme',click:command('theme')},
      {type:'separator'},
      { role: 'zoomIn', label: '放大' }, { role: 'zoomOut', label: '缩小' },
      { role: 'resetZoom', label: '实际大小' }, { type: 'separator' },
      { role: 'togglefullscreen', label: '切换全屏' },
    ] },
  )
  if (mac) items.push({ role: 'windowMenu' })
  Menu.setApplicationMenu(Menu.buildFromTemplate(items))
}

function bindBridge() {
  function on(channel: string, action: (payload: unknown) => void) {
    ipcMain.on(channel, (event: IpcMainEvent, payload: unknown) => {
      if (!win || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame
          || event.senderFrame.url !== home) return
      action(payload)
    })
  }
  on(events.ready, () => { listening = true; editSequence=0; refresh() })
  on(events.fresh,()=>desk.newText())
  on(events.reopen,()=>void desk.reopen())
  on(events.reorder,value=>{
    const v=value as {from:string,to:string}
    if(v && typeof v.from==='string' && typeof v.to==='string')desk.reorder(v.from,v.to)
  })
  on(events.view,value=>{
    const v=value as {id:string,view:unknown}
    if(v && typeof v.id==='string' && validView(v.view))desk.view(v.id,v.view)
  })
  ipcMain.handle(events.find,(event,query:unknown)=>{
    if(!win||event.sender!==win.webContents||event.senderFrame!==win.webContents.mainFrame||
      event.senderFrame.url!==home||typeof query!=='string')return []
    return desk.find(query)
  })
  on(events.save,as=>{if(typeof as==='boolean') void desk.save(as)})
  on(events.exportCopy,()=>void desk.save(true,true))
  on(events.edit,payload=>{
    const item=payload as {id:string,text:string,seq:number,generation:number}
    if(!item || typeof item.id!=='string' || typeof item.text!=='string' ||
        !Number.isSafeInteger(item.seq) || !Number.isSafeInteger(item.generation))return
    editSequence=item.seq
    desk.edit(item.id,item.text,item.generation)
  })
  on(events.recover,payload=>{
    const item=payload as {id:string,mode:string}
    if(item && typeof item.id==='string' && (item.mode==='restore'||item.mode==='discard'))
      void desk.recover(item.id,item.mode)
  })
  on(events.resolve,choice=>{
    if(choice==='disk'||choice==='mine'||choice==='copy'||choice==='dismiss')void desk.resolve(choice)
  })
  on(events.open, kind => { if (kinds.includes(kind as FileKind)) void choose(kind as FileKind) })
  on(events.activate, id => { if (typeof id === 'string') desk.activate(id) })
  on(events.close, id => { if (typeof id === 'string') desk.close(id) })
  on(events.tabMenu, id => {
    if(!win || typeof id!=='string')return
    const tabs=desk.state().tabs
    if(!tabs.some(t=>t.id===id))return
    Menu.buildFromTemplate([
      {label:'关闭',click:()=>void desk.close(id)},
      {label:'关闭其他标签页',enabled:tabs.length>1,click:()=>void desk.close(id,true)},
      {label:'重新打开关闭的标签页',click:()=>void desk.reopen()},
    ]).popup({window:win})
  })
  on(events.dismiss, () => desk.notify())
  on(events.drop, paths => {
    if (Array.isArray(paths) && paths.every(p => typeof p === 'string' && isAbsolute(p))) receive(paths)
  })
}

// Serve only the packaged renderer, never arbitrary files on disk.
function setupSession() {
  const s = session.defaultSession
  s.setPermissionCheckHandler(() => false)
  s.setPermissionRequestHandler((_contents, _permission, answer) => answer(false))
  s.on('will-download', event => event.preventDefault())
  s.webRequest.onBeforeRequest(({ url }, done) => done({ cancel: !url.startsWith('xb://desktop/') }))
  s.protocol.handle('xb', async request => {
    const url = new URL(request.url)
    if (request.method !== 'GET' || url.host !== 'desktop') return new Response(null, { status: 403 })
    const file = url.pathname.slice(1)
    const match = /^assets\/[\w.-]+\.(js|css)$/.exec(file)
    if (file !== 'index.html' && !match) return new Response(null, { status: 404 })
    const mime = !match ? 'text/html' : match[1] === 'js' ? 'text/javascript' : 'text/css'
    try {
      const bytes = await readFile(join(__dirname, 'renderer', file))
      return new Response(new Uint8Array(bytes), {
        headers: { 'Content-Type': mime + '; charset=utf-8', 'X-Content-Type-Options': 'nosniff' },
      })
    } catch {
      return new Response(null, { status: 404 })
    }
  })
}

function show() {
  if (win) {
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
    return
  }
  listening = false
  const view = new BrowserWindow({
    width: 1216, height: 816, minWidth: 760, minHeight: 520,
    show: false, backgroundColor: '#f6f8fc', title: 'X-Builder',
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true,
      nodeIntegration: false, webviewTag: false, webSecurity: true, navigateOnDragDrop: false,
    },
  })
  win = view
  view.on('focus',()=>void desk.check())
  view.on('close',event=>{
    if(!desk.state().tabs.length)return
    event.preventDefault()
    if(closing)return
    closing=true
    void desk.closeAll().then(()=>{
      closing=false
      if(desk.state().tabs.length){quitRequested=false;return}
      if(quitRequested)app.quit()
      else if(!view.isDestroyed())view.close()
    })
  })
  view.webContents.on('render-process-gone',()=>{
    listening=false
    void desk.flushAll().catch(()=>dialog.showErrorBox('恢复稿写入失败','请重新加载窗口并另存修改。'))
    if(!view.isDestroyed() && !closing)void view.loadURL(home)
  })
  view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  view.webContents.on('will-navigate', e => e.preventDefault())
  view.webContents.on('will-attach-webview', e => e.preventDefault())
  view.on('closed', () => { win = null; listening = false })
  view.once('ready-to-show', () => view.show())
  void view.loadURL(home).catch(() => {
    dialog.showErrorBox('启动失败', '无法加载工作台。请检查安装文件。')
    app.quit()
  })
}

protocol.registerSchemesAsPrivileged([{ scheme: 'xb', privileges: { standard: true, secure: true } }])
if (!app.requestSingleInstanceLock({ paths: startup })) {
  app.quit()
} else {
  app.on('before-quit',()=>{quitRequested=true})
  app.on('open-file', (event, file) => {
    event.preventDefault()
    receive([file])
    if (app.isReady()) show()
  })
  app.on('second-instance', (_event, argv, cwd, extra) => {
    const paths = (extra as {paths?: unknown})?.paths
    receive(Array.isArray(paths) && paths.every(p => typeof p === 'string' && isAbsolute(p))
      ? paths : launchPaths(argv, cwd, app.isPackaged))
    show()
  })
  app.on('window-all-closed', () => { if (!mac) app.quit() })
  app.on('activate', () => { if (app.isReady()) show() })
  receive(startup)
  void app.whenReady().then(async () => {
    await desk.init()
    if(!startup.length) {
      try{await desk.restore(await loadSession(stateFile()))}
      catch(err){desk.notify((err as Error).message)}
    }
    setupSession()
    bindBridge()
    menus()
    show()
  })
}

