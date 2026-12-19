import { letters, type Table, type Column, type Row } from './index'

export type Separator = ',' | '\t'
type RecordLine = { values: string[], quoted: Set<number>, line: number, ending: string }

/** Record boundaries and physical line numbers differ inside quoted fields. */
export function records(input: string, separator: Separator) {
  const bom = input.startsWith('\uFEFF')
  const result: RecordLine[] = []
  let at = Number(bom), line = 1, eol = ''
  function newline() {
    const start = at++
    if (input[start] === '\r' && input[at] === '\n') at++
    line++
    return input.slice(start,at)
  }
  const isBreak = () => input[at] === '\r' || input[at] === '\n'
  while (at < input.length) {
    const row: RecordLine = { line, values: [], quoted: new Set(), ending:'' }
    result.push(row)
    while (true) {
      if (input[at] === '"') {
        row.quoted.add(row.values.length)
        const start = ++at
        while (true) {
          if (at >= input.length) throw Error('第 '+row.line+' 行的引号没有闭合')
          if (input[at] === '"') {
            if (input[at+1] !== '"') break
            at += 2
          } else if (isBreak()) newline()
          else at++
        }
        row.values.push(input.slice(start,at++).replaceAll('""','"'))
        if (at < input.length && !isBreak() && input[at] !== separator)
          throw Error('第 '+line+' 行的结束引号后需要分隔符或换行')
      } else {
        const start = at
        while (at < input.length && input[at] !== separator && !isBreak()) at++
        row.values.push(input.slice(start,at))
      }
      if (input[at] !== separator) break
      at++
    }
    if (isBreak()) {
      row.ending = newline()
      eol ||= row.ending
    }
  }
  return { result, bom, eol: eol || '\n', trailing: result.at(-1)?.ending ?? '' }
}

export function readDelimited(input: string, separator: Separator, header = true) {
  const { result,bom,eol,trailing } = records(input, separator)
  const warnings: { line:number, message:string }[] = []
  const expected = result[0]?.values.length ?? 0
  let width = expected
  for (const { line,values } of result) {
    width = Math.max(width,values.length)
    if (values.length !== expected)
      warnings.push({line,message:'第 '+line+' 行有 '+values.length+' 列，首行有 '+expected+' 列'})
  }
  const heading = header ? result.shift() : undefined
  const columns: Column[] = Array.from({length:width},(_,i)=>({
    id:'c'+(i+1), name:heading?.values[i] ?? letters(i), type:'text',
  }))
  const original = new Map<string, RecordLine>()
  const rows: Row[] = result.map((record,i)=>{
    const id = 'r'+(i+1)
    original.set(id,record)
    const cells = Object.create(null)
    record.values.forEach((v,j)=>{cells[columns[j].id] = v})
    return { id, cells }
  })
  const table: Table = { format:'x-builder.table', version:1, columns, rows }
  return { table, warnings, bom, separator, header, eol, trailing, original, heading }
}
export type Delimited = ReturnType<typeof readDelimited>

export function escapeField(value:string, separator:Separator, quoted = false) {
  if (quoted || value.includes(separator) || /["\n\r]/.test(value))
    return '"'+value.replaceAll('"','""')+'"'
  return value
}

/** Retain optional quoting, short rows, and final newline when editing a text file in place. */
export function writeDelimited(table: Table, source: Delimited) {
  const positions = new Map(source.table.columns.map((c,i)=>[c.id,i]))
  function record(old:RecordLine|undefined, row:Row|undefined, last:boolean) {
    let n = table.columns.length
    while (old && n>1) {
      const col = table.columns[n-1], i = positions.get(col.id)
      if (i === undefined || i<old.values.length ||
        (row ? row.cells[col.id]!==undefined : col.name!==source.table.columns[i].name)) break
      n--
    }
    const fields = table.columns.slice(0,n).map(c=>{
      const value = row ? row.cells[c.id] ?? '' : c.name
      return escapeField(value,source.separator,old?.quoted.has(positions.get(c.id)!))
    })
    const ending = last ? source.trailing : old?.ending || source.eol
    const body = fields.join(source.separator)
    return (!body && !ending ? '""' : body) + ending
  }
  const head = source.header && table.columns.length ? record(source.heading,undefined,!table.rows.length) : ''
  return (source.bom ? '\uFEFF' : '') + head +
    table.rows.map((r,i)=>record(source.original.get(r.id),r,i===table.rows.length-1)).join('')
}

/** Formula-like strings always remain text in the editor. Escape only the exported copy. */
export function exportDelimited(table: Table, separator: Separator, safe: boolean, header=true, eol='\n') {
  const differences: string[] = []
  function line(row?: Row, index?: number) {
    return table.columns.map((c,i)=>{
      let value = row ? row.cells[c.id] ?? '' : c.name
      if (/^(?:[\t\r\n]|\s*[=+\-@＝＋－＠])/.test(value)) {
        const pos = letters(i)+(index===undefined?' 表头':String(index+1))
        differences.push(pos+'  '+JSON.stringify(value)+' → '+JSON.stringify("'"+value))
        if (safe) value = "'"+value
      }
      return escapeField(value,separator)
    }).join(separator) + eol
  }
  const text = (header && table.columns.length ? line() : '') + table.rows.map(line).join('')
  return { text, differences }
}
