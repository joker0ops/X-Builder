// All offsets use the editor's UTF-16 buffer. Never serialize parsed blocks on save.
export type Bounds = { start: number, end: number }
export type Patch = Bounds & { text: string }
export type Mark = 'strong' | 'em' | 's' | 'u' | 'code'
export const marks = {
  strong: ['**', '**'], em: ['_', '_'], s: ['~~', '~~'], u: ['<u>', '</u>'], code: ['`', '`'],
} as const
export type Run = Bounds & {
  value: string
  styles: Mark[]
  wrappers?: Wrapper[]
  href?: string
  image?: boolean
  link?: Bounds
}
type Wrapper = Bounds & { mark:Mark, open:string, close:string }
export type Field = Bounds & { runs: Run[], value: string }
export type Block = Bounds & {
  kind: 'heading' | 'paragraph' | 'item' | 'task' | 'quote' | 'code' | 'table' | 'raw' | 'rule'
  fields: Field[]
  level?: number
  marker?: string
  box?: number
  language?: string
  columns?: number
  original?: string
  checksum?: number
}

export function replace(text: string, {start, end}: Bounds, value: string): Patch {
  const at = start + value.length
  return { text: text.slice(0, start) + value + text.slice(end), start: at, end: at }
}

function fingerprint(s: string) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

function cells(row: string) {
  const pieces: Bounds[] = []
  let from = 0
  for (let i = 0; i <= row.length; i++) {
    if (row[i] === '\\') { if (i+1 < row.length) i++; continue }
    if (row[i] === '`') {
      const ticks = row.slice(i).match(/^`+/)![0]
      const end = row.indexOf(ticks, i + ticks.length)
      i = (end < 0 ? i : end) + ticks.length - 1
      continue
    }
    if (i !== row.length && row[i] !== '|') continue
    const part = row.slice(from, i)
    if (part.trim() || (from && i < row.length)) {
      const start = from + part.length - part.trimStart().length
      pieces.push({start, end: start + part.trim().length})
    }
    from = i + 1
  }
  return pieces
}

// Read literal ranges, so passive previews cannot manufacture HTML or executable links.
function inline(value: string, offset: number): Run[] {
  const runs: Run[] = []
  function scan(from: number, to: number, wrappers: Wrapper[], link?: Pick<Run,'link'|'href'|'image'>) {
    const styles=wrappers.map(w=>w.mark)
    const add = (start: number, end: number, context = wrappers) => {
      if (end > start) runs.push({ start: offset+start, end: offset+end, value: value.slice(start,end),
        styles:context.map(w=>w.mark), wrappers:context, ...link })
    }
    let plain = from
    const pattern = /\\[\\`*_~<>|[\]!]|`+|!\[|\[|<u>|\*\*?|__?|~~/g
    pattern.lastIndex = from
    let token: RegExpExecArray | null
    while ((token = pattern.exec(value)) && token.index < to) {
      const at = token.index, open = token[0], body = at + open.length
      if (body > to) break
      if (open.startsWith('\\')) {
        add(plain, at)
        add(at+1, body)
        plain = body
        continue
      }
      if (open.endsWith('[')) {
        if (link) continue
        let pair = value.indexOf(']', body)
        while (pair > body && value[pair-1]==='\\') pair = value.indexOf(']', pair+1)
        if (pair < 0 || pair >= to || value[pair+1] !== '(') continue
        let end = pair+2, depth = 1
        for (; end < to; end++) {
          if (value[end] === '\\') end++
          else if (value[end] === '(') depth++
          else if (value[end] === ')' && !--depth) break
        }
        if (end >= to) continue
        add(plain, at)
        const href = value.slice(pair+2,end).trim().replace(/^<(.*)>$/, '$1')
        const meta = {href, image: open[0] === '!', link:{start:offset+at, end:offset+end+1}}
        if (body === pair || meta.image) runs.push({...meta, start:offset+body,end:offset+pair,value:value.slice(body,pair),styles,wrappers})
        else scan(body, pair, wrappers, meta)
        plain = pattern.lastIndex = end+1
        continue
      }
      const mark: Mark = open[0] === '`' ? 'code' : open === '<u>' ? 'u' : open === '~~' ? 's' :
        open.length === 2 ? 'strong' : 'em'
      if (styles.includes(mark)) continue
      if (open[0] === '_' && /[a-z0-9]/i.test(value[at-1] ?? '') && /[a-z0-9]/i.test(value[body] ?? '')) continue
      const close = mark === 'u' ? '</u>' : open
      let end = value.indexOf(close, body)
      while (end >= 0 && end < to && mark !== 'code' && value[end-1] === '\\') end = value.indexOf(close,end+1)
      if (end <= body || end + close.length > to) continue
      if (mark === 'strong' && value[body] === open[0] && value[end+2] === open[0] && end+3 <= to) end++
      add(plain, at)
      const nested=[...wrappers,{mark,open,close,start:at+offset,end:end+close.length+offset}]
      if (mark === 'code') add(body, end, nested)
      else scan(body, end, nested, link)
      plain = pattern.lastIndex = end + close.length
    }
    add(plain, to)
  }
  scan(0,value.length,[])
  return runs
}

function protectedText(line:string) {
  const literal = line.replace(/\\.|(`+).*?\1|<\/?u>/g,'')
  return /^\s*(?:\[[^\]]+\]:|:::|~~~|```|\\\[|\$\$|\{\{)/.test(line) ||
    /<\/?[a-zA-Z!]|\[\^.+?\]|\$[^$\n]+\$/.test(literal)
}

export function parse(text: string, previous: Block[] = []) {
  const blocks: Block[] = []
  const rows = text.split(/\r\n?|\n/)
  const starts = [0]
  for (const m of text.matchAll(/\r\n?|\n/g)) starts.push(m.index+m[0].length)
  const end = (i:number) => starts[i]+rows[i].length
  const reuse = new Map(previous.flatMap(block => block.kind === 'code' ? [] : block.fields.map(f => [f.start, f] as const)))
  function field(start:number,end:number,code=false):Field {
    const value = text.slice(start,end)
    const old = !code && reuse.get(start)
    if (old && old.value === value) return old
    const runs:Run[] = code ? [{start,end,value,styles:[]}] : inline(value,start)
    return {start,end,value,runs}
  }
  for (let i=0;i<rows.length;i++) {
    const row = rows[i], start = starts[i]
    const fence = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(row)
    const raw = (last:number) => {
      const original = text.slice(start,end(last))
      blocks.push({kind:'raw', start, end:end(last), original, checksum:fingerprint(original), fields:[]})
      i=last
    }
    if (fence) {
      const closer = new RegExp('^ {0,3}'+fence[1][0]+'{'+fence[1].length+',}\\s*$')
      let last=i+1
      while (last<rows.length && !closer.test(rows[last])) last++
      if (last === rows.length) { raw(last-1); continue }
      blocks.push({kind:'code',start,end:end(last),language:fence[2].trim(),marker:fence[1],
        fields:[field(starts[i+1], Math.max(starts[i+1],end(last-1)),true)]})
      i=last
      continue
    }
    if (/^\s*(?:\$\$|:::|\\\[)/.test(row) || i===0 && row==='---' && rows.includes('---',1)) {
      const match = row.trimStart().slice(0,2)
      const close = match==='::' ? ':::' : match==='\\[' ? '\\]' : match==='--' ? '---' : '$$'
      let last=i
      if (!row.trim().slice(close.length).includes(close)) {
        while (last+1<rows.length && !rows[++last].trimEnd().endsWith(close)) { /* preserve until closing delimiter */ }
      }
      raw(last)
      continue
    }
    if (protectedText(row)) {
      const html = /^\s*<([a-zA-Z][\w-]*)\b/.exec(row)
      let last=i
      if (html && !row.toLowerCase().includes('</'+html[1].toLowerCase()+'>')) {
        const close='</'+html[1].toLowerCase()+'>'
        const at=text.toLowerCase().indexOf(close,end(i))
        if (at>=0) while (last+1<rows.length && end(last)<at) last++
      }
      raw(last)
      continue
    }
    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(row)) {
      blocks.push({kind:'rule',start,end:end(i),fields:[]})
      continue
    }
    if (row.includes('|') && rows[i+1]?.includes('|') && /^[\s:|-]+$/.test(rows[i+1])) {
      const header=cells(row), divider=cells(rows[i+1])
      if (header.length && header.length===divider.length && divider.every(c=>/^:?-+:?$/.test(rows[i+1].slice(c.start,c.end)))) {
        const fields = header.map(c=>field(start+c.start,start+c.end))
        let last=i+1, valid=true
        while (rows[last+1]?.includes('|')) {
          const body=cells(rows[++last])
          if (body.length !== header.length || protectedText(rows[last])) valid=false
          for (const c of body) fields.push(field(starts[last]+c.start,starts[last]+c.end))
        }
        if (!valid) raw(last)
        else {
          blocks.push({kind:'table',start,end:end(last),fields,columns:header.length})
          i=last
        }
        continue
      }
    }
    const heading=/^ {0,3}(#{1,6})(?:[ \t]+|$)/.exec(row)
    const list=/^(\s*)([-+*]|\d+[.)])[ \t]+(?:\[([ xX])\][ \t]+)?/.exec(row)
    const quote=/^\s*>[ \t]?/.exec(row)
    const prefix = (heading||list||quote)?.[0] ?? ''
    const level = heading?.[1].length ?? (list ? list[1].replaceAll('\t','    ').length : 0)
    const kind = heading ? 'heading' : list ? list[3] ? 'task' : 'item' : quote ? 'quote' : 'paragraph'
    blocks.push({start,end:end(i),kind,level,marker:list?.[2],
      box:kind==='task' ? start+prefix.indexOf('[')+1 : undefined,fields:[field(start+prefix.length,end(i))]})
  }
  return blocks
}

export function sourceOffset(field:Field, visible:number, right=false) {
  for (const run of field.runs) {
    if (visible<run.value.length || !right && visible===run.value.length) return run.start+visible
    visible-=run.value.length
  }
  return field.runs.at(-1)?.end ?? field.start
}

export function visibleOffset(field:Field, source:number) {
  return field.runs.reduce((n,r)=>n+Math.min(r.value.length,Math.max(0,source-r.start)),0)
}

export function format(text:string, selection:Bounds, mark:Mark):Patch {
  let {start,end}=selection
  let [a,b]:readonly string[] = marks[mark]
  if (mark==='code') {
    let width=1
    for (const m of text.slice(start,end).matchAll(/`+/g)) width=Math.max(width,m[0].length+1)
    a=b='`'.repeat(width)
  }
  if (start>=a.length && text.slice(start-a.length,start)===a && text.slice(end,end+b.length)===b) {
    const patch=replace(text,{start:start-a.length,end:end+b.length},text.slice(start,end))
    return {...patch,start:start-a.length,end:end-a.length}
  }
  const patch=replace(text,selection,a+text.slice(start,end)+b)
  return {...patch,start:start+a.length,end:end+a.length}
}

export function compatibility(text:string, blocks=parse(text)) {
  const underlines=new Set<Wrapper>()
  for (const block of blocks) for (const field of block.fields) {
    for (const run of field.runs) for (const w of run.wrappers??[]) if(w.mark==='u') underlines.add(w)
  }
  const removed=Array.from(underlines)
  let result='',at=0
  for (const r of removed) {
    result+=text.slice(at,r.start)+text.slice(r.start+3,r.end-4)
    at=r.end
  }
  return {text:result+text.slice(at), labels:removed.map(r=>text.slice(r.start+3,r.end-4))}
}
 
export function visibleText(field:Field) {
  return field.runs.map(run=>run.value).join('')
}

export function locate(blocks:Block[], at:number) {
  const block=blocks.find(b=>at<=b.end) ?? blocks.at(-1)!
  const field=block.fields.find(f=>at<=f.end) ?? block.fields.at(-1)
  return {block,field}
}

export function task(text:string, block:Block):Patch {
  const start=block.box
  if (start===undefined) throw Error('请选择任务项。')
  return replace(text,{start,end:start+1},text[start]===' '?'x':' ')
}

export const snippets = {
  title:['# 标题','标题'], heading:['## 小标题','小标题'],
  list:['- 列表项','列表项'], ordered:['1. 列表项','列表项'],
  task:['- [ ] 待办事项','待办事项'], quote:['> 引用内容','引用内容'],
  rule:['---',''], fence:['```\n代码\n```','代码'],
  mermaid:['```mermaid\nflowchart LR\n  A[开始] --> B[结束]\n```','开始'],
  table:['| 列一 | 列二 |\n| --- | --- |\n| 内容 | 内容 |','列一'],
} as const
export type Snippet=keyof typeof snippets

export function insertBlock(text:string, block:Block, kind:Snippet, before=false):Patch {
  const [body,label]=snippets[kind]
  const pos=before ? block.start : block.end
  const lead=before || block.start===block.end ? '' : '\n'
  const tail=before || !label ? '\n' : ''
  const patch=replace(text,{start:pos,end:pos},lead+body+tail)
  const start=label ? pos+lead.length+body.indexOf(label) : patch.start
  return {...patch,start,end:start+label.length}
}

// Keep the delimiters in the untouched prefix and suffix balanced when a
// selection crosses a style or link boundary. All ranges refer to the source.
function delimiters(field:Field,text:string) {
  const spans=new Map<number,Bounds & {open:string,close:string}>()
  for(const run of field.runs) {
    for(const w of run.wrappers??[])spans.set(w.start,w)
    if (run.link) {
      const {start,end}=run.link, close=text.indexOf('](',start)
      spans.set(start,{start,end,open:run.image?'![':'[',close:text.slice(close,end)})
    }
  }
  return Array.from(spans.values()).sort((a,b)=>b.start-a.start)
}

export function editField(text:string, field:Field, range:Bounds, value:string, pending:readonly Mark[]=[]):Patch {
  let {start,end}=range
  let left='',right=''
  if(start!==end) {
    for(const span of delimiters(field,text)) {
      const a=span.start+span.open.length, b=span.end-span.close.length
      if(start===a && (end>b || end===b && !value)) start=span.start
      if(end===b && (start<a || start===a && !value)) end=span.end
      if(start>a && start<=b && end>b) left+=span.close
      if(end<b && end>=a && start<a) right=span.open+right
    }
    if(!value && start>field.start && text[start-1]==='\\' && text[start-2]!=='\\') start--
  }
  let suffix=''
  if(value)for(const m of pending){
    left+=marks[m][0]
    suffix=marks[m][1]+suffix
  }
  const patch=replace(text,{start,end},left+value+suffix+right)
  const at=start+left.length+value.length
  return {...patch,start:at,end:at}
}

// The browser mutates just the active plaintext field, including IME commits.
// Use the post-edit caret to disambiguate repeated characters.
export function commitField(text:string, block:Block, field:Field, next:string, caret:number, pending:readonly Mark[]=[]):Patch {
  const prev=visibleText(field)
  let a=0,b=prev.length,c=next.length
  while (c>caret && b>0 && prev[b-1]===next[c-1]) { b--; c-- }
  while (a<b && a<c && prev[a]===next[a]) a++
  const start=sourceOffset(field,a,a!==b),end=a===b?start:sourceOffset(field,b)
  let value=next.slice(a,c)
  if(block.kind==='table')value=value.replaceAll('|','\\|').replace(/\r?\n/g,' ')
  if(block.kind==='code' && !field.value && field.start===text.lastIndexOf('\n',block.end)+1 && value) {
    const patch=replace(text,{start,end},value+'\n')
    return {...patch,start:patch.start-1,end:patch.end-1}
  }
  return editField(text,field,{start,end},value,pending)
}

export function toggleMark(text:string, field:Field, selection:Bounds, mark:Mark):Patch {
  const {start,end}=selection
  const run=field.runs.find(r=>r.start<=start && r.end>start)
  const w=run?.wrappers?.find(w=>w.mark===mark && w.end-w.close.length>=end)
  if(!w)return format(text,selection,mark)
  const a=w.start+w.open.length,b=w.end-w.close.length
  const left=start===a?'':text.slice(w.start,start)+w.close
  const right=end===b?'':w.open+text.slice(end,w.end)
  const patch=replace(text,w,left+text.slice(start,end)+right)
  return {...patch,start:w.start+left.length,end:w.start+left.length+end-start}
}

export function insertLink(text:string, range:Bounds, label:string, href:string, image=false):Patch {
  const title=label.replace(/[\\[\]|]/g,'\\$&').replace(/[\r\n]+/g,' ')
  const target=href.trim().replace(/[\s()<>|\\]/g,c=>encodeURIComponent(c).replace('(','%28').replace(')','%29'))
  return replace(text,range,(image?'!':'')+'['+title+']('+target+')')
}

export function diagramLink(text:string,range:Bounds,src:string,embed:boolean) {
  const path=src.replace(/^\.\//,'')
  const label=path.split('/').at(-1)!.replace(/\.xdiagram$/i,'')
  const prefix=path.startsWith('../')?'':'./'
  return insertLink(text,range,label,prefix+path.replace(/[%#?]/g,encodeURIComponent),embed)
}

export function diagramPath(href:string) {
  if (!/\.xdiagram$/i.test(href)) return
  try {
    const path=decodeURIComponent(href)
    // A project may place diagrams in a sibling folder. The main process
    // resolves the path against the owning document and enforces the root.
    if(!/^\/|[\\:\x00-\x1f]/.test(path) && !/%(?:2e|2f|5c)/i.test(href)) return path
  } catch { /* malformed percent-encoding stays inert */ }
}

// Only a single, unambiguous visible run may be sampled or changed. Copy marks
// alone and verify that reparsing preserved the text and link destinations.
export function sampleMarks(blocks:Block[],range:Bounds):Mark[] {
  const {field,block}=locate(blocks,range.start)
  const run=field?.runs.find(r=>r.start<=range.start && r.end>=range.end)
  if(block.kind==='code'||!run||run.image||run.styles.includes('code')||range.start===range.end)
    throw Error('请选中同一段中格式一致的普通文字。')
  return [...run.styles]
}
export function paintMarks(text:string,blocks:Block[],range:Bounds,styles:Mark[]):Patch {
  const existing=sampleMarks(blocks,range)
  const {field}=locate(blocks,range.start)
  const original=field!
  let patch={text,start:range.start,end:range.end}
  let current=original
  const changes=[...existing.filter(m=>!styles.includes(m)).reverse(),...styles.filter(m=>!existing.includes(m))]
  for(const m of changes) {
    patch=toggleMark(patch.text,current,patch,m)
    const end=original.end+patch.text.length-text.length
    const value=patch.text.slice(original.start,end)
    current={start:original.start,end,value,runs:inline(value,original.start)}
  }
  const links=(f:Field)=>{
    const spans=new Map<number,[number,string|undefined,boolean|undefined,string]>()
    let offset=0
    for (const run of f.runs) {
      if (run.link) {
        const key=run.link.start, span=spans.get(key)
        if (span) span[3]+=run.value
        else spans.set(key,[offset,run.href,run.image,run.value])
      }
      offset+=run.value.length
    }
    return JSON.stringify(Array.from(spans.values()))
  }
  const target=current.runs.find(r=>r.start<=patch.start && r.end>=patch.end)
  if(visibleText(current)!==visibleText(original)||links(current)!==links(original)||
      !target||styles.length!==target.styles.length||styles.some(mark=>!target.styles.includes(mark)))
    throw Error('选区跨越格式或链接边界，请缩小选区。')
  return patch
}
