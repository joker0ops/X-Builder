import assert from 'node:assert/strict'
import { test } from 'node:test'
import { findInDocuments } from '../../packages/documents/src/find.ts'

test('TC-U03 / literal search preserves original UTF-16 selections across open buffers', () => {
  const documents = [
    Object.freeze({ id: 'first', text: 'İ📄中AbC\n\nABC abc' }),
    Object.freeze({ id: 'second', text: 'aBc' }),
  ]
  Object.freeze(documents)
  assert.deepEqual(findInDocuments(documents, 'abc'), [
    { id: 'first', start: 4, end: 7, line: 1, preview: 'İ📄中AbC' },
    { id: 'first', start: 9, end: 12, line: 3, preview: 'ABC abc' },
    { id: 'first', start: 13, end: 16, line: 3, preview: 'ABC abc' },
    { id: 'second', start: 0, end: 3, line: 1, preview: 'aBc' },
  ])
  const [hit] = findInDocuments(documents, '📄中')
  assert.equal(documents[0].text.slice(hit.start, hit.end), '📄中')
})

test('TC-U03 / empty input, spaces and regular expression syntax are literal', () => {
  const query = '.*+?^$(){}|[]\\'
  const documents = [{ id: 'doc', text: 'aaa  ' + query }]
  assert.deepEqual(findInDocuments([], query), [])
  assert.deepEqual(findInDocuments(documents, ''), [])
  assert.deepEqual(findInDocuments(documents, '(a+)+$'), [])
  assert.equal(findInDocuments(documents, '  ')[0].start, 3)
  assert.equal(findInDocuments(documents, query)[0].start, 5)
  assert.equal(findInDocuments(documents, 'aa').length, 1)
})

test('TC-U03 / mixed line endings count once and multiline matches use their first line', () => {
  const text = '甲\r\n乙\r甲\n乙\n甲\n乙'
  const documents = [{ id: 'doc', text }]
  assert.deepEqual(findInDocuments(documents, '乙').map(hit => hit.line), [2, 4, 6])
  assert.deepEqual(findInDocuments(documents, '甲\n乙').map(hit => hit.line), [3, 5])
  for (const hit of findInDocuments(documents, '乙')) {
    assert.equal(text.slice(hit.start, hit.end), '乙')
    assert.equal(hit.preview, '乙')
  }
})

test('TC-U03 / bound previews to one line without splitting emoji or returning long matches in full', () => {
  const text = '上一行\n私密' + '📄'.repeat(16) + 'a目标b' + '📄'.repeat(16) + '私密\n下一行'
  const [hit] = findInDocuments([{ id: 'doc', text }], '目标')
  assert.match(hit.preview, /目标/)
  assert.doesNotMatch(hit.preview, /私密|一行|[\uD800-\uDFFF]/u)
  const long = '测'.repeat(1024)
  const [large] = findInDocuments([{ id: 'doc', text: long }], long)
  assert.ok(large.preview.length <= 90)
  assert.equal(large.end, long.length)
  assert.deepEqual(findInDocuments([{ id: 'doc', text: long + 'a' }], long + 'a'), [])
})

test('TC-U03 / stop at 200 hits in tab and text order across all documents', () => {
  const hits = findInDocuments([
    { id: 'a', text: '文'.repeat(199) },
    { id: 'b', text: '文'.repeat(500) },
    { id: 'c', get text(): string { throw Error('scanned past the result limit') } },
  ], '文')
  assert.equal(hits.length, 200)
  assert.equal(hits[198].id, 'a')
  assert.equal(hits[198].start, 198)
  assert.equal(hits[199].id, 'b')
  assert.equal(hits[199].start, 0)
})
