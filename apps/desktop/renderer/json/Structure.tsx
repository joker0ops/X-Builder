import { useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown } from 'lucide-react'
import type { JsonDocument, JsonNode } from '../../../../packages/json/src/index'

export function label(node: JsonNode, parent?: JsonNode) {
  if (!parent) return '根'
  if (parent.kind === 'array') return '[' + node.name + ']'
  return node.name.trim() ? node.name : JSON.stringify(node.name)
}

type Props = { doc: JsonDocument, path: JsonNode[], locate(node: JsonNode): void }
type Row = { node: JsonNode, parent?: JsonNode, level: number }

export function Structure({ doc, path, locate }: Props) {
  const selected = path.at(-1)
  const [expanded, setExpanded] = useState(() => new Set(path.slice(0, -1)))
  const [limit, setLimit] = useState(500)
  const active = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    // Node references belong to a single revision. Never reuse offsets for a new tree.
    setExpanded(old => {
      const next = new Set(old.has(doc.root!) ? old : [])
      next.add(doc.root!)
      for (const item of path.slice(0, -1)) next.add(item)
      return next
    })
  }, [doc, selected])
  useLayoutEffect(() => {
    active.current?.scrollIntoView({ block: 'nearest' })
  }, [expanded, selected])

  function toggle(node: JsonNode) {
    const next = new Set(expanded)
    if (next.has(node)) next.delete(node)
    else next.add(node)
    setExpanded(next)
  }
  const pending: Row[] = [{ node: doc.root!, level: 0 }]
  const rows: Row[] = []
  while (pending.length && rows.length < limit) {
    const row = pending.pop()!
    rows.push(row)
    if (!expanded.has(row.node)) continue
    for (let i = Math.min(row.node.children.length, limit) - 1; i >= 0; i--)
      pending.push({ node: row.node.children[i], parent: row.node, level: row.level + 1 })
  }
  function unfold() {
    const nodes = new Set<JsonNode>([doc.root!])
    for (const item of nodes) for (const child of item.children) if (child.children.length) nodes.add(child)
    setExpanded(nodes)
  }

  return <section className="json-structure" aria-label="JSON 结构">
    <div className="json-heading">
      <strong>结构树</strong>
      <button title="全部展开" aria-label="全部展开" onClick={unfold}><ChevronsUpDown size={16}/></button>
      <button title="全部折叠" aria-label="全部折叠" onClick={() => setExpanded(new Set())}><ChevronsDownUp size={16}/></button>
    </div>
    <div className="json-rows">
      {rows.map(({ node, level, parent }) => {
        const name = label(node, parent)
        const value = node.kind === 'array' ? '[' + node.children.length + ']'
          : node.kind === 'object' ? '{' + node.children.length + '}' : doc.source.slice(node.start, Math.min(node.end, node.start + 100))
        const open = expanded.has(node)
        return <div key={node.start} className="json-row" style={{ paddingLeft: Math.min(level, 8) * 12 }}>
          {node.children.length ? <button onClick={() => toggle(node)} aria-expanded={open}
            aria-label={(open ? '折叠 ' : '展开 ') + name}>
            {open ? <ChevronDown size={15}/> : <ChevronRight size={15}/>}
          </button> : <span/>}
          <button ref={node === selected ? active : null} className="json-node" aria-current={node === selected}
            title={name + '  ' + value} onClick={() => locate(node)}>
            <span>{name}</span><code className={'json-' + node.kind}>{value}</code>
          </button>
        </div>
      })}
      {pending.length > 0 && <button onClick={() => setLimit(limit + 500)}>显示更多</button>}
    </div>
  </section>
}
