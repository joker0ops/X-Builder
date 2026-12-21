import { locked, names, parseDiagram, ports, type End, type Page, type Port } from '../../diagram/src'
import { allocate, check, current, fields, id, permitted, string, type Anchor, type Operation } from './common'
import { document, member, Structured } from './structured'

function coordinate(value: unknown) {
  check(typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 1e7)
  return value
}
function endpoint(value: unknown, page: Page): End {
  fields(value, 'nodeId', 'port')
  const key = id(value.nodeId)
  const node = page.nodes.find(n => n.id === key)
  const port = string(value.port) as Port
  check(node && ports.includes(port), 'BROKEN_REFERENCE', '连线端点或端口无效。')
  permitted(!locked(page, node))
  return { node: key, port }
}

export function selectedNode(text: string, anchor: Anchor) {
  document(text)
  const page = parseDiagram(text).pages.find(p => p.id === anchor.pageId)
  const node = page?.nodes.find(n => n.id === anchor.nodeId)
  current(node)
  const { id, kind, x, y, w, h } = node
  // Linked resources, custom metadata and surrounding IDs are outside this grant.
  return { id, kind, text: node.text ?? '', x, y, w, h }
}

export function editDiagram(text: string, ops: Operation[], scope: Anchor) {
  const edits = new Structured(text)
  const { pages } = parseDiagram(text)
  const pageTokens = member(edits.root, 'pages')
  const generate = allocate(text)
  const deletedEdges = new Set<object>()
  const removedNodes = new Set(ops.filter(o => o.op === 'diagram.removeNode')
    .map(o => JSON.stringify([o.target.pageId, o.target.nodeId])))
  for (const op of ops) {
    const { target, args, expect } = op
    const add = op.op === 'diagram.addNode', connect = op.op === 'diagram.connect'
    const edge = op.op === 'diagram.setText' && Object.hasOwn(target, 'edgeId')
    const key = edge ? 'edgeId' : 'nodeId'
    fields(target, 'pageId', ...(add || connect ? [] : [key]))
    if (scope.nodeId !== undefined) permitted(target.pageId === scope.pageId && !edge && target.nodeId === scope.nodeId)
    const pageId = id(target.pageId)
    const i = pages.findIndex(p => p.id === pageId)
    current(i >= 0)
    const page = pages[i]
    const nodes = member(pageTokens.children[i], 'nodes')
    const edges = member(pageTokens.children[i], 'edges')
    const label = pageId + ' · ' + op.op + ' · '
    if (add || connect) {
      const key = generate(op)
      permitted(!locked(page, { id: key }))
      if (add) {
        fields(args, 'kind', 'text', 'x', 'y', 'w', 'h')
        const kind = id(args.kind)
        check(Object.hasOwn(names, kind) && !['image', 'subdiagram'].includes(kind))
        const n = { id: key, kind, text: string(args.text), x: coordinate(args.x), y: coordinate(args.y),
          w: coordinate(args.w), h: coordinate(args.h) }
        check(n.w > 0 && n.h > 0)
        edits.add(nodes, JSON.stringify(n), label + key, target)
      } else {
        fields(args, 'from', 'to', 'text')
        const from = endpoint(args.from, page), to = endpoint(args.to, page)
        check(from.node !== to.node, 'BROKEN_REFERENCE', '请在编辑器中明确选择回环。')
        check([from, to].every(end => !removedNodes.has(JSON.stringify([pageId, end.node]))),
          'BROKEN_REFERENCE', '不能连接本批删除的节点。')
        edits.add(edges, JSON.stringify({ id: key, from, to, text: string(args.text) }), label + key, target)
      }
      continue
    }
    const objectId = id(target[key])
    const index = (edge ? page.edges : page.nodes).findIndex(n => n.id === objectId)
    current(index >= 0)
    const item = edge ? page.edges[index] : page.nodes[index]
    const token = (edge ? edges : nodes).children[index]
    permitted(!locked(page, item))
    if (op.op === 'diagram.setText') {
      fields(expect, 'text')
      fields(args, 'text')
      current(string(expect.text) === (item.text ?? ''))
      const value = string(args.text)
      check(value !== expect.text)
      edits.set(token, 'text', value, label + objectId, target)
    } else if (op.op === 'diagram.moveNode') {
      fields(expect, 'x', 'y')
      fields(args, 'x', 'y')
      const node = page.nodes[index]
      current(coordinate(expect.x) === node.x && coordinate(expect.y) === node.y)
      check(!node.group && !page.nodes.some(n => n.lane === objectId), 'BROKEN_REFERENCE',
        '组合或包含成员的泳道需要在编辑器中一并移动。')
      check(coordinate(args.x) !== node.x || coordinate(args.y) !== node.y)
      for (const axis of ['x', 'y'] as const) {
        const value = coordinate(args[axis])
        if (value !== node[axis]) edits.set(token, axis, value, label + objectId + ' · ' + axis, target)
      }
    } else {
      fields(expect, 'text', 'edgeIds')
      fields(args)
      current(string(expect.text) === (item.text ?? ''))
      check(!page.nodes.some(n => n.lane === objectId), 'BROKEN_REFERENCE', '请先处理泳道中的成员。')
      check(Array.isArray(expect.edgeIds))
      const affected = new Set(expect.edgeIds.map(id))
      check(affected.size === expect.edgeIds.length)
      for (const [j, e] of page.edges.entries()) {
        if (e.from.node !== objectId && e.to.node !== objectId) continue
        current(affected.delete(e.id))
        permitted(!locked(page, e))
        if (!deletedEdges.has(e)) edits.remove(edges, edges.children[j], '一并删除连线 · ' + e.id, { pageId, edgeId: e.id })
        deletedEdges.add(e)
      }
      current(!affected.size)
      edits.remove(nodes, token, label + objectId, target)
    }
  }
  const result = edits.finish()
  parseDiagram(result.text)
  return result
}
