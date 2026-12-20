import { visibleText, type Block } from './index'
import { newColumn, newRow, type Table } from '../../table/src'

// Encode literal pipe, Markdown punctuation and whitespace before joining cells.
// Numeric entities retain leading/trailing spaces and newlines without introducing
// HTML, a second physical row, or a clickable image in a Markdown reader.
function cell(value:string) {
  const start=value.length-value.trimStart().length
  const end=value.trimEnd().length
  return value.replace(/[\\`*_~|[\]!&$<>\s]/gu,(char,index:number)=>{
    if (/[\\`*_~|[\]!]/.test(char)) return '\\'+char
    if (index>=start && index<end && !/[&$<>\t\r\n]/.test(char)) return char
    return '&#'+char.codePointAt(0)+';'
  })
}

export function markdownTable(table:Table) {
  if (!table.columns.length) throw Error('请先添加列，再导出 Markdown 表格。')
  const line=(cells:string[])=>'| '+cells.join(' | ')+' |'
  return [
    line(table.columns.map(c=>cell(c.name))),
    line(table.columns.map(()=>'---')),
    ...table.rows.map(r=>line(table.columns.map(c=>cell(r.cells[c.id]??'')))),
  ].join('\n')+'\n'
}

export function nativeTable(block:Block):Table {
  const count=block.columns
  if (block.kind!=='table' || !count || block.fields.length%count) throw Error('请选择列数一致的 Markdown 表格。')
  const values=block.fields.map(f=>visibleText(f).replace(/&#(\d{1,7});/g,(raw,n)=>{
    const code=Number(n)
    if (code>0x10ffff || code>=0xd800 && code<=0xdfff) return raw
    return String.fromCodePoint(code)
  }))
  const columns=values.slice(0,count).map((name,i)=>({...newColumn(i),name}))
  const rows=[]
  for (let i=count; i<values.length; i+=count) {
    const row=newRow(columns)
    columns.forEach((column,j)=>{row.cells[column.id]=values[i+j]})
    rows.push(row)
  }
  return {format:'x-builder.table',version:1,columns,rows}
}
