export const types = {
  text: '文本', integer: '整数', decimal: '小数', boolean: '布尔',
  date: '日期', enum: '枚举', reference: '文档引用',
}
export type Column = {
  id: string
  name: string
  type: keyof typeof types
  required?: boolean
  locked?: boolean
  length?: number
  default?: string
  enum?: string[]
}
export type Row = { id: string, cells: Record<string, string> }
export type Table = { format: 'x-builder.table', version: 1, columns: Column[], rows: Row[] }

export function letters(i: number) {
  let name = ''
  for (i++; i > 0; i = Math.floor((i - 1) / 26))
    name = String.fromCharCode(65 + (i - 1) % 26) + name
  return name
}
export function newTable(): Table {
  return {
    format: 'x-builder.table', version: 1,
    columns: [0,1,2].map(i => ({ id: 'c'+(i+1), name: letters(i), type: 'text' })),
    rows: Array.from({ length: 5 }, (_, i) => ({ id: 'r'+(i+1), cells: {} })),
  }
}
export function encodeNative(table: Table) {
  return JSON.stringify(table, null, 2) + '\n'
}
export function parseNative(text: string): Table {
  const t = JSON.parse(text.replace(/^\uFEFF/, ''))
  if (t?.format !== 'x-builder.table' || t.version !== 1 || !Array.isArray(t.columns) || !Array.isArray(t.rows))
    throw Error('需要 x-builder.table 版本 1 的 columns 与 rows 数组')
  const cols = new Set<string>(), rows = new Set<string>()
  for (const [i,c] of t.columns.entries()) {
    if (!c?.id || typeof c.id !== 'string' || cols.has(c.id) || typeof c.name !== 'string' ||
        typeof c.type !== 'string' || !Object.hasOwn(types,c.type) ||
        (c.required !== undefined && typeof c.required !== 'boolean') ||
        (c.locked !== undefined && typeof c.locked !== 'boolean') ||
        (c.length !== undefined && (!Number.isSafeInteger(c.length) || c.length < 1)) ||
        (c.default !== undefined && typeof c.default !== 'string') ||
        (c.enum !== undefined && (!Array.isArray(c.enum) || c.enum.some((v: unknown) => typeof v !== 'string'))))
      throw Error('第 '+(i+1)+' 列定义无效或 ID 重复')
    cols.add(c.id)
  }
  for (const [i,r] of t.rows.entries()) {
    if (!r?.id || typeof r.id !== 'string' || rows.has(r.id) || !r.cells ||
        typeof r.cells !== 'object' || Array.isArray(r.cells))
      throw Error('第 '+(i+1)+' 行数据无效或 ID 重复')
    rows.add(r.id)
    for (const [key,value] of Object.entries(r.cells))
      if (!cols.has(key) || typeof value !== 'string')
        throw Error('第 '+(i+1)+' 行的 '+key+' 列不存在或内容不是字符串')
    Object.setPrototypeOf(r.cells, null)
  }
  return t
}

export function validation(c: Column, v: string | undefined): string | undefined {
  if (v === undefined || v === '') return c.required ? '必填' : undefined
  if (c.length && Array.from(v).length > c.length) return '超过 '+c.length+' 字符'
  switch (c.type) {
    case 'integer': if (!/^[+-]?\d+$/.test(v)) return '需要整数'; break
    case 'decimal': if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(v)) return '需要十进制数'; break
    case 'boolean': if (!/^(true|false)$/i.test(v)) return '需要 true 或 false'; break
    case 'enum': if (!c.enum?.includes(v)) return '请填写 '+(c.enum?.join('、') || '枚举值'); break
    case 'date': {
      const d = new Date(v+'T00:00:00Z')
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || isNaN(+d) || d.toISOString().slice(0,10) !== v)
        return '需要有效日期 YYYY-MM-DD'
      break
    }
    case 'reference':
      if (!/^(?:doc:[^\s]+|[^<>:"|?*\r\n]+\.(?:md|markdown|xdiagram|xtable|csv|tsv|jsonc?)(?:#[^\s]+)?)$/i.test(v))
        return '需要文档相对路径或 doc:文档ID'
  }
}

export type Sort = { id: string, direction: 1 | -1 }
export type Filter = { id: string, query: string }
const collator = new Intl.Collator('zh-CN')
// Compare decimal digit strings exactly, including identifiers beyond the IEEE-754 range.
function compareDecimal(a: string, b: string) {
  const parts = (v: string) => {
    const [whole, frac=''] = v.replace(/^[+-]?0*/, '').split('.')
    return { whole, frac, sign: v.startsWith('-') && /[1-9]/.test(v) ? -1 : 1 }
  }
  const x = parts(a), y = parts(b)
  const len = Math.max(x.frac.length, y.frac.length)
  return x.sign - y.sign || x.sign * (x.whole.length-y.whole.length ||
    x.whole.localeCompare(y.whole) || x.frac.padEnd(len,'0').localeCompare(y.frac.padEnd(len,'0')))
}

export function visibleRows(t: Table, sort?: Sort, filter?: Filter) {
  const column = t.columns.find(c => c.id === sort?.id)
  const needle = filter?.query.toLowerCase()
  const rows = filter && needle ? t.rows.filter(r => (r.cells[filter.id] ?? '').toLowerCase().includes(needle)) : t.rows
  if (!column || !sort) return rows
  const numeric = column.type === 'integer' || column.type === 'decimal'
  return [...rows].sort((r,s) => {
    const a = r.cells[column.id], b = s.cells[column.id]
    if (!a || !b) return Number(!a)-Number(!b)
    if (numeric) {
      const badA = !!validation(column,a), badB = !!validation(column,b)
      if (badA !== badB) return badA ? 1 : -1
      if (!badA) return sort.direction * compareDecimal(a,b)
    }
    return sort.direction * collator.compare(a,b)
  })
}
export function newRow(columns: Column[]): Row {
  return { id: 'r-'+crypto.randomUUID(),
    cells: Object.assign(Object.create(null), Object.fromEntries(
      columns.filter(c => c.default !== undefined).map(c => [c.id,c.default!]))) }
}
export function newColumn(i: number): Column {
  return { id: 'c-'+crypto.randomUUID(), name: letters(i), type: 'text' }
}

export type Edit = { row: Row, column: Column, value?: string }
export function planEdits(table: Table, edits: Edit[]) {
  const locks: string[] = [], errors: string[] = [], targets:string[] = [], changed = new Map<string,Row>()
  const indices = new Map(table.rows.map((r,i) => [r.id, i+1]))
  const positions = new Map(table.columns.map((c,i) => [c.id, letters(i)]))
  for (const { row, column: c, value } of edits) {
    const pos = positions.get(c.id)! + indices.get(row.id)
    if (!indices.has(row.id) || !positions.has(c.id)) throw Error('单元格已不存在，请重新选择')
    targets.push(pos)
    if (c.locked) locks.push(pos)
    const warning = validation(c,value)
    if (warning) errors.push(pos+' '+warning)
    let next = changed.get(row.id)
    if (!next) {
      next = { ...row, cells: Object.assign(Object.create(null),row.cells) }
      changed.set(row.id,next)
    }
    if (value === undefined) delete next.cells[c.id]
    else next.cells[c.id] = value
  }
  return { errors, locks, targets, count: edits.length,
    next: locks.length ? undefined : { ...table, rows: table.rows.map(r => changed.get(r.id) ?? r) } }
}

// Column and row arrays are the current view. The source order remains unchanged.
export function planPaste(t: Table, rows: Row[], columns: Column[], ri: number, ci: number,
                          matrix: string[][], filtered: boolean) {
  if (!matrix.length || !matrix.some(row => row.length)) throw Error('剪贴板中没有可粘贴的文本')
  if (ri<0 || ci<0 || ri>rows.length || ci>columns.length) throw Error('请先选择粘贴位置')
  const addRows = Math.max(0,ri+matrix.length-t.rows.length)
  if (filtered && ri+matrix.length > rows.length)
    throw Error('可见行不足，请清除筛选后重新粘贴，或取消。')
  const width = matrix.reduce((n,row) => Math.max(n,row.length),0)
  const addCols = Math.max(0,ci+width-columns.length)
  const extra = Array.from({length:addCols}, (_,i) => newColumn(columns.length+i))
  const all = [...t.columns,...extra], view = [...columns,...extra]
  const more = Array.from({length:addRows}, () => newRow(all))
  const targets = [...rows,...more]
  const edits = matrix.flatMap((line,y) => line.map((value,x) =>
    ({row: targets[ri+y], column: view[ci+x], value})))
  const indices = new Map(t.rows.map((r,i) => [r.id,i+1]))
  const visible = new Set(rows)
  const hidden = filtered ? t.rows.filter(r => !visible.has(r)).map(r => indices.get(r.id)!) : []
  return { ...planEdits({...t, columns: all, rows: [...t.rows,...more]}, edits), addRows, addCols, hidden,
    targetRows: targets.slice(ri,ri+matrix.length).map(r => indices.get(r.id) ?? '新增') }
}

export function removeColumn(t: Table, column: Column) {
  const references:string[] = []
  let affected = 0
  const rows = t.rows.map((r,i) => {
    if (!Object.hasOwn(r.cells,column.id)) return r
    affected++
    if (column.type==='reference' && r.cells[column.id])
      references.push('第 '+(i+1)+' 行 · '+r.cells[column.id])
    const cells = Object.assign(Object.create(null),r.cells)
    delete cells[column.id]
    return {...r,cells}
  })
  return { affected, references, next:{ ...t, columns:t.columns.filter(c=>c.id!==column.id), rows } }
}

export function matches(rows:Row[], columns:Column[], query:string, replacement:string) {
  const edits:Edit[] = []
  if (query) for (const row of rows) for (const column of columns) {
    const value = row.cells[column.id]
    if (value?.includes(query)) edits.push({row,column,value:value.replaceAll(query,()=>replacement)})
  }
  return edits
}
export * from './delimited'
export * from './templates'
