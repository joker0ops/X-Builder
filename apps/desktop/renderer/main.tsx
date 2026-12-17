import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Braces, ChevronRight, CircleAlert, FileDown, FilePlus2, FileText, FileUp, FolderOpen,
  History, HardDrive, Network, NotebookText, Save, SaveAll, Table2, TriangleAlert, X,
} from 'lucide-react'
import type { DeskState, FileKind } from '../shared'
import { Brand, Illustration } from './Artwork'
import './style.css'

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

function Welcome({ drafts }: { drafts: Recoveries }) {
  const entries: FileKind[] = ['diagram', 'markdown', 'json', 'table']
  return (
    <main className="welcome">
      <section>
        <div className="hero">
          <div>
            <h1>编辑本地文档</h1>
            <p>新建文本，或将文件拖入窗口编辑原文。</p>
            <div className="actions"><OpenFile /><NewText /></div>
          </div>
          <Illustration />
        </div>
        <RecoveryList drafts={drafts} />
        <h2 id="type-label">按类型打开</h2>
        <div className="choices" aria-labelledby="type-label" role="group">
          {entries.map(kind => {
            const { label, Icon, extensions } = kinds[kind]
            return (
              <button key={kind} data-open={kind} aria-label={'打开' + label + '文件'}
                onClick={() => window.desktop.open(kind)}>
                <Icon size={23} strokeWidth={1.7} className={kind} aria-hidden="true" />
                <span><strong>{label}</strong><small>{extensions}</small></span>
                <ChevronRight size={15} aria-hidden="true" />
              </button>
            )
          })}
        </div>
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
          <div key={id} role="presentation" className={selected ? 'tab current' : 'tab'}>
            <button role="tab" title={path || name} aria-selected={selected} aria-controls={'document-' + id}
              tabIndex={selected ? 0 : -1} onKeyDown={event => navigate(event, i)}
              onMouseDown={event => event.preventDefault()}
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

function Editor({ tab, text, busy }: { tab: Tab; text?: string; busy: boolean }) {
  const active = text !== undefined
  const count = useMemo(() => countLines(text ?? ''), [text])
  const source = useRef<HTMLTextAreaElement>(null)
  const gutter = useRef<HTMLPreElement>(null)

  // Keep each editing host mounted. Only a different snapshot (e.g. a disk
  // reload) should replace its value, never the echo of a local keystroke.
  useLayoutEffect(() => {
    const view = source.current!
    if (text === undefined || view.value === text) return
    const { selectionStart, selectionEnd, selectionDirection, scrollTop, scrollLeft } = view
    view.value = text
    view.setSelectionRange(selectionStart, selectionEnd, selectionDirection)
    view.scrollTo(scrollLeft, scrollTop)
  }, [text])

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
  }, [active, count])

  return (
    <>
      <main role="tabpanel" className="editor" id={'document-' + tab.id} aria-label={tab.name} hidden={!active}>
        <div className="gutter" aria-hidden="true"><pre ref={gutter} /></div>
        <textarea ref={source} data-testid={active ? 'content' : undefined} aria-label={tab.name}
          spellCheck={false} wrap="off" autoCorrect="off" autoCapitalize="off" className="source"
          onChange={event => window.desktop.edit(tab.id, event.currentTarget.value, tab.generation)} />
      </main>
      {active && <footer>
        <span className={tab.dirty ? 'unsaved' : ''} role="status">
          {busy ? '正在保存…' : tab.dirty ? '未保存' : '已保存'}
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
  useEffect(() => window.desktop.subscribe(setState), [])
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
  useEffect(() => {
    if (state?.activeId === null) document.querySelector<HTMLButtonElement>('[data-open="any"]')?.focus()
    setShowDrafts(false)
  }, [state?.activeId])

  if (!state) return null
  return (
    <div className="desk" onKeyDown={e => {
      if (state.conflict || e.key !== 'Escape') return
      if (state.error) window.desktop.dismiss()
      else setShowDrafts(false)
    }}>
      <header>
        <Brand />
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
              <NewText />
              <OpenFile />
              <button data-testid="save" title={'保存 (' + shortcuts + 'S)'} disabled={state.busy}
                onClick={() => window.desktop.save(false)}>
                <Save size={16} aria-hidden="true" />保存
              </button>
              <button data-testid="save-as" title={'另存为 (' + shortcuts + 'Shift+S)'} disabled={state.busy}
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
          <Tabs {...state} />
          {state.tabs.map(tab => (
            <Editor key={tab.id} tab={tab} text={tab.id === active.id ? state.text : undefined} busy={state.busy} />
          ))}
          {state.conflict && <Conflict name={active.name} state={state} />}
        </>
      ) : <Welcome drafts={state.recoveries} />}
      {dropping && <div className="drop"><FileUp size={22} />释放以打开文件</div>}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
