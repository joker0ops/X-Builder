import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { parseDiagram } from '../../packages/diagram/src'
import { parseNative, readDelimited } from '../../packages/table/src'
import { anchors, applyOperations, operations, projectContent, type Anchor, type Operation } from '../../packages/proposal/src'

const sha = (text: string) => createHash('sha256').update(text).digest('hex')
function operation(op: string, target: Anchor, args: Anchor, expect?: Anchor): Operation {
  return { group: 'edit', op, target, args, ...(expect ? { expect } : {}) }
}
function apply(kind: string, text: string, ops: Operation[], anchor: Anchor = {}) {
  const preview = applyOperations(kind, text, ops, anchor)
  assert.deepEqual(preview, applyOperations(kind, text, ops, anchor))
  let edited = text
  for (const c of preview.changes.slice().reverse()) {
    assert.equal(c.before, text.slice(c.start, c.end))
    edited = edited.slice(0, c.start) + c.after + edited.slice(c.end)
  }
  assert.equal(edited, preview.text)
  return preview.text
}
const diagram = JSON.stringify({
  format: 'x-builder.diagram', version: 1,
  pages: [{ id: 'page1', name: '流程',
    nodes: [
      { id: 'b', kind: 'decision', x: 0, y: 5, w: 90, h: 50, text: '库存充足？', style: { fill: '#008888' }, hiddenMeta: '隐私' },
      { id: 'c', kind: 'process', x: 150, y: 50, w: 70, h: 40, text: '其他' }
    ],
    edges: [{ id: 'e', from: { node: 'b', port: 'right' }, to: { node: 'c', port: 'left' }, text: '是' }]
  }]
}, null, 2)
const node = { pageId: 'page1', nodeId: 'b' }
const rename = operation('diagram.setText', node, { text: '可售库存 ≥ 购买数量？' }, { text: '库存充足？' })

test('TC-A09 a node export omits resources and neighbours and cannot widen its scope', () => {
  assert.deepEqual(anchors('xdiagram', diagram)[0].anchor, node)
  assert.deepEqual(operations('xdiagram', node), ['diagram.setText', 'diagram.moveNode'])
  assert.deepEqual(projectContent('xdiagram', diagram, node), {
    id: 'b', kind: 'decision', x: 0, y: 5, w: 90, h: 50, text: '库存充足？'
  })
  assert.equal(apply('xdiagram', diagram, [rename], node), diagram.replace('库存充足？', '可售库存 ≥ 购买数量？'))
  for (const target of [{ ...node, nodeId: 'c' }, { ...node, pageId: 'missing' }, { pageId: 'page1', edgeId: 'e' }]) {
    assert.throws(() => applyOperations('xdiagram', diagram, [{ ...rename, target }], node), { code: 'DENIED' })
  }
  assert.throws(() => projectContent('xdiagram', diagram, { ...node, extra: 0 }), { code: 'INVALID_OPERATION' })
  assert.throws(() => applyOperations('xdiagram', diagram.replace('库存充足？', '旧'), [rename], node), { code: 'BASE_CHANGED' })
  assert.throws(() => applyOperations('xdiagram', diagram.replace('"x": 0', '"locked": true, "x": 0'), [rename], node), { code: 'DENIED' })
})

test('TC-A07 stable generated IDs, port checks, complete removal impact and atomic failure', () => {
  const target = { pageId: 'page1' }
  const add = operation('diagram.addNode', target, { kind: 'process', x: 1, y: 2, w: 100, h: 36, text: '新建' })
  const move = operation('diagram.moveNode', node, { x: 5, y: 8 }, { x: 0, y: 5 })
  const from = { nodeId: 'b', port: 'bottom' }, to = { nodeId: 'c', port: 'top' }
  const connect = operation('diagram.connect', target, { from, to, text: '否' })
  const page = parseDiagram(apply('xdiagram', diagram, [move, add, connect, rename])).pages[0]
  assert.equal(page.nodes[0].x, 5)
  assert.equal(page.nodes[2].text, '新建')
  assert.equal(page.edges[1].to.port, 'top')
  assert.notEqual(page.edges[1].id, page.nodes[2].id)
  const remove = operation('diagram.removeNode', node, {}, { text: '库存充足？', edgeIds: ['e'] })
  const deleted = parseDiagram(apply('xdiagram', diagram, [remove])).pages[0]
  assert.equal(deleted.edges.length, 0)
  assert.equal(deleted.nodes.length, 1)
  const diffs = applyOperations('xdiagram', diagram, [{ ...remove, group: '下架' }], {}).changes
  assert.deepEqual(diffs.map(d => d.anchor), [node, { pageId: 'page1', edgeId: 'e' }])
  assert.throws(() => applyOperations('xdiagram', diagram, [remove], node), { code: 'DENIED' })
  assert.throws(() => applyOperations('xdiagram', diagram, [{ ...remove, expect: { ...remove.expect, edgeIds: [] } }], {}),
    { code: 'BASE_CHANGED' })
  for (const bad of [{ ...to, nodeId: 'other' }, { ...to, port: 'nonsense' }]) {
    const invalid = { ...connect, args: { ...connect.args, to: bad } }
    assert.throws(() => applyOperations('xdiagram', diagram, [rename, invalid], {}), { code: 'BROKEN_REFERENCE' })
  }
  assert.throws(() => applyOperations('xdiagram', diagram, [rename, remove], {}), { code: 'AMBIGUOUS_TARGET' })
})

test('TC-A03 Markdown block positions disambiguate repeated headers and verify both sides', () => {
  const source = '# 商品\r\n🐈\r\n# 商品\r\n尾部'
  const anchor = anchors('md', source)[2].anchor
  const expect = { hash: sha('# 商品'), before: '# 商品\r\n🐈\r\n', after: '\r\n尾部' }
  const replace = operation('markdown.replaceBlock', anchor, { text: '# 数量' }, expect)
  assert.equal(apply('md', source, [replace]), '# 商品\r\n🐈\r\n# 数量\r\n尾部')
  assert.equal(projectContent('markdown', source, anchor), '# 商品')
  const scoped = { ...expect, before: '', after: '' }
  const insert = operation('markdown.insertBlock', anchor, { text: '正文' }, scoped)
  assert.equal(apply('md', source, [insert], anchor), source.replace('尾部', '正文\r\n尾部'))
  const link = operation('markdown.linkDocument', anchor, { label: '订单', path: './订单 1.md' }, scoped)
  assert.equal(apply('md', source, [link], anchor), source.replace('尾部', '[订单](./订单%201.md)\r\n尾部'))
  assert.throws(() => applyOperations('md', source.replace('尾部', '变化'), [replace], {}), { code: 'BASE_CHANGED' })
  assert.throws(() => applyOperations('md', source, [{ ...insert, args: { text: '~~~' } }], anchor), { code: 'AMBIGUOUS_TARGET' })
  for (const path of ['../私密.md', '/根.md', 'https://example.org/x.md', 'C:/x.md', '%2e%2e/x.md']) {
    assert.throws(() => applyOperations('md', source, [{ ...link, args: { label: 'x', path } }], anchor), { code: 'BROKEN_REFERENCE' })
  }
})

test('TC-A07 JSONC edits keep exact numeric tokens, escaped paths and detached comments', () => {
  const array = '[900719925474099314,/* keep */2,3.100E-2]'
  const source = ' // hi\r\n{"a/b~":' + array + ',"x":-0}'
  const pointer = '/a~1b~0/1'
  const parentHash = sha(array)
  const raw = '108797202146200000000000.000'
  const replace = operation('json.replace', { pointer }, { raw }, { raw: '2', parentHash })
  const add = operation('json.add', { pointer: '/a~1b~0/-' }, { raw: 'true' }, { parentHash })
  const remove = operation('json.remove', { pointer: '/a~1b~0/0' }, {}, { raw: '900719925474099314', parentHash })
  assert.equal(apply('jsonc', source, [replace, remove, add]), source.replace(array, '[/* keep */' + raw + ',3.100E-2,true]'))
  assert.equal(projectContent('jsonc', source, { pointer }), '2')
  const local = { ...replace, expect: { raw: '2', parentHash: sha('2') } }
  assert.equal(apply('jsonc', source, [local], { pointer }), source.replace('*/2', '*/' + raw))
  assert.throws(() => applyOperations('jsonc', source, [remove], { pointer }), { code: 'DENIED' })
  assert.throws(() => applyOperations('jsonc', source.replace('3.100', '3.1'), [replace], {}), { code: 'BASE_CHANGED' })
  assert.throws(() => applyOperations('json', '{"b":1,"b":2}', [replace], {}), { code: 'AMBIGUOUS_TARGET' })
  assert.throws(() => applyOperations('jsonc', source, [{ ...replace, args: { raw: 123 } }], {}), { code: 'INVALID_OPERATION' })
  assert.throws(() => applyOperations('jsonc', source, [{ ...replace, args: { raw: '1,2' } }], {}), { code: 'INVALID_OPERATION' })
})

test('TC-A07 adjacent removals retain valid separator tokens in every position', () => {
  const source = '[0, 1, 2, 3]'
  for (let mask = 1; mask <= 15; mask++) {
    const ops = [], kept = []
    for (let i = 0; i < 4; i++) {
      if (mask & (1 << i)) ops.push(operation('json.remove', { pointer: '/' + i }, {}, { raw: String(i), parentHash: sha(source) }))
      else kept.push(i)
    }
    assert.deepEqual(JSON.parse(apply('json', source, ops)), kept)
  }
})

test('TC-A07 native table checks types, locks, missing versus empty, and row identity', () => {
  const source = JSON.stringify({ format: 'x-builder.table', version: 1, columns: [
    { id: 'sku', name: '货号', type: 'text', locked: true },
    { id: 'qty', name: '数量', type: 'integer', required: true }
  ], rows: [{ id: 'r1', cells: { qty: '0' } }, { id: 'r2', cells: { sku: '0001' } }] })
  const row = { rowId: 'r2' }
  const set = operation('table.setCell', { ...row, columnId: 'qty' }, { value: '900719925474099317' }, { value: null, type: 'integer' })
  const remove = operation('table.removeRow', { rowId: 'r1' }, {}, { cells: { qty: '0' } })
  const add = operation('table.addRow', {}, { cells: { qty: '5' } })
  const changed = parseNative(apply('xtable', source, [set, add, remove]))
  assert.equal(changed.rows[0].cells.qty, set.args.value)
  assert.equal(changed.rows[1].cells.qty, '5')
  assert.throws(() => applyOperations('xtable', source, [remove], row), { code: 'DENIED' })
  assert.throws(() => applyOperations('xtable', source, [{ ...set, args: { value: '1.2' } }], row), { code: 'INVALID_OPERATION' })
  assert.throws(() => applyOperations('xtable', source, [{ ...set, expect: { type: 'integer', value: '' } }], row),
    { code: 'BASE_CHANGED' })
  const locked = operation('table.setCell', { ...row, columnId: 'sku' }, { value: '2' }, { value: '0001', type: 'text' })
  assert.throws(() => applyOperations('xtable', source, [locked], row), { code: 'DENIED' })
})

test('TC-A07 CSV uses baseline record IDs and preserves BOM, quoting, multi-line and final newline', () => {
  const source = '\ufeffA,B\r\n"001","x\r\ny"\r\n002,z'
  const set = operation('table.setCell', { rowId: 'r1', columnId: 'c2' }, { value: 'a,"b' }, { value: 'x\r\ny', type: 'text' })
  const remove = operation('table.removeRow', { rowId: 'r2' }, {}, { cells: { c1: '002', c2: 'z' } })
  const add = operation('table.addRow', {}, { cells: { c1: '003', c2: '0' } })
  assert.equal(apply('csv', source, [set, remove, add]), '\ufeffA,B\r\n"001","a,""b"\r\n003,0')
  assert.equal(apply('csv', source + '\n', [remove]), '\ufeffA,B\r\n"001","x\r\ny"\r\n')
  const tsv = apply('tsv', source.replaceAll(',', '\t'), [set])
  assert.equal(readDelimited(tsv, '\t').table.rows[0].cells.c2, set.args.value)
})

test('TC-A09 reject unknown fields, script actions, wrong document types and malformed inputs', () => {
  for (const op of [null, {}, { ...rename, user: 'me' }, { ...rename, op: 'shell' }, { ...rename, expect: undefined },
    { ...rename, target: { ...node, extra: 'x' } }, { ...rename, args: { ...rename.args, script: 'no' } }]) {
    assert.throws(() => applyOperations('xdiagram', diagram, [op as Operation], {}), { code: 'INVALID_OPERATION' })
  }
  assert.throws(() => applyOperations('md', 'x', [rename], {}), { code: 'INVALID_OPERATION' })
  assert.deepEqual(operations('txt'), [])
  assert.throws(() => projectContent('txt', 'x', { start: 0, end: 1 }), { code: 'DENIED' })
})
