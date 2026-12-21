import { parseNative, validation, type Row } from '../../table/src'
import { check, fields, id, parseSource, permitted, string, type Change, type Operation } from './common'
import { member, Structured } from './structured'

const identity = (s: string) => s.trim().normalize('NFC')
const display = (s: string) => s.replace(/\s+/g, ' ').slice(0, 100)

function heading(value: unknown) {
  const s = id(value)
  check(s === s.trim(), 'INVALID_OPERATION', '领域和名称不能含首尾空白。')
  return s
}

// The graph recognizes doc: and term: in every native cell, including text
// columns. A glossary addition must not introduce a relationship implicitly.
function plainText(value: string) {
  check(!/^\s*(?:doc|term):|(?:^|[^\w])(?:command|javascript|vbscript|shell|file):/i.test(value),
    'INVALID_OPERATION', '词条只能填写文本，不能包含文档引用或命令链接。')
}

export function applyTerms(text: string, ops: Operation[]): { text: string, changes: Change[] } {
  check(Array.isArray(ops) && ops.length > 0 && ops.length <= 200)
  const edits = new Structured(text)
  const rows = member(edits.root, 'rows')
  const table = parseSource(() => parseNative(text))
  const columns = new Map(table.columns.map(c => [c.id, c]))
  for (const field of ['domain', 'name', 'definition']) {
    const column = columns.get(field)
    check(column?.type === 'text', 'INVALID_OPERATION', '词典需保留领域、业务名和定义三个文本列。')
    permitted(!column.locked)
  }
  // Project anchors resolve the first matching ID, even in extension data.
  const ids = new Set<string>()
  const stack = [edits.root]
  while (stack.length) {
    const node = stack.pop()!
    if (node.kind === 'string' && node.name === 'id') ids.add(identity(JSON.parse(edits.raw(node))))
    for (const child of node.children) stack.push(child)
  }
  const meanings = new Map<string, Map<string, string>>()
  function remember(row: Row, proposed: boolean) {
    const key = identity(row.id)
    const name = identity(row.cells.name ?? '')
    const domain = identity(row.cells.domain ?? '')
    const domains = meanings.get(name) ?? new Map<string, string>()
    if (proposed) {
      check(!ids.has(key), 'AMBIGUOUS_TARGET', '词条 ID 已被占用，请选择新的 ID。')
      check(!domains.has(domain), 'AMBIGUOUS_TARGET', '同一领域已有同名词条，请核对已有定义。')
    }
    ids.add(key)
    domains.set(domain, row.cells.definition ?? '')
    meanings.set(name, domains)
  }
  for (const row of table.rows) remember(row, false)

  const added: Row[] = []
  for (const op of ops) {
    fields(op, 'group', 'op', 'target', 'args')
    check(op.op === 'term.propose' && /^[\p{L}\p{N}_.-]{1,80}$/u.test(id(op.group)))
    fields(op.target)
    fields(op.args, 'id', 'domain', 'name', 'definition')
    const key = id(op.args.id)
    check(/^[\p{L}\p{N}_.-]{1,100}$/u.test(key), 'INVALID_OPERATION', '词条 ID 不符合格式。')
    const cells: Record<string, string> = Object.create(null)
    cells.domain = heading(op.args.domain)
    cells.name = heading(op.args.name)
    cells.definition = string(op.args.definition)
    check(cells.definition.trim(), 'INVALID_OPERATION', '需要填写业务定义。')
    for (const c of table.columns) {
      const value = cells[c.id] ?? c.default
      check(!validation(c, value), 'INVALID_OPERATION', '新增词条不符合列约束。')
      if (value !== undefined) {
        plainText(string(value))
        check(c.type !== 'reference' || !value, 'INVALID_OPERATION', '请单独确认引用。')
        cells[c.id] = value
      }
    }
    const row = { id: key, cells }
    remember(row, true)
    added.push(row)
  }
  for (const row of added) {
    const { name, domain } = row.cells
    const alternatives = meanings.get(identity(name))!
    let label = '新增词条 · ' + domain + ' · ' + name
    if (alternatives.size > 1) {
      const choices = alternatives.entries()
      const first = choices.next().value!
      const other = first[0] === identity(domain) ? choices.next().value! : first
      label += ' · 跨域同名，请核对 ' + display(other[0] || '未填领域') + '（' + display(other[1] || '未填定义') + '）'
    }
    edits.add(rows, JSON.stringify(row), label, { rowId: row.id })
  }
  return edits.finish()
}
