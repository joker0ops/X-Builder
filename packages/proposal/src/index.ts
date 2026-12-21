import { parseDiagram } from '../../diagram/src'
import { parse } from '../../markdown/src'
import { check, fields, id, parseSource, permitted, record, string, type Anchor, type Operation } from './common'
import { editDiagram, selectedNode } from './diagram'
import { editMarkdown, selectedBlock } from './markdown'
import { document, editJson, resolve } from './structured'
import { editTable, readTable, selectedRow } from './table'

export type { Anchor, Operation, Change } from './common'

const markdown = (kind: string) => ['md', 'markdown', 'mdown'].includes(kind)
const json = (kind: string) => kind === 'json' || kind === 'jsonc'
const table = (kind: string) => ['csv', 'tsv', 'xtable'].includes(kind)

export function operations(kind: string, anchor: Anchor = {}): string[] {
  record(anchor)
  const scoped = Object.keys(anchor).length > 0
  if (kind === 'xdiagram') {
    if (scoped) {
      fields(anchor, 'pageId', 'nodeId')
      id(anchor.pageId)
      id(anchor.nodeId)
      return ['diagram.setText', 'diagram.moveNode']
    }
    return ['diagram.addNode', 'diagram.setText', 'diagram.moveNode', 'diagram.connect', 'diagram.removeNode']
  }
  if (markdown(kind)) {
    if (scoped) {
      fields(anchor, 'start', 'end')
      check(typeof anchor.start === 'number' && Number.isSafeInteger(anchor.start) && anchor.start >= 0 &&
        typeof anchor.end === 'number' && Number.isSafeInteger(anchor.end) && anchor.end >= anchor.start)
    }
    return ['markdown.insertBlock', 'markdown.replaceBlock', 'markdown.linkDocument']
  }
  if (json(kind)) {
    if (scoped) {
      fields(anchor, 'pointer')
      check(string(anchor.pointer).startsWith('/') && !/~(?![01])/.test(anchor.pointer as string))
      return ['json.replace']
    }
    return ['json.add', 'json.replace', 'json.remove']
  }
  if (table(kind)) {
    if (scoped) {
      fields(anchor, 'rowId')
      id(anchor.rowId)
      return ['table.setCell', 'table.removeRow']
    }
    return ['table.addRow', 'table.setCell', 'table.removeRow']
  }
  permitted(!scoped)
  return []
}

// The chooser shows a bounded list. Explicit anchors are always resolved
// against the current source and never accepted on the strength of a label.
export function anchors(kind: string, text: string): Array<{ label: string, anchor: Anchor }> {
  const limit = 200
  try {
    if (kind === 'xdiagram') {
      document(text)
      const result = []
      for (const p of parseDiagram(text).pages) for (const n of p.nodes) {
        result.push({ label: p.name + ' · ' + (n.text || n.kind).slice(0, 60) + ' · ' + n.id,
          anchor: { pageId: p.id, nodeId: n.id } })
        if (result.length === limit) return result
      }
      return result
    }
    if (markdown(kind)) return parse(text).slice(0, limit).map(({ start, end }, i) => ({
      label: '块 ' + (i + 1) + ' · ' + text.slice(start, Math.min(end, start + 60)), anchor: { start, end }
    }))
    if (json(kind)) {
      const queue = [{ node: document(text, kind === 'jsonc').root, path: '' }]
      for (const { node, path } of queue) {
        for (const child of node.children) {
          if (queue.length > limit) break
          queue.push({ node: child, path: path + '/' + child.name.replaceAll('~', '~0').replaceAll('/', '~1') })
        }
      }
      return queue.slice(1).map(({ path }) => ({ label: path, anchor: { pointer: path } }))
    }
    if (table(kind)) return readTable(kind, text).table.rows.slice(0, limit).map(({ id }, i) => ({
      label: '行 ' + (i + 1) + ' · ' + id, anchor: { rowId: id }
    }))
  } catch { /* Invalid documents remain available as whole source for review. */ }
  return []
}

export function projectContent(kind: string, text: string, anchor: Anchor): unknown {
  operations(kind, anchor)
  if (!Object.keys(anchor).length) return text
  return parseSource(() => {
    if (kind === 'xdiagram') return selectedNode(text, anchor)
    if (markdown(kind)) return selectedBlock(text, anchor)
    if (json(kind)) {
      const node = resolve(document(text, kind === 'jsonc').root, string(anchor.pointer))
      return text.slice(node.start, node.end)
    }
    return selectedRow(kind, text, anchor)
  })
}

export function applyOperations(kind: string, text: string, ops: Operation[], anchor: Anchor) {
  const allowed = operations(kind, anchor)
  check(Array.isArray(ops) && ops.length)
  for (const op of ops) {
    record(op)
    const create = ['diagram.addNode', 'diagram.connect', 'table.addRow'].includes(op.op)
    fields(op, 'group', 'op', 'target', 'args', ...(create ? [] : ['expect']))
    check(/^[\p{L}\p{N}_.-]{1,80}$/u.test(id(op.group)))
    check(operations(kind).includes(op.op))
    permitted(allowed.includes(op.op))
    record(op.target)
    record(op.args)
  }
  return parseSource(() => {
    if (kind === 'xdiagram') return editDiagram(text, ops, anchor)
    if (markdown(kind)) return editMarkdown(text, ops, anchor)
    if (json(kind)) return editJson(text, kind === 'jsonc', ops, anchor.pointer as string | undefined)
    return editTable(kind, text, ops, anchor)
  })
}
