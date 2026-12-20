import type { Column, Table } from './index'

function template(fields: [string, string, Column['type']?][]):Table {
  return {
    format: 'x-builder.table', version: 1, rows: [],
    columns: fields.map(([id, name, type = 'text']) => ({ id, name, type })),
  }
}

export function dictionaryTable() {
  return template([
    ['domain','业务领域'], ['name','业务名'], ['aliases','别名'], ['type','类型'], ['unit','单位'],
    ['definition','定义'], ['example','示例'], ['field','字段映射'], ['source','来源'],
  ])
}

export function decisionTable() {
  const table = template([
    ['condition','条件分区'], ['output','输出'], ['domain','取值域'], ['priority','优先级','integer'],
    ['exception','异常'], ['scenario','场景链接','reference'],
  ])
  table.rows = [
    {id:'r1', cells:{domain:'0..100', condition:'<60', output:'不通过', priority:'1'}},
    {id:'r2', cells:{condition:'>=60', output:'通过', priority:'2'}},
  ]
  return table
}

export function isDecisionTable(table:Table) {
  return ['condition','domain','output'].every(id=>table.columns.some(col=>col.id===id))
}

export type Finding = { kind:'conflict'|'gap'|'review', rows:number[], witness?:string, detail:string }
const interval = /^([+-]?\d{1,100})\s*\.\.\s*([+-]?\d{1,100})$/
const split = (s:string) => s.split(/[,，]/).map(v=>v.trim())

// Evaluate integer intervals by their change points. Between two successive
// points the set of matching rules is constant, even for very large domains.
export function checkDecision(table:Table): Finding[] {
  const findings:Finding[]=[]
  const review=(detail:string, rows:number[]=[])=>findings.push({kind:'review',rows,detail})
  if (!isDecisionTable(table)) review('缺少条件分区、取值域或输出列')
  if (table.rows.length>500) review('超过 500 行，请拆分规则后检查')
  if (findings.length) return findings
  const domains = new Set(table.rows.map(r=>r.cells.domain?.trim()).filter(Boolean))
  const domain = Array.from(domains)[0]
  if (domains.size!==1 || !domain || domain.length>4096) {
    review('请在任一行填写统一的取值域，最多 4096 字符')
    return findings
  }
  const limits=interval.exec(domain)
  const min=BigInt(limits?.[1]??0), max=BigInt(limits?.[2]??0)
  const points=new Set<bigint>([min])
  const choices=new Set(limits?[]:split(domain))
  if (limits ? min>max : domain.includes('..') || choices.has('') || choices.has('*') || choices.size>500) {
    review('取值域需要递增的整数区间或最多 500 个非空枚举值')
    return findings
  }
  const known:{row:number, match:(v:string|bigint)=>boolean}[]=[]
  const uncertain:number[]=[]
  table.rows.forEach(({cells},index)=>{
    const row=index+1
    const condition=cells.condition?.trim()??''
    if (!cells.output?.trim()) review('缺少输出',[row])
    if (condition==='*') {
      known.push({row,match:()=>true})
      return
    }
    if (condition && condition.length<=4096) {
      if (limits) {
        const range=interval.exec(condition)
        const compare=/^(>=|<=|<|>|=)?\s*([+-]?\d{1,100})$/.exec(condition)
        if (range || compare) {
          const n=BigInt(range?.[1]??compare![2])
          const op=compare?.[1]??'='
          const lo=range?n:op.startsWith('<')?min:op==='>'?n+1n:n
          const hi=range?BigInt(range[2]):op.startsWith('>')?max:op==='<'?n-1n:n
          if (lo>hi || hi<min || lo>max) {
            review('条件与取值域无交集',[row])
            return
          }
          if (lo>min) points.add(lo)
          if (hi<max) points.add(hi+1n)
          known.push({row,match:v=>typeof v==='bigint' && v>=lo && v<=hi})
          return
        }
      } else {
        const items = new Set(split(condition))
        if (Array.from(items).every(v=>choices.has(v))) {
          known.push({row,match:v=>items.has(String(v))})
          return
        }
      }
    }
    uncertain.push(row)
    review('条件无法枚举，请复核外部依赖或输入格式',[row])
  })
  const witnesses=limits ? Array.from(points).sort((a,b)=>a<b?-1:a>b?1:0) : Array.from(choices)
  for (const witness of witnesses) {
    const rows=known.filter(item=>item.match(witness)).map(item=>item.row)
    if (rows.length>1) findings.push({kind:'conflict',rows,witness:String(witness),detail:'同时命中多行'})
    if (!rows.length) {
      if (uncertain.length) findings.push({kind:'review',rows:uncertain,witness:String(witness),detail:'仅未判定的规则可能覆盖'})
      else findings.push({kind:'gap',rows,witness:String(witness),detail:'没有规则命中'})
    }
  }
  return findings
}
