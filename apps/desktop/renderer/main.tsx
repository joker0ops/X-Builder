import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Bot, Braces, CircleAlert, FileDown, FilePlus2, FileText, FileUp, FolderOpen,
  History, HardDrive, Network, NotebookText, Save, SaveAll, Table2, TriangleAlert, X,
} from 'lucide-react'
import type { DeskState, FileKind } from '../shared'
import AgentPanel from './AgentPanel'
import { Brand, Illustration } from './Artwork'
import './style.css'
import { Workbench, LocalFind, SideButtons, focusEditor, gotoHit } from './Workbench'
import './shell.css'
import { ProjectStart,ProjectPane } from './ProjectPane'
import type {EditorProps} from './adapter'
import Diagram from './diagram'
import Markdown from './markdown'
import Json from './json'
import Table from './table'
const panels={any:null,diagram:Diagram,markdown:Markdown,json:Json,table:Table}

type Tab = DeskState['tabs'][number]
const kinds = {
  diagram: { label: '图形', extensions: '.xdiagram', Icon: Network },
  markdown: { label: 'Markdown', extensions: '.md　.markdown', Icon: NotebookText },
  json: { label: 'JSON', extensions: '.json　.jsonc', Icon: Braces },
  table: { label: '表格', extensions: '.xtable　.csv　.tsv', Icon: Table2 },
  any: { label: '纯文本', extensions: '', Icon: FileText },
}
const shortcuts = navigator.platform.startsWith('Mac') ? '⌘' : 'Ctrl+'

function OpenFile() {
  return (
    <button className="open-file" data-open="any" onClick={() => window.desktop.open('any')}>
      <FolderOpen size={17} aria-hidden="true" />打开文件
      <kbd>{shortcuts}O</kbd>
    </button>
  )
}

function NewText() {
  return (
    <button className="new-text" data-testid="new-text" title={'新建普通文本 (' + shortcuts + 'N)'}
      onClick={() => window.desktop.newText()}>
      <FilePlus2 size={17} aria-hidden="true" />新建文本
    </button>
  )
}

function NewMenu(){
  const [open,setOpen]=useState(false)
  return <div className="new-picker" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setOpen(false)}}
    onKeyDown={e=>{if(e.key==='Escape')setOpen(false)}}>
    <button aria-expanded={open} onClick={()=>setOpen(!open)}><FilePlus2 size={16}/>新建</button>
    {open&&<div className="new-popup">{(Object.keys(kinds) as FileKind[]).map(key=>{
      const {Icon,label}=kinds[key]
      return <button key={key} data-new={key} onClick={()=>{setOpen(false);window.desktop.newText(key)}}><Icon size={16} className={key}/>{label}</button>
    })}</div>}
  </div>
}

type Recoveries = DeskState['recoveries']
function RecoveryList({ drafts, onRestore }: { drafts: Recoveries; onRestore?: () => void }) {
  if (!drafts.length) return null
  return (
    <section className="recovery" aria-labelledby="recovery-title">
      <h2 id="recovery-title"><History size={16} aria-hidden="true" />待恢复的文档（{drafts.length}）</h2>
      {drafts.map(({ id, name, path, updated }) => (
        <div className="draft" key={id}>
          <FileText size={17} aria-hidden="true" />
          <div>
            <strong>{name}</strong>
            <small title={path ?? undefined}>{path ?? '未命名文档'}</small>
          </div>
          <time>{new Date(updated).toLocaleString('zh-CN')}</time>
          <button data-recover="restore" onClick={() => {
            window.desktop.recover(id, 'restore')
            onRestore?.()
          }}>恢复</button>
          <button data-recover="discard" onClick={() => window.desktop.recover(id, 'discard')}>放弃</button>
        </div>
      ))}
    </section>
  )
}

function Welcome({ drafts,recent,project }: { drafts: Recoveries,recent?:DeskState["recent"],project?:DeskState["project"] }) {
  const entries: FileKind[] = ['diagram', 'markdown', 'json', 'table']
  return (
    <main className="welcome">
      <section>
        <div className="hero">
          <div>
            <h1>{project?.name??"编辑本地文档"}</h1>
            <p>{project ? '从左侧打开项目文档，或新建文档并保存到项目。' : '创建图形、文档和数据表，或将本地文件拖入窗口。'}</p>
            <div className="actions"><OpenFile /><NewText /></div>
          </div>
          <Illustration />
        </div>
        <RecoveryList drafts={drafts} />
        <h2 id="type-label">新建文档</h2>
        <div className="choices" aria-labelledby="type-label" role="group">
          {entries.map(kind => {
            const { label, Icon, extensions } = kinds[kind]
            return (
              <div className="entry" key={kind}>
              <button data-new={kind} aria-label={'新建' + label}
                onClick={() => window.desktop.newText(kind)}>
                <Icon size={23} strokeWidth={1.7} className={kind} aria-hidden="true" />
                <span><strong>{label}</strong><small>{extensions}</small></span>
              </button>
              <button title={'打开'+label+'文件'} data-open={kind} aria-label={'打开' + label + '文件'}
                onClick={() => window.desktop.open(kind)}>
                <FolderOpen size={16} aria-hidden="true" />
              </button></div>
            )
          })}
        </div>
        {!project&&<ProjectStart recent={recent}/>}
        <p className="limits">支持 UTF-8 文本，单个文件不超过 8 MiB</p>
      </section>
    </main>
  )
}

function Tabs({ tabs, activeId }: DeskState) {
  const bar = useRef<HTMLDivElement>(null)
  const names = new Set<string>()
  const duplicates = new Set<string>()
  for (const tab of tabs) {
    if (names.has(tab.name)) duplicates.add(tab.name)
    names.add(tab.name)
  }

  useLayoutEffect(() => {
    const selected = bar.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')
    selected?.parentElement?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    if (bar.current?.contains(document.activeElement)) selected?.focus({ preventScroll: true })
  }, [activeId, tabs.length])

  function navigate(event: KeyboardEvent, index: number) {
    const offset = { ArrowLeft: -1, ArrowRight: 1, Home: -index, End: tabs.length - 1 - index }
    if (event.key === 'Delete') {
      event.preventDefault()
      window.desktop.close(tabs[index].id)
    } else if (Object.hasOwn(offset, event.key)) {
      event.preventDefault()
      const next = (index + offset[event.key as keyof typeof offset] + tabs.length) % tabs.length
      window.desktop.activate(tabs[next].id)
    }
  }

  return (
    <div ref={bar} className="tab-list" role="tablist" aria-label="已打开文档"
      onWheel={event => { if (!event.deltaX && !event.ctrlKey) event.currentTarget.scrollLeft += event.deltaY }}>
      {tabs.map(({ id, kind, name, path, dirty }, i) => {
        const { Icon } = kinds[kind]
        const selected = id === activeId
        const parent = path.split(/[\\/]/).at(-2)
        return (
          <div key={id} role="presentation" className={selected ? 'tab current' : 'tab'}
            draggable
            onContextMenu={event=>{event.preventDefault();window.desktop.tabMenu(id)}}
            onDragStart={e=>{e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('application/x-xb-tab',id)}}
            onDragOver={e=>{if(e.dataTransfer.types.includes('application/x-xb-tab'))e.preventDefault()}}
            onDrop={e=>{
              const from=e.dataTransfer.getData('application/x-xb-tab')
              if(from){e.preventDefault();window.desktop.reorder(from,id)}
            }}>
            <button role="tab" title={path || name} aria-selected={selected} aria-controls={'document-' + id}
              tabIndex={selected ? 0 : -1} onKeyDown={event => navigate(event, i)}
              onClick={() => window.desktop.activate(id)}>
              <Icon className={kind} size={16} aria-hidden="true" />
              <span>{name}</span>
              {duplicates.has(name) && parent && <small>{parent}</small>}
              {dirty && <span className="dirty" role="img" aria-label="未保存" title="未保存" />}
            </button>
            <button className="close" title={'关闭 (' + shortcuts + 'W)'} aria-label={'关闭 ' + name}
              tabIndex={selected ? 0 : -1} onClick={() => window.desktop.close(id)}>
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        )
      })}
    </div>
  )
}

function countLines(text: string) {
  let count = 1
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\n' || (text[i] === '\r' && text[i + 1] !== '\n')) count++
  }
  return count
}

function sizeLabel(bytes: number) {
  if (bytes < 1024) return bytes + ' B'
  return bytes < 1024 ** 2 ? (bytes / 1024).toFixed(1) + ' KiB' : (bytes / 1024 ** 2).toFixed(1) + ' MiB'
}

type Caret = [number, number, HTMLTextAreaElement['selectionDirection']]
function caret(view: HTMLTextAreaElement): Caret {
  return [view.selectionStart, view.selectionEnd, view.selectionDirection]
}

type Change = {
  at: number
  removed: string
  inserted: string
  before: Caret
  after: Caret
  kind: string
}

// Chromium's native undo queue spans all textareas in a window. Each tab
// instead keeps its own edits, including both ends of the selection.
class TextHistory {
  private past: Change[] = []
  private future: Change[] = []
  private joinUntil = 0
  private before: Caret = [0, 0, 'none']
  private original = ''
  composing = false

  split() { this.joinUntil = 0 }

  start(view: HTMLTextAreaElement) {
    if (this.composing) return
    this.original = view.value
    this.before = caret(view)
  }

  record(view: HTMLTextAreaElement, kind: string) {
    if (this.composing) return
    const from = this.original
    const to = view.value
    if (from === to) return
    const after = caret(view)
    // Selection bounds disambiguate a run of identical characters.
    let at = 0
    const limit = Math.min(this.before[0], after[0])
    while (at < limit && from[at] === to[at]) at++
    let end = from.length, next = to.length
    while (end > at && next > at && from[end - 1] === to[next - 1]) { end--; next-- }
    const removed = from.slice(at, end)
    const inserted = to.slice(at, next)
    const last = this.past.at(-1)
    const now = performance.now()
    const join = now < this.joinUntil && last?.kind === kind
    if (join && kind === 'insertText' && !removed && last.at + last.inserted.length === at) {
      last.inserted += inserted
      last.after = after
    } else if (join && kind === 'deleteContentBackward' && !inserted && end === last.at) {
      last.removed = removed + last.removed
      last.at = at
      last.after = after
    } else if (join && kind === 'deleteContentForward' && !inserted && last.at === at) {
      last.removed += removed
      last.after = after
    } else {
      this.past.push({ at, removed, inserted, before: this.before, after, kind })
    }
    this.future.length = 0
    this.joinUntil = now + 750
    // Count UTF-16 storage and evict whole operations, never part of a paste.
    let bytes = 0
    for (let i = this.past.length - 1; i >= 0; i--) {
      const item = this.past[i]
      bytes += (item.removed.length + item.inserted.length) * 2
      if (bytes > 64 * 1024 * 1024 || this.past.length - i > 100) {
        this.past.splice(0, i + 1)
        break
      }
    }
    this.start(view)
  }

  replay(view: HTMLTextAreaElement, redo: boolean) {
    if (this.composing) return false
    const change = (redo ? this.future : this.past).pop()
    if (!change) return false
    const { at, removed, inserted, before, after } = change
    const oldText = redo ? removed : inserted
    const newText = redo ? inserted : removed
    view.focus({ preventScroll: true })
    view.value = view.value.slice(0, at) + newText + view.value.slice(at + oldText.length)
    view.setSelectionRange(...(redo ? after : before))
    if (redo) this.past.push(change)
    else this.future.push(change)
    this.split()
    this.start(view)
    return true
  }
}

function Editor({ tab, text, busy }: { tab: Tab; text?: string; busy: boolean }) {
  const active = text !== undefined
  const count = useMemo(() => countLines(text ?? ''), [text])
  const source = useRef<HTMLTextAreaElement>(null)
  const gutter = useRef<HTMLPreElement>(null)
  const history = useMemo(() => new TextHistory(), [tab.generation])
  const first = useRef(true)

  // Keep each editing host mounted. Only a different snapshot (e.g. a disk
  // reload) should replace its value, never the echo of a local keystroke.
  useLayoutEffect(() => {
    const view = source.current!
    if (text === undefined || view.value === text) return
    const { scrollTop, scrollLeft } = view
    const selection = caret(view)
    view.value = text
    view.setSelectionRange(...selection)
    view.scrollTo(scrollLeft, scrollTop)
    history.start(view)
    // A React commit for "a" may finish after the user typed "ab". During
    // an active generation the DOM owns the buffer. Reloads bump generation.
  }, [active, history, tab.kind])

  useLayoutEffect(()=>{
    if(!active)return
    const el=source.current!
    if(first.current && tab.initialView){
      const pos=tab.initialView
      el.setSelectionRange(pos.start,pos.end)
      el.scrollTo(pos.left,pos.top)
      if(pos.source)requestAnimationFrame(()=>{
        if(!el.isConnected||!el.dataset.testid)return
        window.dispatchEvent(new Event('xb-source'))
        requestAnimationFrame(()=>{
          if(!el.dataset.testid)return
          el.focus({preventScroll:true})
          el.setSelectionRange(pos.start,pos.end)
          el.scrollTo(pos.left,pos.top)
        })
      })
    }
    first.current=false
    const update=()=>window.desktop.view(tab.id,{
      start:el.selectionStart,end:el.selectionEnd,top:el.scrollTop,left:el.scrollLeft,source:!!el.offsetWidth,
    })
    el.addEventListener('select',update)
    el.addEventListener('selectionchange',update)
    el.addEventListener('scroll',update)
    el.addEventListener('blur',update)
    return ()=>{
      el.removeEventListener('select',update)
      el.removeEventListener('selectionchange',update)
      el.removeEventListener('scroll',update)
      el.removeEventListener('blur',update)
    }
  },[active,tab.id,tab.kind,tab.generation])

  useLayoutEffect(() => history.split(), [history, active, busy, tab.savedRevision])

  useLayoutEffect(() => {
    if (!active) return
    const view = source.current!
    function apply(redo: boolean) {
      if (tab.readOnly || document.querySelector('dialog[open]') || document.activeElement?.tagName==='INPUT') return
      if(!history.replay(view,redo)){
        if(document.querySelector('[data-project-id],.pr-toggle')){
          void window.desktop.agent('historyFor',{id:tab.id,redo}).then(r=>{if(!r.ok)window.dispatchEvent(new CustomEvent('xb-history-error',{detail:r.error}))})
        }
        return
      }
      window.desktop.edit(tab.id, view.value, tab.generation)
    }
    function menu(event: Event) { apply((event as CustomEvent<boolean>).detail) }
    function beforeInput(event: InputEvent) {
      if(event.target!==view)return
      if (event.inputType === 'historyUndo' || event.inputType === 'historyRedo') {
        event.preventDefault()
        apply(event.inputType === 'historyRedo')
      } else if (event.target === view) history.start(view)
    }
    function shortcut(event: globalThis.KeyboardEvent) {
      if(event.target!==view)return
      if (event.altKey || event.isComposing || !(event.ctrlKey || event.metaKey)) return
      const key = event.key.toLowerCase()
      if (key === 's') history.split()
      if (key !== 'z' && key !== 'y') return
      event.preventDefault()
      apply(key === 'y' || event.shiftKey)
    }
    window.addEventListener('xb-history', menu)
    window.addEventListener('beforeinput', beforeInput)
    window.addEventListener('keydown', shortcut)
    return () => {
      window.removeEventListener('xb-history', menu)
      window.removeEventListener('beforeinput', beforeInput)
      window.removeEventListener('keydown', shortcut)
    }
  }, [active, history, tab.id, tab.generation, tab.kind])

  useLayoutEffect(() => {
    if (active && !document.activeElement?.closest('.tab-list')) source.current?.focus({ preventScroll: true })
  }, [active])

  useLayoutEffect(() => {
    if (!active) return
    const view = source.current!
    const numbers = gutter.current!

    // A text file can have millions of short lines. Render only the visible gutter.
    const lineHeight = parseFloat(getComputedStyle(view).lineHeight)
    function sync() {
      const first = Math.floor(view.scrollTop / lineHeight)
      const length = Math.min(count - first, Math.ceil(view.clientHeight / lineHeight) + 1)
      numbers.textContent = Array.from({ length }, (_, i) => String(first + i + 1)).join('\n')
      numbers.style.transform = 'translateY(-' + view.scrollTop % lineHeight + 'px)'
    }
    view.addEventListener('scroll', sync)
    const observer = new ResizeObserver(sync)
    observer.observe(view)
    sync()
    return () => {
      view.removeEventListener('scroll', sync)
      observer.disconnect()
    }
  }, [active, count,tab.kind,tab.generation])

  const last=useRef('')
  if(active)last.current=text
  function change(value:string,start?:number,end?:number) {
    const el=source.current
    if(tab.readOnly||!active||!el||history.composing||el.value===value)return
    const at=start??el.selectionStart
    const {scrollTop,scrollLeft}=el
    history.split()
    history.start(el)
    el.value=value
    el.setSelectionRange(at,end??at)
    el.scrollTo(scrollLeft,scrollTop)
    history.record(el,'transaction')
    history.split()
    window.desktop.edit(tab.id,el.value,tab.generation)
  }
  const raw=<>
        <div className="gutter" aria-hidden="true"><pre ref={gutter} /></div>
        <textarea readOnly={tab.readOnly} ref={source} data-testid={active ? 'content' : undefined} aria-label={tab.name}
          spellCheck={false} wrap="off" autoCorrect="off" autoCapitalize="off" className="source"
          onBlur={() => history.split()}
          onCompositionStart={event => {
            history.start(event.currentTarget)
            history.composing = true
          }}
          onCompositionEnd={event => {
            history.composing = false
            history.record(event.currentTarget, 'composition')
          }}
          onChange={event => {
            const view = event.currentTarget
            window.desktop.edit(tab.id, view.value, tab.generation)
            history.record(view, (event.nativeEvent as InputEvent).inputType)
          }} />
      </>
  const Panel=tab.readOnly?null:panels[tab.kind]
  const props:EditorProps={
    tab,active,text:last.current,input:source,source:raw,change,
    select(start,end) {
      const el=source.current!
      el.focus()
      el.setSelectionRange(start,end)
      el.scrollTop=Math.max(0,(el.value.slice(0,start).split('\n').length-1)*parseFloat(getComputedStyle(el).lineHeight)-el.clientHeight/3)
    },
    image:mode=>window.desktop.image(tab.id,mode),
    previewImage:src=>window.desktop.previewImage(tab.id,src),
    exportFile:(ext,data)=>window.desktop.exportFile(tab.id,ext,data),
  }
  return (
    <>
      <main role="tabpanel" className="editor" id={'document-' + tab.id} aria-label={tab.name} hidden={!active}>
        {Panel ? <Panel {...props}/> : raw}
      </main>
      {active && <footer>
        <span className={tab.dirty ? 'unsaved' : ''} role="status">
          {tab.readOnly ? '未知版本 · 只读' : busy ? '正在保存…' : tab.dirty ? '未保存' : '已保存'}
        </span>
        <span>{kinds[tab.kind].label}</span>
        <span>{count.toLocaleString('zh-CN')} 行</span>
        <span title={tab.size + ' B'}>{sizeLabel(tab.size)}</span>
        <span className="encoding">{tab.bom ? 'UTF-8 BOM' : 'UTF-8'}</span>
        {tab.eol !== 'none' && <span>{tab.eol === 'mixed' ? '混合换行' : tab.eol}</span>}
      </footer>}
    </>
  )
}

function Conflict({ name, state }: { name: string; state: DeskState }) {
  const modal = useRef<HTMLDialogElement>(null)
  const { base, disk } = state.conflict!
  const missing = disk === null
  useLayoutEffect(() => {
    const dialog = modal.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog className="conflict" ref={modal} aria-labelledby="conflict-title" onCancel={event => {
      event.preventDefault()
      if (!state.busy) window.desktop.resolve('dismiss')
    }}>
      <h2 id="conflict-title">
        <TriangleAlert size={20} aria-hidden="true" />
        {missing ? '无法读取磁盘文件' : '磁盘文件已更改'}
      </h2>
      <strong>{name}</strong>
      <p>{missing ? '文件可能已移动或删除。你可以将本地内容另存为新文件。'
        : '请先对照三个版本。另存为会保留磁盘原件，取消后可以继续编辑。'}</p>
      <div className="versions">
        <section><h3>原始版本</h3><pre tabIndex={0}>{base || '（空文件）'}</pre></section>
        <section><h3>本地编辑</h3><pre tabIndex={0}>{state.text || '（空文件）'}</pre></section>
        <section><h3>当前磁盘</h3><pre tabIndex={0}>{missing ? '无法读取' : disk || '（空文件）'}</pre></section>
      </div>
      {state.error && <p role="alert">{state.error}</p>}
      <div className="actions">
        <button data-resolve="dismiss" disabled={state.busy} onClick={() => window.desktop.resolve('dismiss')}>取消</button>
        <button data-resolve="disk" disabled={missing || state.busy}
          onClick={() => window.desktop.resolve('disk')}>放弃本地修改，载入磁盘</button>
        <button data-resolve="mine" disabled={missing || state.busy}
          onClick={() => window.desktop.resolve('mine')}>用本地内容覆盖磁盘</button>
        <button data-resolve="copy" disabled={state.busy} onClick={() => window.desktop.resolve('copy')}>另存为…</button>
      </div>
    </dialog>
  )
}

function App() {
  const [state, setState] = useState<DeskState | null>(null)
  const [dropping, setDropping] = useState(false)
  const [showDrafts, setShowDrafts] = useState(false)
  const [panel,setPanel]=useState<'tree'|'search'|null>(null)
  const [agentOpen,showAgent]=useState(false)
  const [historyError,setHistoryError]=useState('')
  const [projectVisible,setProjectVisible]=useState(true)
  const [palette,setPalette]=useState<'quick'|'commands'|null>(null)
  const [search,setSearch]=useState<'find'|'replace'|null>(null)
  const [dark,setDark]=useState(()=>localStorage.getItem('xb.theme')==='dark')
  useLayoutEffect(()=>{
    document.documentElement.dataset.theme=dark?'dark':'light'
    localStorage.setItem('xb.theme',dark?'dark':'light')
  },[dark])
  useEffect(() => window.desktop.subscribe(setState), [])
  useEffect(()=>{
    function commit(event:Event){
      if(document.querySelector('dialog[open].md-dialog,dialog[open].grid-dialog')){event.preventDefault();return}
      const el=document.activeElement
      if(el instanceof HTMLElement&&el.closest('.dg-inline,.dg-props input'))el.blur()
    }
    window.addEventListener('xb-commit',commit)
    return ()=>window.removeEventListener('xb-commit',commit)
  },[])
  useEffect(() => {
    function enter(e: DragEvent) {
      if (e.dataTransfer?.types.includes('Files')) setDropping(true)
    }
    function leave(e: DragEvent) {
      if (!e.relatedTarget) setDropping(false)
    }
    function reset() { setDropping(false) }
    window.addEventListener('dragenter', enter, true)
    window.addEventListener('dragleave', leave, true)
    window.addEventListener('drop', reset, true)
    window.addEventListener('blur', reset)
    return () => {
      window.removeEventListener('dragenter', enter, true)
      window.removeEventListener('dragleave', leave, true)
      window.removeEventListener('drop', reset, true)
      window.removeEventListener('blur', reset)
    }
  }, [])

  const active = state?.tabs.find(tab => tab.id === state.activeId)
  function command(id:string) {
    if(state?.conflict)return
    setPalette(null)
    const d=window.desktop
    switch(id){
      case 'theme':setDark(v=>!v);break
      case 'new':d.newText();break
      case 'open':d.open('any');break
      case 'agent':showAgent(true);break
      case 'show-project':showAgent(false);setProjectVisible(true);setPanel(null);setPalette(null);break
      case 'project-new':void d.project({action:'new'});break
      case 'project-open':void d.project({action:'open'});break
      case 'save':d.save(false);break
      case 'saveAs':d.save(true);break
      case 'export':d.exportCopy();break
      case 'close':if(active)d.close(active.id);break
      case 'reopen':d.reopen();break
      case 'tree':setPanel(v=>v==='tree'?null:'tree');break
      case 'search':setPanel(v=>v==='search'?null:'search');break
      case 'quick':case 'commands':setPalette(id);break
      case 'hide-panel':setPanel(null);break
      case 'find':case 'replace':
        window.dispatchEvent(new Event('xb-source'))
        setSearch(id)
        requestAnimationFrame(()=>document.querySelector<HTMLInputElement>('.local-find input')?.select())
        break
    }
  }
  useEffect(()=>{
    const invoke=(event:Event)=>command((event as CustomEvent<string>).detail)
    const fail=(e:Event)=>setHistoryError((e as CustomEvent).detail)
    const hit=(event:Event)=>{
      const detail=(event as CustomEvent).detail
      if(detail.anchor?.pageId&&detail.anchor.nodeId){
        let tries=0
        const locate=()=>{
          const el=document.getElementById('document-'+detail.id)
          if(el&&!el.hidden&&el.querySelector('.dg')){
            window.dispatchEvent(new CustomEvent('xb-focus-node',{detail:detail.anchor}))
          }else if(++tries<25)requestAnimationFrame(locate)
        }
        requestAnimationFrame(locate)
      }else gotoHit(detail)
    }
    window.addEventListener('xb-history-error',fail)
    function shortcut(e:globalThis.KeyboardEvent) {
      if(e.isComposing || !state || state.conflict || palette || !active || !(e.ctrlKey||e.metaKey))return
      const k=e.key.toLowerCase()
      if(k==='s'&&!e.altKey&&!e.defaultPrevented){
        e.preventDefault()
        window.desktop.save(e.shiftKey)
      }else if(k==='tab' || /^[1-9]$/.test(k)){
        const n=state.tabs.length
        const i=k==='tab'?(state.tabs.indexOf(active)+n+(e.shiftKey?-1:1))%n:Number(k)-1
        if(state.tabs[i])window.desktop.activate(state.tabs[i].id)
        e.preventDefault()
      }
    }
    window.addEventListener('xb-command',invoke)
    window.addEventListener('xb-locate',hit)
    window.addEventListener('keydown',shortcut)
    return ()=>{
      window.removeEventListener('xb-command',invoke)
      window.removeEventListener('xb-locate',hit)
      window.removeEventListener('xb-history-error',fail)
      window.removeEventListener('keydown',shortcut)
    }
  })
  useEffect(() => {
    if (state?.activeId === null) document.querySelector<HTMLButtonElement>('[data-open="any"]')?.focus()
    setShowDrafts(false)
  }, [state?.activeId])

  if (!state) return null
  const sidebar=state.project&&(projectVisible||!active||state.project.frozen||state.project.pending)
    ?<ProjectPane key={state.project.root} p={state.project} active={active?.path} error={state.error}/>:null
  return (
    <div className="desk" onKeyDown={e => {
      if (state.conflict || e.key !== 'Escape' || e.nativeEvent.isComposing || palette) return
      if (state.error) window.desktop.dismiss()
      else if(search){setSearch(null);focusEditor()}
      else setShowDrafts(false)
    }}>
      <header>
        <Brand />
        <button className="ai-launch" data-testid="agent-open" title="智能体协作 (Ctrl+Shift+I)" aria-label="智能体协作" onClick={()=>showAgent(true)}>
          <Bot size={16}/><span>智能体</span>{!!state.agent?.pending&&<b>{state.agent.pending}</b>}
        </button>
        {active&&state.project&&<button className="pr-toggle" title="项目侧栏" aria-pressed={projectVisible}
          onClick={()=>setProjectVisible(!projectVisible)}><FolderOpen size={16}/><span>{state.project.name}</span></button>}
        {active ? (
          <>
            <span className="path" title={active.path}>{active.path || active.name}</span>
            <div className="toolbar actions" role="group" aria-label="文件操作">
              {state.recoveries.length > 0 && (
                <button data-testid="show-recovery" aria-expanded={showDrafts}
                  onClick={() => setShowDrafts(open => !open)}>
                  <History size={16} aria-hidden="true" />恢复稿 ({state.recoveries.length})
                </button>
              )}
              <NewMenu />
              <OpenFile />
              <button data-testid="save" title={'保存 (' + shortcuts + 'S)'} disabled={state.busy || active.readOnly}
                onClick={() => window.desktop.save(false)}>
                <Save size={16} aria-hidden="true" />保存
              </button>
              <button data-testid="save-as" title={'另存为 (' + shortcuts + 'Shift+S)'} disabled={state.busy || active.readOnly}
                onClick={() => window.desktop.save(true)}>
                <SaveAll size={16} aria-hidden="true" />另存为
              </button>
              <button data-testid="export-copy" title="导出文本副本，继续编辑当前文档" disabled={state.busy}
                onClick={() => window.desktop.exportCopy()}>
                <FileDown size={16} aria-hidden="true" />导出副本
              </button>
            </div>
          </>
        ) : <span className="mode"><HardDrive size={15} aria-hidden="true" />本地文件</span>}
      </header>
      {agentOpen&&<AgentPanel key={state.project?.root} state={state} close={()=>showAgent(false)}/>}
      {historyError&&<div className="error">{historyError}<button onClick={()=>setHistoryError('')}><X size={14}/></button></div>}
      {state.error && !state.conflict && (
        <div className="error" role="alert">
          <CircleAlert size={17} aria-hidden="true" />
          <span>{state.error}</span>
          <button aria-label="关闭提示" title="关闭提示 (Esc)" onClick={() => window.desktop.dismiss()}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}
      {active ? (
        <>
          {showDrafts && <RecoveryList drafts={state.recoveries} onRestore={() => setShowDrafts(false)} />}
          <div className="workspace-body">
          <SideButtons panel={panel} command={command} dark={dark}/>
          {!panel&&sidebar}
          <Workbench {...{panel,palette,command,state}} dismiss={()=>setPalette(null)}/>
          <div className="work-area">
          <Tabs {...state} />
          {search && <LocalFind replace={search==='replace'} close={()=>{setSearch(null);focusEditor()}}/>}
          {state.tabs.map(tab => (
            <Editor key={tab.id} tab={tab} text={tab.id === active.id ? state.text : undefined} busy={state.busy} />
          ))}
          </div>
          </div>
          {state.conflict && <Conflict name={active.name} state={state} />}
        </>
      ) : <><div className="workspace-body">{sidebar}<Welcome drafts={state.recoveries} recent={state.recent} project={state.project}/></div>
        {palette && <Workbench {...{palette,command,state}} panel={null} dismiss={()=>setPalette(null)}/>}</>}
      {dropping && <div className="drop"><FileUp size={22} />释放以打开文件</div>}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
