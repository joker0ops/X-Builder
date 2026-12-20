import { indexAt, parseJson, type Diagnostic, type JsonDocument, type JsonNode } from './index'

const kinds=['object','array','number','integer','string','boolean','null']
const bounds=['minimum','maximum','exclusiveMinimum','exclusiveMaximum'] as const
const lengths=['minLength','maxLength','minItems','maxItems'] as const
const keywords=new Set([
  ...bounds,...lengths,'type','properties','required','items','enum','additionalProperties',
  '$schema','$id','$comment','description','title','default','examples',
])

// Compare normalized decimal strings without rounding user values or allocating
// strings proportional to an exponent. "1.0e1" and "10" compare equal.
function decimal(raw:string) {
  const [mantissa,exponent='0']=raw.split(/[eE]/)
  if (exponent.length>100) throw Error('指数过长，已暂停数值检查')
  const [whole,fraction='']=mantissa.replace(/^-/,'').split('.')
  const digits=(whole+fraction).replace(/^0+/,'')
  if (!digits) return {sign:0,order:0n,digits:''}
  let end=digits.length
  while (digits[end-1]==='0') end--
  return {sign:raw.startsWith('-')?-1:1, order:BigInt(digits.length-fraction.length)+BigInt(exponent),
    digits:digits.slice(0,end)}
}
type NumberValue=ReturnType<typeof decimal>
function compare(a:NumberValue,b:NumberValue) {
  return a.sign-b.sign || a.sign*(a.order<b.order?-1:a.order>b.order?1:a.digits<b.digits?-1:a.digits>b.digits?1:0)
}
const raw=(doc:JsonDocument,node:JsonNode)=>doc.source.slice(node.start,node.end)
const string=(doc:JsonDocument,node:JsonNode):string=>JSON.parse(raw(doc,node))

function identity(doc:JsonDocument,node:JsonNode,depth=0):string {
  if (depth>64) throw Error('枚举值嵌套超过 64 层')
  if (node.kind==='number') {
    const value=decimal(raw(doc,node))
    return 'n'+value.sign+'e'+value.order+':'+value.digits
  }
  if (node.kind==='string') return JSON.stringify(string(doc,node))
  if (node.kind==='object') return '{'+node.children.map(child=>
    JSON.stringify(child.name)+':'+identity(doc,child,depth+1)).sort().join(',')+'}'
  if (node.kind==='array') return '['+node.children.map(child=>identity(doc,child,depth+1)).join(',')+']'
  return raw(doc,node)
}

type Rule = {
  reject?:boolean
  types?:Set<string>
  required?:Set<string>
  values?:Set<string>
  fields?:Map<string,Rule>
  items?:Rule
  additional?:Rule
  limits:Map<typeof bounds[number],NumberValue>
  lengths:Map<typeof lengths[number],NumberValue>
}
export type LocalSchema = {rule:Rule, error?:never} | {rule?:never,error:string}

/** Compile an explicit offline subset. Unsupported keywords suspend validation
 * for the entire schema, so an unexamined constraint can never appear green. */
export function localSchema(source:string):LocalSchema {
  if(source.length>1024*1024 || new TextEncoder().encode(source).length>1024*1024)
    return {error:'Schema 超过 1 MiB，已停用校验'}
  const doc=parseJson(source.replace(/^\uFEFF/,''))
  if (!doc.root) {
    const first=doc.diagnostics[0]
    return {error:'Schema 语法错误，第 '+first.line+' 行，第 '+first.column+' 列，'+first.message}
  }
  function read(node:JsonNode,depth:number):Rule {
    const line=indexAt(doc.lines,node.start,n=>n)+1
    const fail=(detail:string)=>Error('Schema 第 '+line+' 行，'+detail)
    if (depth>64) throw fail('嵌套超过 64 层')
    const rule:Rule={limits:new Map(),lengths:new Map()}
    if (node.kind==='boolean') return {...rule,reject:raw(doc,node)==='false'}
    if (node.kind!=='object') throw fail('应为对象或布尔值')
    for(const child of node.children) {
      const key=child.name
      const bad=()=>fail(key+' 定义无效')
      if (key==='$ref'||key==='$dynamicRef'||key==='$recursiveRef')
        throw fail('不支持 '+key+' 引用，未访问本地或远程资源')
      if (!keywords.has(key)) throw fail('暂不支持关键字 '+key+'，已停用校验')
      if (key==='$schema' && (child.kind!=='string' ||
        !/^https:\/\/json-schema\.org\/draft\/2020-12\/schema#?$/.test(string(doc,child))))
        throw fail('暂不支持此方言，仅检查 2020-12 的基础约束')
      if (['title','$id','$comment','description'].includes(key) && child.kind!=='string') throw bad()
      if (key==='examples' && child.kind!=='array') throw bad()
      if (key==='properties') {
        if (child.kind!=='object') throw bad()
        rule.fields=new Map(child.children.map(item=>[item.name,read(item,depth+1)]))
      }
      if (key==='items') rule.items=read(child,depth+1)
      if (key==='additionalProperties') rule.additional=read(child,depth+1)
      if (key==='enum') {
        if (child.kind!=='array'||!child.children.length) throw bad()
        rule.values=new Set(child.children.map(n=>identity(doc,n)))
        if (rule.values.size!==child.children.length) throw bad()
      }
      if (key==='type'||key==='required') {
        const entries=key==='type' && child.kind==='string'?[child]:child.kind==='array'?child.children:null
        if (!entries||entries.some(n=>n.kind!=='string')) throw bad()
        const values=entries.map(n=>string(doc,n))
        if (new Set(values).size!==entries.length) throw bad()
        if (key==='type') {
          if (!values.length || values.some(name=>!kinds.includes(name))) throw bad()
          rule.types=new Set(values)
        } else rule.required=new Set(values)
      }
      for (const bound of bounds) if (bound===key) {
        if (child.kind!=='number') throw bad()
        rule.limits.set(bound,decimal(raw(doc,child)))
      }
      for (const length of lengths) if (length===key) {
        if (child.kind!=='number') throw bad()
        const n=decimal(raw(doc,child))
        if (n.sign<0 || n.order<n.digits.length) throw bad()
        rule.lengths.set(length,n)
      }
    }
    return rule
  }
  try { return {rule:read(doc.root,0)} }
  catch(error) { return {error:(error as Error).message} }
}

export function validateSchema(doc:JsonDocument,schema:LocalSchema) {
  const diagnostics:Diagnostic[]=[]
  if (!schema.rule) return {diagnostics,notice:schema.error}
  if (!doc.root) return {diagnostics,notice:'源文档有语法问题，暂停 Schema 校验'}
  let budget=200000
  function check(node:JsonNode,rule:Rule) {
    if (--budget<0) throw Error('校验工作量超过上限，结果不完整')
    function issue(message:string) {
      if (diagnostics.length>=200) throw Error('仅列出前 200 项问题')
      const line=indexAt(doc.lines,node.start,n=>n)
      diagnostics.push({message,start:node.start,end:node.end,line:line+1,column:node.start-doc.lines[line]+1})
    }
    if (rule.reject) { issue('此处不允许此值或额外属性');return }
    const n=node.kind==='number' && (rule.limits.size || rule.types?.has('integer'))?decimal(raw(doc,node)):undefined
    if (rule.types && !rule.types.has(node.kind) &&
        !(n && rule.types.has('integer') && n.order>=n.digits.length))
      issue('类型应为 '+Array.from(rule.types).join(' 或 '))
    if (rule.values && !rule.values.has(identity(doc,node))) issue('不在允许的枚举值中')
    if (n) for (const [name,limit] of rule.limits) {
      const delta=compare(n,limit)
      if (name==='maximum' && delta>0) issue('超过最大值 maximum')
      if (name==='exclusiveMaximum' && delta>=0) issue('必须小于上限 exclusiveMaximum')
      if (name==='minimum' && delta<0) issue('低于最小值 minimum')
      if (name==='exclusiveMinimum' && delta<=0) issue('必须大于下限 exclusiveMinimum')
    }
    if (node.kind==='array'||node.kind==='string') for (const [name,limit] of rule.lengths) {
      if (name.endsWith('Items')!==(node.kind==='array')) continue
      const size=node.kind==='array'?node.children.length:Array.from(string(doc,node)).length
      const delta=compare(decimal(String(size)),limit)
      if (name.startsWith('min') ? delta<0 : delta>0) issue('长度不符合 '+name)
    }
    if (node.kind==='array' && rule.items) for(const child of node.children) check(child,rule.items)
    if (node.kind==='object') {
      if (rule.required) {
        const keys=new Set(node.children.map(child=>child.name))
        for (const required of rule.required) {
          if (--budget<0) throw Error('校验工作量超过上限，结果不完整')
          if (!keys.has(required)) issue('缺少必填属性 '+JSON.stringify(required))
        }
      }
      for (const child of node.children) {
        const nested=rule.fields?.get(child.name)??rule.additional
        if (nested) check(child,nested)
      }
    }
  }
  try {check(doc.root,schema.rule);return {diagnostics,notice:''}}
  catch(error) {return {diagnostics,notice:(error as Error).message}}
}
