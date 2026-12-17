import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Braces, ChevronRight, CircleAlert, FileText, FileUp, FolderOpen, LockKeyhole,
  Network, NotebookText, Table2, X,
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

function Welcome() {
  const entries: FileKind[] = ['diagram', 'markdown', 'json', 'table']
  return (
    <main className="welcome">
      <section>
        <div className="hero">
          <div>
            <h1>打开本地文档</h1>
            <p>选择文件，或直接拖入窗口查看原文。</p>
            <OpenFile />
          </div>
          <Illustration />
        </div>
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
      {tabs.map(({ id, kind, name, path }, i) => {
        const { Icon } = kinds[kind]
        const selected = id === activeId
        const parent = path.split(/[\\/]/).at(-2)
        return (
          <div key={id} role="presentation" className={selected ? 'tab current' : 'tab'}>
            <button role="tab" title={path} aria-selected={selected} aria-controls="document"
              tabIndex={selected ? 0 : -1} onKeyDown={event => navigate(event, i)}
              onClick={() => window.desktop.activate(id)}>
              <Icon className={kind} size={16} aria-hidden="true" />
              <span>{name}</span>
              {duplicates.has(name) && parent && <small>{parent}</small>}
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

type Scroll = { left: number, top: number }
function Reader({ tab, text, positions }: { tab: Tab; text: string; positions: Map<string, Scroll> }) {
  const count = useMemo(() => countLines(text), [text])
  const source = useRef<HTMLPreElement>(null)
  const gutter = useRef<HTMLPreElement>(null)

  useLayoutEffect(() => {
    const view = source.current!
    const numbers = gutter.current!
    const saved = positions.get(tab.id)
    view.scrollTo(saved?.left ?? 0, saved?.top ?? 0)
    if (!document.activeElement?.closest('.tab-list')) view.focus({ preventScroll: true })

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
      positions.set(tab.id, { top: view.scrollTop, left: view.scrollLeft })
      view.removeEventListener('scroll', sync)
      observer.disconnect()
    }
  }, [tab.id, count, positions])

  return (
    <>
      <main role="tabpanel" className="reader" id="document" aria-label={tab.name}>
        <div className="gutter" aria-hidden="true"><pre ref={gutter} /></div>
        <pre data-testid="content" ref={source} tabIndex={0} role="textbox" aria-readonly="true"
          aria-multiline="true" aria-label={tab.name} className="source">{text}</pre>
        {!text && <span className="empty">文件内容为空</span>}
      </main>
      <footer>
        <span>{kinds[tab.kind].label}</span>
        <span>{count.toLocaleString('zh-CN')} 行</span>
        <span title={tab.size + ' B'}>{sizeLabel(tab.size)}</span>
        <span className="encoding">{tab.bom ? 'UTF-8 BOM' : 'UTF-8'}</span>
        {tab.eol !== 'none' && <span>{tab.eol === 'mixed' ? '混合换行' : tab.eol}</span>}
      </footer>
    </>
  )
}

function App() {
  const [state, setState] = useState<DeskState | null>(null)
  const [dropping, setDropping] = useState(false)
  const positions = useRef(new Map<string, Scroll>())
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
    const live = new Set(state?.tabs.map(tab => tab.id))
    for (const id of positions.current.keys()) if (!live.has(id)) positions.current.delete(id)
    document.title = active ? active.name + ' · X-Builder' : 'X-Builder'
    if (state && !active) document.querySelector<HTMLButtonElement>('[data-open="any"]')?.focus()
  }, [state, active])

  if (!state) return null
  return (
    <div className="desk" onKeyDown={e => {
      if (state.error && e.key === 'Escape') window.desktop.dismiss()
    }}>
      <header>
        <Brand />
        {active && <span className="path" title={active.path}>{active.path}</span>}
        <span className="mode"><LockKeyhole size={13} aria-hidden="true" />本地只读</span>
        {active && <OpenFile />}
      </header>
      {state.error && (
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
          <Tabs {...state} />
          <Reader key={active.id} tab={active} text={state.text} positions={positions.current} />
        </>
      ) : <Welcome />}
      {dropping && <div className="drop"><FileUp size={22} />释放以打开文件</div>}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
