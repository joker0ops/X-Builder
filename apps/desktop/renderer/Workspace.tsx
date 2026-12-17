import { Fragment, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import {
  Braces, ChevronRight, Command, FileText, Folder, Network, NotebookText, Search, Table2, X,
} from 'lucide-react'
import type { DeskState, TabInfo } from '../shared'
import './workspace.css'

type Props = {
  state: DeskState
  panel: 'tree' | 'search' | null
  palette: 'quick' | 'commands' | null
  dismiss: () => void
  command: (id: string) => void
}

const icons = { diagram: Network, markdown: NotebookText, json: Braces, table: Table2, any: FileText }
const shortcut = navigator.platform.startsWith('Mac') ? '⌘' : 'Ctrl+'
const commands = [
  ['new', '新建文本', 'N'], ['open', '打开文件…', 'O'], ['save', '保存', 'S'],
  ['saveAs', '另存为…', 'Shift+S'], ['export', '导出文本副本…'], ['close', '关闭标签页', 'W'],
  ['reopen', '重新打开已关闭的标签页', 'Shift+T'], ['tree', '切换文件树', 'B'],
  ['search', '全文搜索已打开的文档', 'Shift+F'], ['quick', '快速打开', 'P'],
  ['theme', '切换浅色与深色主题'], ['find', '在当前文档中查找', 'F'],
]

function FileLabel({ tab }: { tab: TabInfo }) {
  const Icon = icons[tab.kind]
  return <>
    <Icon size={16} className={tab.kind} aria-hidden="true" />
    <span className="ws-name">{tab.name}</span>
    {tab.dirty && <span className="dirty" role="img" aria-label="未保存" />}
  </>
}

function directory(tab: TabInfo) {
  return tab.path.slice(0, -tab.name.length)
}

type Branch = { path: string; folders: Map<string, Branch>; files: TabInfo[] }

function FileTree({ tabs, activeId, activate }: Pick<DeskState, 'tabs' | 'activeId'> & { activate: (id: string) => void }) {
  const tree = useRef<HTMLDivElement>(null)
  const root: Branch = { path: '', folders: new Map(), files: [] }
  for (const tab of tabs) {
    let parent = root
    const path = directory(tab)
    const parts = path.startsWith('/') ? path.match(/\/+|[^/]+\//g) : path.match(/[\\/]+|[^\\/]+[\\/]/g)
    for (const part of parts ?? []) {
      if (!parent.folders.has(part)) parent.folders.set(part, { path: parent.path + part, folders: new Map(), files: [] })
      parent = parent.folders.get(part)!
    }
    parent.files.push(tab)
  }

  const active = tabs.find(tab => tab.id === activeId)
  useLayoutEffect(() => {
    const file = tree.current?.querySelector<HTMLElement>('[aria-current="page"]')
    if (!file) return
    for (let folder = file.closest('details'); folder; folder = folder.parentElement?.closest('details') ?? null) {
      folder.open = true
    }
    file.scrollIntoView({ block: 'nearest' })
  }, [activeId, active?.path])

  function rows(parent: Branch): ReactNode {
    return <>
      {Array.from(parent.folders.values(), folder => {
        // Collapse single-child chains without removing the path that distinguishes two files.
        while (folder.folders.size === 1 && !folder.files.length) folder = folder.folders.values().next().value!
        return (
          <details key={folder.path} open>
            <summary title={folder.path}>
              <ChevronRight size={14} aria-hidden="true" /><Folder size={16} aria-hidden="true" />
              <span className="ws-path"><bdi dir="ltr">{folder.path.slice(parent.path.length)}</bdi></span>
            </summary>
            <div>{rows(folder)}</div>
          </details>
        )
      })}
      {parent.files.map(tab => (
        <button key={tab.id} data-file-id={tab.id} title={tab.path || tab.name}
          aria-current={activeId === tab.id ? 'page' : undefined} onClick={() => activate(tab.id)}>
          <FileLabel tab={tab} />
        </button>
      ))}
    </>
  }

  return (
    <div className="ws-tree" ref={tree} data-testid="tree" onKeyDown={event => {
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
      const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('summary,button')).filter(el => el.checkVisibility())
      event.preventDefault()
      items[items.indexOf(event.target as HTMLElement) + (event.key === 'ArrowUp' ? -1 : 1)]?.focus()
    }}>
      {rows(root)}
    </div>
  )
}

type Hit = Awaited<ReturnType<typeof window.desktop.find>>[number]

function WorkspaceSearch({ tabs, onLocate }: { tabs: TabInfo[]; onLocate: (hit: Hit) => void }) {
  const [query, setQuery] = useState('')
  const [result, setResult] = useState<{ query: string; revision: string; hits: Hit[]; error?: boolean }>()
  const revision = tabs.map(t => [t.id, t.generation, t.revision].join(':')).join(',')
  const current = query && result?.query === query && revision === result.revision ? result : undefined

  // Invalidate both pending and visible offsets on edit, reload or close, even if the query is unchanged.
  useEffect(() => {
    if (!query) return
    let stale = false
    const timer = window.setTimeout(async () => {
      try {
        const hits = await window.desktop.find(query)
        if (!stale) setResult({ query, revision, hits })
      } catch {
        if (!stale) setResult({ query, revision, hits: [], error: true })
      }
    }, 120)
    return () => { stale = true; clearTimeout(timer) }
  }, [query, revision])

  const files = new Map(tabs.map(tab => [tab.id, tab]))
  const hits = current?.hits ?? []
  const match = new RegExp('(' + query.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&') + ')', 'iu')
  const status = !query ? '在已打开的文档中搜索' : !current ? '正在搜索…'
    : current.error ? '搜索失败，请重新输入关键词' : !hits.length ? '没有匹配的内容'
    : hits.length === 200 ? '显示前 200 处匹配' : hits.length + ' 处匹配'

  return (
    <div className="ws-search" onKeyDown={event => {
      if (event.nativeEvent.isComposing) return
      if (event.key === 'Enter' && event.target instanceof HTMLInputElement && hits.length) {
        event.preventDefault()
        onLocate(hits[0])
      } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        const rows = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('input,button'))
        event.preventDefault()
        rows[rows.indexOf(event.target as HTMLElement) + (event.key === 'ArrowUp' ? -1 : 1)]?.focus()
      }
    }}>
      <label className="ws-field">
        <Search size={16} aria-hidden="true" />
        <input data-testid="workspace-search" autoFocus maxLength={1024} spellCheck={false}
          placeholder="搜索已打开的文档" aria-label="搜索已打开的文档" value={query}
          onChange={event => setQuery(event.currentTarget.value)} />
      </label>
      <p role="status">{status}</p>
      <div className="ws-results">
        {hits.map(({ id, start, line, preview }, index) => {
          const tab = files.get(id)
          if (!tab) return null
          return (
            <Fragment key={id + ':' + start}>
              {hits[index - 1]?.id !== id && (
                <div className="ws-group" title={tab.path || tab.name}>
                  <div><FileLabel tab={tab} /></div>
                  {tab.path && <small className="ws-path"><bdi dir="ltr">{directory(tab)}</bdi></small>}
                </div>
              )}
              <button data-testid="hit" title={(tab.path || tab.name) + ' · 第 ' + line + ' 行\n' + preview}
                onClick={() => onLocate(hits[index])}>
                <small aria-label={'第 ' + line + ' 行'}>{line}</small>
                <span>{preview.split(match).map((part, i) => i % 2 ? <mark key={i}>{part}</mark> : part)}</span>
              </button>
            </Fragment>
          )
        })}
      </div>
    </div>
  )
}

function normalize(text: string) {
  return text.normalize('NFKC').toLowerCase().replaceAll('\\', '/').replace(/\s+/g, '')
}

// Exact names come first, followed by prefixes, substrings, then ordered characters.
function rank(text: string, query: string) {
  const value = normalize(text)
  if (value === query) return 0
  if (value.startsWith(query)) return 1
  if (value.includes(query)) return 2
  let next = 0
  for (const char of query) {
    const index = value.indexOf(char, next)
    if (index < 0) return Infinity
    next = index + char.length
  }
  return 3
}

function Palette({ state, palette, dismiss, command, activate }: Props & { activate: (id: string) => void }) {
  const modal = useRef<HTMLDialogElement>(null)
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(0)
  const quick = palette === 'quick'
  const title = quick ? '快速打开' : '命令面板'
  const needle = normalize(query)
  const options = (quick ? state.tabs.map(tab => ({
    id: tab.id, tab, label: tab.name, key: '', score: Math.min(rank(tab.name, needle), rank(tab.path, needle) + 2),
  })) : commands.filter(([id]) => state.activeId || ['new', 'open', 'reopen', 'theme'].includes(id)).map(([id, label, key]) => ({
    id, label, key, tab: undefined, score: Math.min(rank(label, needle), rank(id, needle)),
  }))).filter(item => Number.isFinite(item.score)).sort((a, b) => a.score - b.score)
  const selected = Math.min(cursor, options.length - 1)

  useLayoutEffect(() => {
    const dialog = modal.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  useLayoutEffect(() => {
    modal.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [selected, query])

  function choose(id: string) {
    if (quick) {
      dismiss()
      activate(id)
    } else command(id)
  }
  function navigate(event: KeyboardEvent) {
    event.stopPropagation()
    if (event.nativeEvent.isComposing || !options.length) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setCursor((selected + (event.key === 'ArrowUp' ? -1 : 1) + options.length) % options.length)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      choose(options[selected].id)
    }
  }

  return (
    <dialog className="ws-palette" ref={modal} aria-label={title}
      onCancel={event => { event.preventDefault(); dismiss() }}
      onMouseDown={event => { if (event.target === event.currentTarget) dismiss() }}>
      <div className="ws-field">
        {quick ? <Search size={18} aria-hidden="true" /> : <Command size={18} aria-hidden="true" />}
        <input data-testid="palette" role="combobox" aria-label={title} aria-expanded="true"
          aria-controls="ws-options" aria-activedescendant={selected >= 0 ? 'ws-option-' + selected : undefined}
          placeholder={quick ? '按文件名或路径快速打开' : '搜索命令'} spellCheck={false} value={query}
          onKeyDown={navigate} onChange={event => { setQuery(event.currentTarget.value); setCursor(0) }} />
        <button aria-label={'关闭' + title} title="关闭 (Esc)" onClick={dismiss}><X size={16} aria-hidden="true" /></button>
      </div>
      <div id="ws-options" role="listbox" aria-label={title}>
        {options.map(({ id, tab, label, key }, i) => (
          <button role="option" aria-selected={selected === i} id={'ws-option-' + i} key={id} tabIndex={-1}
            title={tab?.path || label} onMouseDown={event => event.preventDefault()} onClick={() => choose(id)}>
            {tab ? <>
              <FileLabel tab={tab} />
              <small className="ws-path"><bdi dir="ltr">{directory(tab) || '未命名文档'}</bdi></small>
            </> : <>{label}{key && <kbd>{shortcut + key}</kbd>}</>}
          </button>
        ))}
      </div>
      {!options.length && <p role="status">{quick ? '没有匹配的已打开文档' : '没有匹配的命令'}</p>}
    </dialog>
  )
}

function panelWidth(value: number) {
  return Math.min(280, Math.max(200, value))
}

export default function Workspace(props: Props) {
  const { state, panel, palette, command } = props
  const [width, setWidth] = useState(() => panelWidth(Number(localStorage.getItem('xb.panelWidth')) || 248))
  const title = panel === 'tree' ? '已打开的文档' : '全文检索'
  function close() { command('hide-panel') }
  function closeOverlay() {
    if (panel && matchMedia('(max-width: 900px)').matches) close()
  }
  function activate(id: string) {
    window.desktop.activate(id)
    closeOverlay()
  }

  return (
    <>
      {panel && (
        <aside className="ws-side" style={{ width }} aria-label={title}
          onKeyDown={event => {
            if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
              event.stopPropagation()
              close()
            }
          }}>
          <div className="ws-heading">
            <h2>{title}</h2>
            {panel === 'tree' && <small>{state.tabs.length}</small>}
            <button aria-label="关闭侧栏" title="关闭侧栏 (Esc)" onClick={close}><X size={16} aria-hidden="true" /></button>
          </div>
          {panel === 'tree' ? <FileTree tabs={state.tabs} activeId={state.activeId} activate={activate} />
            : <WorkspaceSearch tabs={state.tabs} onLocate={({ id, start, end }) => {
                window.desktop.locate(id, start, end)
                closeOverlay()
              }} />}
          <div role="separator" tabIndex={0} aria-label="调整侧栏宽度" aria-orientation="vertical"
            aria-valuemin={200} aria-valuemax={280} aria-valuenow={width}
            onPointerDown={event => event.currentTarget.setPointerCapture(event.pointerId)}
            onPointerMove={event => {
              const separator = event.currentTarget
              if (separator.hasPointerCapture(event.pointerId)) {
                setWidth(panelWidth(Math.round(event.clientX - separator.parentElement!.getBoundingClientRect().left)))
              }
            }}
            onLostPointerCapture={() => localStorage.setItem('xb.panelWidth', String(width))}
            onKeyDown={event => {
              if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
              event.preventDefault()
              const next = panelWidth(width + (event.key === 'ArrowLeft' ? -8 : 8))
              setWidth(next)
              localStorage.setItem('xb.panelWidth', String(next))
            }} />
        </aside>
      )}
      {palette && <Palette key={palette} {...props} activate={activate} />}
    </>
  )
}
