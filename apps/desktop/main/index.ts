import {
  app, BrowserWindow, dialog, ipcMain, Menu, protocol, session,
  type IpcMainEvent, type MenuItemConstructorOptions,
} from 'electron'
import { isAbsolute, join } from 'node:path'
import { readFile } from 'node:fs/promises'
import { launchPaths } from '../../../packages/documents/src/open'
import { events, kinds, type FileKind } from '../shared'
import { Desk, filters } from './desk'

const home = 'xb://desktop/index.html'
const mac = process.platform === 'darwin'
let win: BrowserWindow | null = null
let listening = false
let picking = false
const desk = new Desk(refresh)
const startup = launchPaths(process.argv, process.cwd(), app.isPackaged)

function refresh() {
  if (!listening || !win || win.isDestroyed()) return
  const snapshot = desk.state()
  const tab = snapshot.tabs.find(t => t.id === snapshot.activeId)
  win.setTitle(tab ? tab.name + ' — X-Builder' : 'X-Builder')
  win.webContents.send(events.snapshot, snapshot)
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
  const items: MenuItemConstructorOptions[] = []
  if (mac) items.push({ role: 'appMenu' })
  items.push(
    { label: '文件', submenu: [
      { label: '打开文件…', id: 'file.open', accelerator: 'CmdOrCtrl+O', click: () => void choose() },
      { label: '按类型打开', submenu: kinds.filter(k => k !== 'any').map(k => ({
        label: filters[k].name + '…', click: () => void choose(k),
      })) },
      { type: 'separator' },
      { label: '关闭标签页', id: 'file.close', accelerator: 'CmdOrCtrl+W', click: () => desk.close() },
      { type: 'separator' },
      mac ? { role: 'close', label: '关闭窗口', accelerator: 'CmdOrCtrl+Shift+W' }
        : { role: 'quit', label: '退出', accelerator: 'Ctrl+Q' },
    ] },
    { label: '编辑', submenu: [
      { role: 'copy', label: '复制' }, { role: 'selectAll', label: '全选' },
    ] },
    { label: '视图', submenu: [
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
  on(events.ready, () => { listening = true; refresh() })
  on(events.open, kind => { if (kinds.includes(kind as FileKind)) void choose(kind as FileKind) })
  on(events.activate, id => { if (typeof id === 'string') desk.activate(id) })
  on(events.close, id => { if (typeof id === 'string') desk.close(id) })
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

app.setName('X-Builder')
protocol.registerSchemesAsPrivileged([{ scheme: 'xb', privileges: { standard: true, secure: true } }])
if (!app.requestSingleInstanceLock({ paths: startup })) {
  app.quit()
} else {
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
  void app.whenReady().then(() => {
    setupSession()
    bindBridge()
    menus()
    show()
  })
}

