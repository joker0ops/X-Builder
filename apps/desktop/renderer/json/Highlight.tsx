import { memo, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { EditorProps } from '../adapter'
import { indexAt, type JsonDocument } from '../../../../packages/json/src/index'

/** Only paint visible lines. The textarea retains selection, caret and scrolling. */
export const Highlight = memo(function Highlight({ input, doc, offset }: Pick<EditorProps, 'input'> & { doc: JsonDocument, offset: number }) {
  const layer = useRef<HTMLPreElement>(null)
  const [range, setRange] = useState([0, 80])
  useLayoutEffect(() => {
    const el = input.current!
    const pre = layer.current!
    const line = parseFloat(getComputedStyle(el).lineHeight)
    function sync() {
      const first = Math.floor(el.scrollTop / line)
      const last = first + Math.ceil(el.clientHeight / line) + 2
      pre.style.width = el.clientWidth + 'px'
      pre.style.height = el.clientHeight + 'px'
      pre.style.left = el.offsetLeft + 'px'
      pre.scrollLeft = el.scrollLeft
      pre.scrollTop = el.scrollTop % line
      setRange(old => old[0] === first && old[1] === last ? old : [first, last])
    }
    const resize = new ResizeObserver(sync)
    resize.observe(el)
    el.addEventListener('scroll', sync)
    sync()
    return () => {
      resize.disconnect()
      el.removeEventListener('scroll', sync)
    }
  }, [input])
  useLayoutEffect(() => {
    const el = input.current!
    layer.current!.scrollLeft = el.scrollLeft
    layer.current!.scrollTop = el.scrollTop % parseFloat(getComputedStyle(el).lineHeight)
  })

  const { source, tokens, lines } = doc
  const close = tokens[indexAt(tokens, offset, t => t.start)]
  const prev = tokens[indexAt(tokens, offset - 1, t => t.start)]
  const bracket = close?.match !== undefined && close.start === offset ? close : prev?.end === offset ? prev : undefined
  const from = lines[range[0]] ?? 0
  const to = lines[range[1]] ?? source.length
  const spans: ReactNode[] = []
  let pos = from
  for (let i = Math.max(0, indexAt(tokens, from, t => t.start)); i < tokens.length; i++) {
    const { start, end, kind } = tokens[i]
    if (start >= to || spans.length > 6000) break
    if (end <= from) continue
    if (start > pos) spans.push(source.slice(pos, start))
    const pair = bracket?.match !== undefined && (start === bracket.start || start === bracket.match)
    const style = pair ? 'json-match' : kind.length > 1 ? 'json-' + kind : undefined
    const raw = source.slice(Math.max(from, start), Math.min(end, to))
    // A character inserted above the viewport shifts all subsequent offsets.
    // Keep their spans mounted while the token sequence is unchanged.
    spans.push(style ? <span className={style} key={i}>{raw}</span> : raw)
    pos = end
  }
  return <pre ref={layer} aria-hidden="true" className="json-highlight">{spans}{source.slice(pos, to)}</pre>
})
