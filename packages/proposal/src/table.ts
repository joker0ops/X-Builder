import { escapeField, parseNative, readDelimited, validation, type Column, type Delimited, type Row } from '../../table/src'
import { allocate, check, current, documentPath, Edits, fields, id, permitted, record, string,
  type Anchor, type Operation } from './common'
import { document, member, Structured } from './structured'

export function readTable(kind: string, text: string) {
  if (kind !== 'xtable') return readDelimited(text, kind === 'csv' ? ',' : '\t')
  document(text)
  return { table: parseNative(text) }
}
export function selectedRow(kind: string, text: string, scope: Anchor) {
  const { table } = readTable(kind, text)
  const row = table.rows.find(r => r.id === scope.rowId)
  current(row)
  return { id: row.id, cells: row.cells, types: Object.fromEntries(table.columns.map(c => [c.id, c.type])) }
}

function validate(column: Column, value?: string) {
  check(!validation(column, value), 'INVALID_OPERATION', '单元格不符合列类型、必填、长度或枚举约束。')
  if (column.type === 'reference' && value && !/^doc:[\w.-]+(?:#[\w.-]+)?$/.test(value)) documentPath(value)
}
function csvEdits(text: string, src: Delimited, updates: Map<string, Row | null>, added: Row[]) {
  const edits = new Edits(text)
  const { columns, rows } = src.table
  const { separator, heading, original, eol, trailing } = src
  check(heading && columns.length, 'AMBIGUOUS_TARGET', '请先确认首行列名。')
  function encoded(line: typeof heading) {
    return line!.values.map((v, i) => line!.quoted.has(i) ? escapeField(v, separator, true) : v)
  }
  function body(row: Row, old: string[]) {
    const values = old.slice()
    for (const [i, c] of columns.entries()) {
      const value = row.cells[c.id]
      if (value === undefined) continue
      const prior = original.get(row.id)
      if (value !== prior?.values[i]) values[i] = escapeField(value, separator, prior?.quoted.has(i))
    }
    return values.join(separator) || '""'
  }
  // Count physical characters from decoded records, including multiline
  // fields and escaped quotes. Never derive an offset from the line number.
  let start = Number(src.bom) + encoded(heading).join(separator).length + heading.ending.length
  let lastEnding = heading.ending
  const last = rows.findLastIndex(r => updates.get(r.id) !== null)
  for (const [i, row] of rows.entries()) {
    const line = original.get(row.id)!
    const raw = encoded(line)
    const end = start + raw.join(separator).length
    const next = updates.get(row.id)
    if (next === null) {
      const trim = !trailing && i === last + 1 ? lastEnding.length : 0
      edits.edit('table.removeRow · ' + row.id, start - trim, end + line.ending.length, '', { rowId: row.id })
    } else {
      if (next) {
        const cols = columns.filter(c => next.cells[c.id] !== row.cells[c.id])
        const anchor = cols.length === 1 ? { rowId: row.id, columnId: cols[0].id } : { rowId: row.id }
        edits.edit('table.setCell · ' + row.id, start, end, body(next, raw), anchor)
      }
      lastEnding = line.ending
    }
    start = end + line.ending.length
  }
  for (const row of added) {
    const values = columns.map(() => '')
    const insert = (trailing ? '' : eol) + body(row, values) + trailing
    edits.edit('table.addRow', text.length, text.length, insert, {})
  }
  const result = edits.finish()
  const saved = readDelimited(result.text, separator)
  const expected = rows.flatMap(r => updates.has(r.id) ? updates.get(r.id) ?? [] : r).concat(added)
  check(saved.table.rows.length === expected.length && saved.table.columns.length === columns.length &&
    expected.every((row, i) => columns.every(c =>
      (row.cells[c.id] ?? '') === (saved.table.rows[i].cells[c.id] ?? ''))),
    'AMBIGUOUS_TARGET', '无法无损保留当前分隔符、列数或行边界。')
  return result
}

export function editTable(kind: string, text: string, ops: Operation[], scope: Anchor) {
  const native = kind === 'xtable' ? new Structured(text) : undefined
  const csv = native ? undefined : readDelimited(text, kind === 'csv' ? ',' : '\t')
  const table = csv?.table ?? parseNative(text)
  const columns = new Map(table.columns.map(c => [c.id, c]))
  const rows = new Map(table.rows.map((row, i) => [row.id, i]))
  const array = native && member(native.root, 'rows')
  const allocateId = allocate(text)
  const updates = new Map<string, Row | null>(), added: Row[] = []
  const targets = new Set<string>()
  for (const operation of ops) {
    const { op, target, args, expect } = operation
    if (op === 'table.addRow') {
      fields(target)
      fields(args, 'cells')
      record(args.cells)
      const cells: Record<string, string> = Object.create(null)
      for (const key of Object.keys(args.cells)) check(columns.has(key))
      for (const c of table.columns) {
        const supplied = Object.hasOwn(args.cells, c.id)
        if (supplied) permitted(!c.locked)
        const value = supplied ? string(args.cells[c.id]) : c.default
        validate(c, value)
        if (value !== undefined) cells[c.id] = value
      }
      const row = { id: allocateId(operation), cells }
      added.push(row)
      native?.add(array!, JSON.stringify(row), op + ' · ' + row.id, target)
      continue
    }
    const remove = op === 'table.removeRow'
    fields(target, 'rowId', ...(remove ? [] : ['columnId']))
    const key = id(target.rowId)
    if (scope.rowId !== undefined) permitted(key === scope.rowId)
    const i = rows.get(key)
    current(i !== undefined)
    const row = table.rows[i], token = array?.children[i]
    const label = op + ' · ' + key
    if (remove) {
      fields(args)
      fields(expect, 'cells')
      record(expect.cells)
      const cells = expect.cells
      current(Object.keys(row.cells).length === Object.keys(cells).length &&
        Object.entries(cells).every(([k, v]) => string(v) === row.cells[k]))
      permitted(!table.columns.some(c => c.locked && Object.hasOwn(row.cells, c.id)))
      check(!updates.has(key), 'AMBIGUOUS_TARGET', '不能同时编辑和删除同一行。')
      updates.set(key, null)
      native?.remove(array!, token!, label, target)
      continue
    }
    fields(expect, 'type', 'value')
    fields(args, 'value')
    const col = columns.get(id(target.columnId))
    current(col)
    permitted(!col.locked)
    const cell = JSON.stringify([key, col.id])
    check(!targets.has(cell) && updates.get(key) !== null, 'AMBIGUOUS_TARGET', '同一单元格被多次编辑。')
    targets.add(cell)
    current(col.type === string(expect.type) && (row.cells[col.id] ?? null) === expect.value)
    const value = args.value === null && native ? null : string(args.value)
    check(value !== expect.value)
    validate(col, value ?? undefined)
    const next = updates.get(key) ?? { id: key, cells: Object.assign(Object.create(null), row.cells) }
    if (value === null) delete next.cells[col.id]
    else next.cells[col.id] = value
    updates.set(key, next)
    native?.set(member(token!, 'cells'), col.id, value, label + ' · ' + col.id, target)
  }
  if (!native) return csvEdits(text, csv!, updates, added)
  const result = native.finish()
  parseNative(result.text)
  return result
}
