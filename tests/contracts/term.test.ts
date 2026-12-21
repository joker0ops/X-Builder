import assert from 'node:assert/strict'
import test from 'node:test'
import { locate, terms } from '../../packages/project/src/graph'
import { dictionaryTable, encodeNative, parseNative } from '../../packages/table/src'
import { applyTerms } from '../../packages/proposal/src/term'
import type { Operation } from '../../packages/proposal/src/common'

const source = encodeNative(dictionaryTable())
const add = (args: Record<string, unknown> = {}): Operation => ({
  op: 'term.propose', group: '业务词典', target: {},
  args: { id: 'sales.order', domain: '销售', name: '订单', definition: '买方提交的购买请求', ...args },
})

test('TC-S01/A07 glossary appends preserve prior data, show homonyms by domain and yield stable anchors', () => {
  const initial = applyTerms(source, [add()]).text
    .replace('"version": 1', '"version": 1, "metadata": 900719925474099312')
  const ops = [add({ id: '仓储-1', domain: '仓储', definition: '已确认的出库请求' }),
    add({ id: 'sales.count', name: '份数', definition: '自然数\n最小为 1' })]
  const result = applyTerms(initial, ops)
  assert.deepEqual(result, applyTerms(initial, ops))
  assert.match(result.changes[0].label, /跨域同名.*销售.*买方提交/)
  assert.doesNotMatch(result.changes[1].label, /同名/)
  assert(result.text.includes('"metadata": 900719925474099312'))
  assert.deepEqual(terms(result.text), [add().args, ...ops.map(o => o.args)])
  let replay = initial
  for (const c of result.changes.toReversed()) {
    assert.equal(c.start, c.end)
    assert.equal(c.before, '')
    replay = replay.slice(0, c.start) + c.after + replay.slice(c.end)
    const at = locate('.xbuilder/glossary.xtable', result.text, String(c.anchor.rowId))
    assert(at && result.text.slice(at.start, at.end) === JSON.stringify(c.anchor.rowId))
  }
  assert.equal(replay, result.text)
  assert.deepEqual(parseNative(result.text).rows[0], parseNative(initial).rows[0])
})

test('TC-S01/A07 ID and same-domain name collisions abort the entire proposal, including within a batch', () => {
  const initial = applyTerms(source, [add()]).text
  for (const op of [add({ id: 'unique' }), add({ domain: '仓储' }), add({ id: 'domain', name: '下单' })]) {
    assert.throws(() => applyTerms(initial, [op]), { code: 'AMBIGUOUS_TARGET' })
    assert.throws(() => applyTerms(source, [add(), op]), { code: 'AMBIGUOUS_TARGET' })
  }
  assert.throws(() => applyTerms(source, [add({ name: 'café' }), add({ id: 'other', name: 'cafe\u0301' })]),
    { code: 'AMBIGUOUS_TARGET' })
  const extra = source.replace('"rows"', '"extension": {"id":"sales.order"}, "rows"')
  assert.throws(() => applyTerms(extra, [add()]), { code: 'AMBIGUOUS_TARGET' })
  const changes = applyTerms(source, [add(), add({ domain: '仓储', id: 'warehouse' })]).changes
  assert(changes.every(c => c.label.includes('跨域同名')))
})

test('TC-A07 reject stray fields, unsafe anchors, empty definitions, implicit references and command links', () => {
  for (const op of [
    { ...add(), expect: {} }, { ...add(), target: { rowId: 'sales' } }, { ...add(), op: 'table.addRow' },
    { ...add(), command: 'test' }, add({ script: 'test' }), add({ id: '' }), add({ id: 'row::column' }),
    add({ id: '@5' }), add({ domain: '  ' }), add({ domain: '销售\n仓储' }), add({ name: null }),
    add({ definition: '\t ' }), add({ definition: 'doc:hidden' }), add({ domain: 'term:abc' }),
    add({ definition: '[执行](command:example)' }), add({ name: 'javascript:hello' }),
  ]) assert.throws(() => applyTerms(source, [op]), { code: 'INVALID_OPERATION' })
  assert.throws(() => applyTerms(source.replace('"rows"', '"rows": [], "rows"'), [add()]), { code: 'AMBIGUOUS_TARGET' })
})

test('TC-S01/A07 glossary proposals respect text column identities, locks, validation and defaults', () => {
  const table = dictionaryTable()
  const apply = () => applyTerms(encodeNative(table), [add()])
  const domain = table.columns[0], alias = table.columns[2]
  alias.required = true
  assert.throws(apply, { code: 'INVALID_OPERATION' })
  alias.default = '单据'
  assert.equal(parseNative(apply().text).rows[0].cells.aliases, '单据')
  alias.default = 'term:hidden'
  assert.throws(apply, { code: 'INVALID_OPERATION' })
  alias.default = '单据'
  domain.locked = true
  assert.throws(apply, { code: 'DENIED' })
  domain.locked = false
  domain.length = 1
  assert.throws(apply, { code: 'INVALID_OPERATION' })
  table.columns.shift()
  assert.throws(apply, { code: 'INVALID_OPERATION' })
})
