import test from 'node:test'
import assert from 'node:assert/strict'
import {
  formatJson, parseJson, pathAt, pointer, revalidatePath,
} from '../../packages/json/src/index'
import { editLines, keyEdit } from '../../packages/json/src/edit'
import { updateJson } from '../../packages/json/src/incremental'

test('TC-J01 strict scanner distinguishes JSONC from strings and rejects trailing commas', () => {
  const source = '{"s":"https://host//x/*a*/\\"","path":"C:\\\\","😀":true}'
  assert.ok(parseJson(source).root)
  const annotated = '/* header */\n' + source + ' // ok'
  assert.equal(parseJson(annotated).diagnostics.length, 2)
  assert.ok(parseJson(annotated, true).root)
  for (const text of ['[1,]', '{"x":1,}', '[{},/*next*/]']) {
    for (const jsonc of [true, false]) {
      const doc = parseJson(text, jsonc)
      assert.equal(doc.root, undefined)
      assert.equal(doc.diagnostics[0].start, text.indexOf(','))
      assert.match(doc.diagnostics[0].message, /逗号/)
    }
  }
  for (const text of ['/*/', '1/*', '[1,,2]', '1 2', '{}null', '{a:1}', '01', '0.', '1e+', '+1', '1\u00a0', '"a\tb"', '"\\u012"', '"\\q"', '"x\\"', '"', '']) {
    assert.ok(parseJson(text, true).diagnostics.length, text)
  }
})

test('TC-J01 mixed comments preserve blanks, indentation and the outermost prefix', () => {
  const original = '{\n  // field\n  "url": "https://a",\n\n\t///text\n  "b": 1\n}'
  const one = editLines(original, 2, original.indexOf('  "b"'), 'comment')
  assert.equal(one.text, original.replace('  "url"', '  // "url"'))
  const two = editLines(one.text, one.start, one.end, 'comment')
  assert.equal(two.text, original.replace('// field', 'field').replace('///text', '/text'))
  assert.deepEqual(editLines('  abc', 3, 3, 'comment'), { text: '  // abc', start: 6, end: 6 })
  assert.equal(editLines('a\r\n\t//  b', 0, 9, 'comment').text, '// a\r\n\t//  b')
  assert.equal(editLines('//  a\n//\tb', 0, 10, 'comment').text, ' a\n\tb')
})

test('TC-J02 pair completion, tab, indentation, selection and ordinary text', () => {
  let text = '', position = 0
  for (const key of '{"a":["{}"]}') {
    const edit = keyEdit(parseJson(text), position, position, key)
    if (edit) { text = edit.text; position = edit.start }
    else { text = text.slice(0, position) + key + text.slice(position); position++ }
  }
  assert.equal(text, '{"a":["{}"]}')
  assert.equal(position, text.length)
  assert.deepEqual(keyEdit(parseJson('[]'), 1, 1, 'Tab'), { text: '[]', start: 2, end: 2 })
  assert.deepEqual(keyEdit(parseJson('{}'), 1, 1, 'Enter'), { text: '{\n  \n}', start: 4, end: 4 })
  assert.deepEqual(keyEdit(parseJson('""'), 1, 1, 'Backspace'), { text: '', start: 0, end: 0 })
  assert.equal(keyEdit(parseJson('// note', true), 7, 7, '{'), undefined)
  assert.equal(keyEdit(parseJson('"x\\"'), 3, 3, '"'), undefined)
  const indent = keyEdit(parseJson('a\nb'), 0, 3, 'Tab')!
  assert.equal(indent.text, '  a\n  b')
  assert.equal(keyEdit(parseJson(indent.text), indent.start, indent.end, 'Tab', true)?.text, 'a\nb')
})

test('TC-J02 diagnostics use textarea UTF-16 columns even after non-ASCII keys', () => {
  const bad = '{\r\n  "名称🐈" 1}'
  const doc = parseJson(bad)
  assert.equal(doc.root, undefined)
  const issue = doc.diagnostics[0]
  assert.deepEqual([issue.line, issue.column, issue.start], [2, 10, bad.indexOf('1')])
  assert.match(issue.message, /冒号/)
  assert.equal(doc.tokens[0].match, bad.length - 1)
  assert.match(parseJson('{"值":"名字').diagnostics[0].message, /双引号/)
  assert.match(parseJson('[1').diagnostics[0].message, /括号/)
  assert.ok(parseJson('['.repeat(12000) + ']'.repeat(12000)).root)
})

test('TC-J03 whitespace-only formatting round trips exact numeric and comment tokens', () => {
  const input = '/* header */ { "9":9007199254740993, // 行\r\n "0":1.2300,"\\u0078": [1e-8, -0, 1E+308 /* exact */], "s":" / * " }'
  const tokens = (s: string) => parseJson(s, true).tokens.map(t => s.slice(t.start, t.end))
  for (const compact of [true, false]) {
    const output = formatJson(parseJson(input, true), compact)!
    const parsed = parseJson(output, true)
    assert.ok(parsed.root)
    assert.deepEqual(tokens(output), tokens(input))
    assert.equal(output, formatJson(parsed, compact))
    assert.equal(output.includes('\r\n'), true)
  }
  assert.equal(formatJson(parseJson('{"b":1,"a":[2]}'), false), '{\n  "b": 1,\n  "a": [\n    2\n  ]\n}')
  assert.equal(formatJson(parseJson('{ "b" : 1, "a" : [ 2 ] }'), true), '{"b":1,"a":[2]}')
})

test('TC-J03 report all duplicate key occurrences before exposing structure', () => {
  const input = '{"k":1,"\\u006b":2,"k":3,"other":{"k":4}}'
  const doc = parseJson(input)
  assert.deepEqual(doc.diagnostics.map(d => d.start), [1, 7, 18])
  assert.ok(doc.diagnostics.every(d => d.message.includes('重复键')))
  assert.equal(doc.root, undefined)
  assert.equal(formatJson(doc, true), undefined)
  assert.equal(formatJson(doc, false), undefined)
  assert.ok(parseJson('{"__proto__":1,"constructor":2,"nested":{"__proto__":3}}').root)
})

test('TC-J04 RFC 6901, source ranges, array reorder and ambiguous paths', () => {
  const source = '{"a/b~c":[1,2],"":2}'
  const doc = parseJson(source)
  const at = source.indexOf('1')
  const path = pathAt(doc.root, at)
  assert.equal(pointer(path), '/a~1b~0c/0')
  assert.equal(pointer(pathAt(doc.root, source.indexOf('""'))), '/')
  assert.equal(pointer(pathAt(doc.root, 0)), '')
  assert.equal(pointer(pathAt(doc.root, 4)), '/a~1b~0c')
  assert.equal(source.slice(path[1].start, path[1].end), '[1,2]')
  const after = parseJson('{"a/b~c":[2, 1]}')
  assert.equal(revalidatePath(doc, at, after)?.name, '1')
  assert.equal(revalidatePath(doc, at, parseJson('{"a/b~c":[1,1]}')), undefined)
  assert.equal(revalidatePath(doc, at, parseJson('{"a/b~c":[2]}')), undefined)
  assert.equal(revalidatePath(parseJson('[1,1]'), 1, parseJson('[1]')), undefined)
})

test('incremental value edits preserve brackets, paths, UTF-16 positions and pinned snapshots', () => {
  const original = '/* pre */ {\r\n"rows":[{"id":1,"s":"a"},{"id":2,"s":"b"}],\r\n"n":1.2300e-4}'
  const pinned = parseJson(original, true)
  let doc = pinned
  for (const [before, after] of [['a', '名称🐈'], ['名称🐈', '\\u002F'], ['\\u002F', 'x'],
    ['1.2300e-4', '-9007199254740993'], ['"b"', '"c"'], ['"c"', '""']]) {
    const start = doc.source.indexOf(before)
    const source = doc.source.replace(before, after)
    const previous = doc
    doc = updateJson(previous, source, start + after.length, true)
    assert.deepEqual(doc, parseJson(source, true))
    assert.ok(doc.root)
    assert.equal(doc.tokens[0], previous.tokens[0], 'untouched comment is shared')
    assert.deepEqual(pinned, parseJson(original, true))
    const value = doc.source.indexOf('"n"')
    assert.equal(pointer(pathAt(doc.root, value)), '/n')
  }
  assert.equal(revalidatePath(pinned, original.indexOf('1.2300'), doc)?.name, 'n')
})

test('JSON incremental editing falls back for changed keys, invalid tokens and unrelated edits', () => {
  const original = '{"k":"text","n":42}'
  const before = parseJson(original)
  for (const [source, caret] of [
    ['{"n":"text","n":42}', 3], ['{"k":"\\qtext","n":42}', 8],
    ['{"k":"text","n":01}', 18], ['{"k":"text","n":4e}', 18],
    ['{"k":"new","n":43}', 9], ['{"k":"x","y":"z","n":42}', 15],
    ['{"k":"a\nb","n":42}', 7], ['{"k":"x","n":42}', 0],
    ['{"k":"x","n":42,}', 7], ['{"k":"text","n":4 }', 17],
    ['{"k":"text","n":[4,2]}', 21], ['{"k":"text","n":null}', 20],
  ] as const) {
    assert.deepEqual(updateJson(before, source, caret), parseJson(source))
  }
  assert.deepEqual(updateJson(parseJson('{"k":"te'), original, 8), before)
  const deep = '['.repeat(12000) + '"s"' + ']'.repeat(12000)
  const updated = updateJson(parseJson(deep), deep.replace('s', 'edited'), 12007)
  assert.equal(updated.root?.end, deep.length + 5)
  assert.equal(updated.tokens[0].match, deep.length + 4)
})
