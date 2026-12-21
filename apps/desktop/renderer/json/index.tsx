import { Fragment, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import {
  AlignLeft, Check, ChevronRight, ChevronsRightLeft, CircleAlert, Copy, ListTree,
  MessageSquareCode, RotateCcw, X,
} from 'lucide-react'
import type { EditorProps } from '../adapter'
import {
  formatJson, indexAt, parseJson, pathAt, pointer, revalidatePath,
  type JsonDocument, type JsonNode, type Span,
} from '../../../../packages/json/src/index'
import { editLines, keyEdit } from '../../../../packages/json/src/edit'
import { updateJson } from '../../../../packages/json/src/incremental'
import { localSchema, validateSchema, type LocalSchema } from '../../../../packages/json/src/schema'
import { Structure, label } from './Structure'
import { Highlight } from './Highlight'
import './json.css'

const slash = navigator.platform.startsWith('Mac') ? '⌘/' : 'Ctrl+/'

export default function JsonEditor({ input, text, active, tab, source, select, change }: EditorProps) {
  const jsonc = /\.jsonc$/i.test(tab.path || tab.name)
  const [show, setShow] = useState(true)
  const [offer, setOffer] = useState(false)
  const [message, setMessage] = useState('')
  const [offset, setOffset] = useState(0)
  const [pin, setPin] = useState<{ doc: JsonDocument, offset: number }>()
  const [limit, setLimit] = useState(200)
  const [schema,setSchema] = useState<{name:string, compiled:LocalSchema}>()
  const [expanded,setExpanded] = useState(true)
  const trail = useRef<HTMLElement>(null)
  const [, refresh] = useState(0)
  // During typing the textarea can be newer than a main-process snapshot.
  const value = active ? input.current?.value ?? text : ''
  const previousParse = useRef<{ doc: JsonDocument, jsonc: boolean }>(undefined)
  const doc = useMemo(() => {
    const previous = previousParse.current
    return previous?.jsonc === jsonc && input.current
      ? updateJson(previous.doc, value, input.current.selectionStart, jsonc)
      : parseJson(value, jsonc)
  }, [value, jsonc, input])
  useLayoutEffect(() => { previousParse.current = { doc, jsonc } }, [doc, jsonc])
  const checked = useMemo(() => active && schema ? validateSchema(doc,schema.compiled) : undefined,[doc,schema,active])
  const path = useMemo(() => pathAt(doc.root, offset), [doc, offset])
  const line = indexAt(doc.lines, offset, n => n)
  const issue = doc.diagnostics[0]
  const reason = issue ? '请先修复第 ' + issue.line + ' 行的错误' : undefined

  useLayoutEffect(() => {
    if (!active) return
    const el = input.current!
    const cursor = () => setOffset(el.selectionStart)
    const update = () => {
      cursor()
      // Native input is normally followed by selectionchange for the same edit.
      if (previousParse.current?.doc.source !== el.value) refresh(n => n + 1)
    }
    const frame = requestAnimationFrame(update)
    el.addEventListener('selectionchange', update)
    el.addEventListener('input', update)
    el.addEventListener('select', cursor)
    return () => {
      cancelAnimationFrame(frame)
      el.removeEventListener('selectionchange', update)
      el.removeEventListener('input', update)
      el.removeEventListener('select', cursor)
    }
  }, [input, active, tab.generation])
  useLayoutEffect(() => {
    setOffer(false)
    setMessage('')
    setLimit(200)
  }, [doc, active])
  useLayoutEffect(() => { setPin(undefined) }, [tab.generation])
  useLayoutEffect(() => {
    if (trail.current) trail.current.scrollLeft = trail.current.scrollWidth
  }, [path])

  function current() {
    const now = input.current!.value
    return doc.source === now ? doc : parseJson(now, jsonc)
  }
  async function chooseSchema() {
    try {
      const chosen=await window.desktop.schema()
      if (chosen) {
        setSchema({name:chosen.name,compiled:localSchema(chosen.text)})
        setExpanded(true)
      }
    } catch (error) {setMessage(String(error))}
  }
  function locate(span: Span, remember = false) {
    if (value !== input.current!.value) {
      setMessage('内容已更新，请重新选择')
      refresh(n => n + 1)
      return
    }
    if (remember) setPin({ doc, offset: span.start })
    select(span.start, span.end)
    setOffset(span.start)
  }
  function previous() {
    if (!pin) return
    const target = revalidatePath(pin.doc, pin.offset, current())
    if (!target) return setMessage('原位置已变更或存在多个匹配，请重新选择节点')
    locate(target, true)
    setMessage('已复核并定位原节点')
  }
  function apply(edit: Span & { text: string }) {
    const el = input.current!
    if (edit.text === el.value) el.setSelectionRange(edit.start, edit.end)
    else change(edit.text, edit.start, edit.end)
    setOffset(el.selectionStart)
    refresh(n => n + 1)
    el.focus({ preventScroll: true })
  }
  function comment() {
    if (!jsonc) {
      setOffer(true)
      return
    }
    const el = input.current!
    apply(editLines(el.value, el.selectionStart, el.selectionEnd, 'comment'))
  }
  function format(compact: boolean) {
    const latest = current()
    if (latest.diagnostics.length) {
      setShow(true)
      locate(latest.diagnostics[0])
      return
    }
    const formatted = formatJson(latest, compact)
    if (formatted === undefined) return setMessage('格式化结果超过文档大小上限')
    // Translate selection through the unchanged token sequence.
    const after = parseJson(formatted, jsonc)
    function map(position: number) {
      const i = indexAt(latest.tokens, position, t => t.start)
      if (i < 0) return 0
      const token = after.tokens[i]
      return Math.min(token.end, token.start + position - latest.tokens[i].start)
    }
    const el = input.current!
    apply({ text: formatted, start: map(el.selectionStart), end: map(el.selectionEnd) })
  }
  async function copy(asPath: boolean) {
    const latest = current()
    const trail = pathAt(latest.root, input.current!.selectionStart)
    const node = trail.at(-1)
    if (!node) return
    const data = asPath ? pointer(trail) : latest.source.slice(node.start, node.end)
    const ok = await window.desktop.copyText(data).catch(() => false)
    setMessage(ok ? !asPath ? '已复制原始值' : data ? '已复制路径 ' + data : '已复制根路径（空字符串）' : '未能写入剪贴板')
  }
  function onKey(event: KeyboardEvent) {
    if (event.target !== input.current || event.nativeEvent.isComposing || event.altKey || event.defaultPrevented) return
    if (event.key === 'Escape') { setOffer(false); setMessage(''); return }
    if (event.ctrlKey || event.metaKey) {
      if (event.key === '/') {
        event.preventDefault()
        comment()
      }
      return
    }
    if (!['Tab', 'Enter', 'Backspace', '{', '}', '[', ']', '"'].includes(event.key)) return
    const el = input.current!
    const edit = keyEdit(current(), el.selectionStart, el.selectionEnd, event.key, event.shiftKey)
    if (edit) {
      event.preventDefault()
      apply(edit)
    }
  }

  return <div className="json-editor">
    <div className="json-tools" role="group" aria-label="JSON 编辑工具">
      <strong>{jsonc ? 'JSONC' : '严格 JSON'}</strong>
      <button title={reason || '使用两个空格缩进'} disabled={!doc.root} onClick={() => format(false)}>
        <AlignLeft size={16}/>美化
      </button>
      <button title={reason || '移除可省略的空白'} disabled={!doc.root} onClick={() => format(true)}>
        <ChevronsRightLeft size={16}/>压缩
      </button>
      <button title={'切换行注释 (' + slash + ')'} onClick={comment}><MessageSquareCode size={16}/>注释</button>
      <button title={reason || '复制 JSON Pointer'} disabled={!doc.root} onClick={() => copy(true)}>
        <Copy size={15}/>复制路径
      </button>
      <button title={reason || '复制节点的原始值'} disabled={!doc.root} onClick={() => copy(false)}>复制值</button>
      <button title="选择本地 JSON Schema，检查 2020-12 基础约束，不加载外部引用"
        onClick={chooseSchema} aria-pressed={!!schema}>本地 Schema</button>
      <button className="json-toggle" aria-pressed={show} onClick={() => setShow(!show)}>
        <ListTree size={16}/>{issue ? '问题列表' : '结构树'}
      </button>
    </div>
    {(offer || message) && <div role="status" className="json-note">
      {offer ? <>
        <span>严格 JSON 不支持注释。请将新文件扩展名设为 .jsonc，原件会保留。</span>
        <button onClick={() => { setOffer(false); window.desktop.save(true) }}>另存为 JSONC</button>
      </> : <span title={message}>{message}</span>}
      <button aria-label="关闭 JSON 提示" onClick={() => { setOffer(false); setMessage(''); input.current?.focus() }}>
        <X size={16}/>
      </button>
    </div>}
    {checked && schema && <section className="json-schema" aria-label="Schema 校验">
      <div className="json-note">
        <span title={schema.name}>Schema · {schema.name}</span>
        {checked.notice && <span className="json-invalid" title={checked.notice}>{checked.notice}</span>}
        {checked.diagnostics.length>0 ? <button aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
          {checked.diagnostics.length} 处 Schema 问题 {expanded?'收起':'展开'}
        </button> : !checked.notice && <strong className="json-string">所选约束校验通过</strong>}
        <button onClick={()=>setSchema(undefined)} aria-label="移除 Schema"><X size={15}/></button>
      </div>
      {expanded && checked.diagnostics.map((d,i)=><button key={i} className="json-diagnostic" onClick={()=>locate(d)}>
        <span>第 {d.line} 行，第 {d.column} 列</span>{d.message}
      </button>)}
    </section>}
    <div className="json-context">
      {issue ? <button className="json-problem" onClick={() => { setShow(true); locate(issue) }}>
        <CircleAlert size={15}/><span>{doc.diagnostics.length} 处问题 · 第 {issue.line} 行，第 {issue.column} 列　{issue.message}</span>
      </button> : <>
        <Check size={16} className="json-string" aria-label="语法有效"/>
        <nav ref={trail} className="json-trail" aria-label="JSON 路径">
          {path.map((node, i) => i > 0 && i < path.length - 30
            ? i === 1 ? <span key="more">…</span> : null
            : <Fragment key={node.start}>
              {i > 0 && <ChevronRight size={13}/>}
              <button onClick={() => locate(node, true)} title={label(node, path[i - 1])}>{label(node, path[i - 1])}</button>
            </Fragment>)}
        </nav>
        {pin && pin.doc.source !== value && <button onClick={previous} title="根据原路径和数组项内容重新定位">
          <RotateCcw size={14}/>回到原节点
        </button>}
      </>}
      <span>行 {line + 1}　列 {offset - doc.lines[line] + 1}</span>
    </div>
    <div className="json-work">
      <div className="json-source" onKeyDown={onKey}>
        {source}
        {active && <Highlight input={input} doc={doc} offset={offset}/>}
      </div>
      {active && show && <div className="json-panel">
        {issue ? <section className="json-structure" aria-label="JSON 问题列表">
          <div className="json-heading"><strong>问题 · {doc.diagnostics.length}</strong>修复后更新结构树</div>
          <div className="json-rows">
            {doc.diagnostics.slice(0, limit).map((d, i) =>
              <button key={i} className="json-diagnostic" onClick={() => locate(d)}>
                <span>第 {d.line} 行，第 {d.column} 列</span>{d.message}
              </button>)}
            {doc.diagnostics.length > limit && <button onClick={() => setLimit(limit + 200)}>显示更多</button>}
          </div>
        </section> : <Structure doc={doc} path={path} locate={node => locate(node, true)}/>}
      </div>}
    </div>
  </div>
}
