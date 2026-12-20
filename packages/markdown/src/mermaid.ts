import {create,id,type Diagram,type Page,type Port,type Shape} from '../../diagram/src'

const directions:Record<string,[Port,Port]>={
  LR:['right','left'],RL:['left','right'],TD:['bottom','top'],TB:['bottom','top'],BT:['top','bottom'],
}
const shapes:[string,string,string][]=[
  ['([','])','terminator'],['((', '))','ellipse'],['[',']','process'],['{','}','decision'],['(',')','terminator'],
]

function layout(page:Page,direction:string) {
  const incoming=new Map(page.nodes.map(n=>[n.id,0]))
  const children=new Map(page.nodes.map(n=>[n.id,[] as string[]]))
  for(const edge of page.edges) {
    incoming.set(edge.to.node,incoming.get(edge.to.node)!+1)
    children.get(edge.from.node)!.push(edge.to.node)
  }
  // Build ranks from roots. Give a cycle its own starting rank, keeping every edge.
  const remaining=new Set(incoming.keys())
  const ranks:string[][]=[]
  while(remaining.size) {
    const rank=Array.from(remaining).filter(key=>!incoming.get(key))
    if (!rank.length) rank.push(Array.from(remaining)[0])
    ranks.push(rank)
    for(const key of rank) {
      remaining.delete(key)
      for(const child of children.get(key)!) incoming.set(child,incoming.get(child)!-1)
    }
  }
  const nodes=new Map(page.nodes.map(n=>[n.id,n]))
  const horizontal=direction==='LR'||direction==='RL'
  if(direction==='BT'||direction==='RL') ranks.reverse()
  const width=Math.max(...page.nodes.map(n=>n.w))
  const largest=Math.max(...ranks.map(row=>row.length))
  ranks.forEach((row,i)=>row.forEach((key,j)=>{
    const n=nodes.get(key)!, cross=j+(largest-row.length)/2
    n.x=48+(horizontal?i:cross)*(width+88)+(width-n.w)/2
    n.y=40+(horizontal?cross:i)*152+(88-n.h)/2
  }))
}

// A closed flowchart grammar, not a general Mermaid interpreter. No browser
// markup, event handlers, style directives, executable URLs or network access.
export function parseMermaid(source:string, budgetMs=100) {
  if(source.length>32768) throw Error('Mermaid 源码超过 32768 字符')
  const deadline=performance.now()+budgetMs
  const page:Page={id:id(),name:'流程图',type:'flowchart',nodes:[],edges:[]}
  const nodes=new Map<string,Shape>()
  let direction='', line=0
  const problem=(message:string)=>Error('Mermaid 第 '+line+' 行，'+message)
  function guard() {
    if(performance.now()>=deadline) throw problem('预览超时')
    if(nodes.size>80 || page.edges.length>120) throw problem('最多支持 80 个节点、120 条边')
  }
  for(const row of source.split(/\r\n?|\n/)) {
    line++
    guard()
    if(!row.trim() || /^\s*%%(?!\{)/.test(row)) continue
    if(row.length>2048) throw problem('单行过长')
    for(const statement of row.split(';')) {
      let rest=statement.trim()
      if(!rest)continue
      if(!direction) {
        const header=/^(?:flowchart|graph)\s+(TD|TB|LR|RL|BT)$/.exec(rest)
        if(!header) throw problem('仅支持以 flowchart 或 graph 和方向 TD、TB、LR、RL、BT 开头的流程图')
        direction=header[1]
        continue
      }
      function label(text:string) {
        const value=text.trim().replace(/^"([^"]*)"$/,'$1')
        if(!value||value.length>100||/[<>{}[\]"`]/.test(value)) throw problem('标签无效，仅支持 1 至 100 个纯文本字符')
        return value
      }
      function node() {
        const key=/^[\p{L}\p{N}_]+(?:-[\p{L}\p{N}_]+)*/u.exec(rest)?.[0]
        if(!key || key.length>64 || /^(click|style|subgraph|end|class|classDef|linkStyle|direction|flowchart|graph)$/.test(key))
          throw problem('需要节点标识，如 A[开始]')
        rest=rest.slice(key.length).trimStart()
        const shape=shapes.find(([open])=>rest.startsWith(open))
        let text=key
        if(shape) {
          const [open,close]=shape
          const end=rest.indexOf(close,open.length)
          if(end<0)throw problem('节点缺少 '+close)
          text=label(rest.slice(open.length,end))
          rest=rest.slice(end+close.length).trimStart()
        }
        if(shape || !nodes.has(key)) {
          const n=create(shape?.[2]??'process',0,0)
          n.id=key
          n.text=text
          n.w=Math.max(n.w,Array.from(text).length*15+(n.kind==='decision'?64:32))
          nodes.set(key,n)
        }
        guard()
        return key
      }
      let from=node()
      while(rest) {
        const edge=/^(-->|---|-\.->|==>)\s*(?:\|([^|]+)\|\s*)?/.exec(rest)
        const named=edge?null:/^--\s+(.+?)\s+-->\s*/.exec(rest)
        if(!edge && !named) throw problem('不支持此语法，请检查连线与节点')
        rest=rest.slice((edge??named)![0].length)
        const to=node()
        const caption=edge?.[2]??named?.[1]
        const [a,b]=directions[direction]
        page.edges.push({
          id:'edge:'+(page.edges.length+1), from:{node:from,port:a}, to:{node:to,port:b},
          text:caption?label(caption):'', style:{end:edge?.[1]!=='---',
            dash:edge?.[1]==='-.->'?'dash':undefined,width:edge?.[1]==='==>'?3:undefined},
        })
        from=to
        guard()
      }
    }
  }
  if(!nodes.size) throw problem('请添加流程图节点')
  page.nodes=Array.from(nodes.values())
  layout(page,direction)
  guard()
  const diagram:Diagram={format:'x-builder.diagram',version:1,pages:[page]}
  return {diagram,direction,losses:[
    '按流程方向重新布局，节点尺寸、圆角、字体与走线可能变化。',
    '仅转换节点、文字及连线。主题、注释与 Mermaid 源码保留在原 Markdown 中。',
  ]}
}
