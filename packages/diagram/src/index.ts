export const ports=['left','right','top','bottom'] as const
export type Port=typeof ports[number]
export type Point={x:number,y:number}
export type End={node:string,port:Port}
export type Box=Point & {w:number,h:number}
export type Style={
  fill?:string,stroke?:string,color?:string,size?:number,width?:number,
  bold?:boolean,italic?:boolean,underline?:boolean,dash?:string,
  start?:boolean,end?:boolean,align?:string
}
export type Item={id:string,text?:string,style?:Style,locked?:boolean}
export type Shape=Item & Box & {kind:string,group?:string,image?:string}
export type Edge=Item & {from:End,to:End,route?:string,points?:Point[]}
export type Page={id:string,name:string,nodes:Shape[],edges:Edge[],background?:string}
export type Diagram={format:'x-builder.diagram',version:1,pages:Page[]}
export const id=()=>crypto.randomUUID()
export const clamp=(value:number,min:number,max:number)=>Math.max(min,Math.min(max,value))
export const colors=['#e7efff','#d9f6ee','#fff0ce','#fce1da','#eae5ff','#ffffff','#253959']
export const names:Record<string,string>={process:'处理',decision:'判断',terminator:'开始 / 结束',ellipse:'椭圆',data:'数据',database:'数据库',document:'文档',note:'便签',text:'文本',code:'代码块',image:'图片'}
export function create(kind:string,x:number,y:number):Shape {
  const fill=kind==='decision'?colors[2]:kind==='terminator'?colors[1]:kind==='note'?'#fff6c9':colors[0]
  return {id:id(),x,y,w:136,h:kind==='decision'?86:58,text:names[kind],kind,
    style:{fill,stroke:kind==='decision'?'#ba8124':kind==='terminator'?'#279079':'#547dcd'}}
}
export const hex=(c:unknown,def:string)=>typeof c==='string'&&/^#[\da-f]{6}$/i.test(c)?c:def
function point(p:Point){
  return !!p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&Math.max(Math.abs(p.x),Math.abs(p.y))<=1e7
}
export function parseDiagram(text:string):Diagram {
  const doc:Diagram=JSON.parse(text)
  if(doc?.format!=='x-builder.diagram'||doc.version!==1)throw Error('不支持的图形格式或版本')
  if(!Array.isArray(doc.pages)||!doc.pages.length)throw Error('缺少图形页面')
  const pageIds=new Set<string>()
  for(const page of doc.pages){
    if(!page||typeof page.name!=='string'||!page.id||typeof page.id!=='string'||pageIds.has(page.id)||
      !Array.isArray(page.nodes)||!Array.isArray(page.edges))throw Error('页面结构错误')
    pageIds.add(page.id)
    if(page.nodes.length>3000||page.edges.length>6000)throw Error('单页超过 3,000 个节点或 6,000 条连线')
    const ids=new Set<string>()
    for(const a of [...page.nodes,...page.edges]){
      if(!a||!a.id||typeof a.id!=='string'||ids.has(a.id)||
        (a.text!==undefined&&typeof a.text!=='string')||
        (a.style!==undefined&&(!a.style||typeof a.style!=='object')))throw Error('对象标识重复或属性错误')
      ids.add(a.id)
    }
    const nodes=new Set(page.nodes.map(n=>n.id))
    for(const n of page.nodes){
      if(!point(n)||!Number.isFinite(n.w)||!Number.isFinite(n.h)||n.w<=0||n.h<=0||Math.max(n.w,n.h)>1e7||
          typeof n.kind!=='string')throw Error('图形尺寸或坐标无效')
      if(n.image!==undefined&&(typeof n.image!=='string'||!/^data:image\/(png|jpeg|webp|gif);base64,[a-zA-Z0-9+/]+=*$/.test(n.image)))throw Error('图形只支持内嵌的本地位图')
    }
    for(const e of page.edges){
      if([e.from,e.to].some(p=>!p||!nodes.has(p.node)||!ports.includes(p.port)))throw Error('找不到连线端点')
      if(e.points!==undefined&&(!Array.isArray(e.points)||!e.points.every(point)))throw Error('折点坐标无效')
    }
  }
  return doc
}
export function anchor(n:Box,port:Port):Point {
  return {x:n.x+n.w*(port==='left'?0:port==='right'?1:.5),y:n.y+n.h*(port==='top'?0:port==='bottom'?1:.5)}
}
export function route(edge:Edge,nodes:Map<string,Shape>){
  const a=anchor(nodes.get(edge.from.node)!,edge.from.port)
  const b=anchor(nodes.get(edge.to.node)!,edge.to.port)
  if(edge.points?.length)return [a,...edge.points,b]
  if(edge.route==='straight')return [a,b]
  // Always leave a port in its outward direction, even when the terminal
  // shapes have moved past one another. Score a bounded set of doglegs.
  const exit=(p:Point,port:Port)=>({
    x:p.x+(port==='left'?-14:port==='right'?14:0),
    y:p.y+(port==='top'?-14:port==='bottom'?14:0)
  })
  const s=exit(a,edge.from.port),t=exit(b,edge.to.port)
  const first=nodes.get(edge.from.node)!,last=nodes.get(edge.to.node)!
  const blocks=nodes.size<=180?[...nodes.values()]:[first,last]
  const hits=(u:Point,v:Point,n:Box)=>
    Math.min(u.x,v.x)<n.x+n.w+8&&Math.max(u.x,v.x)>n.x-8&&
    Math.min(u.y,v.y)<n.y+n.h+8&&Math.max(u.y,v.y)>n.y-8
  const candidates:Point[][]=[[{x:s.x,y:t.y}],[{x:t.x,y:s.y}]]
  function viaX(x:number){candidates.push([{x,y:s.y},{x,y:t.y}])}
  function viaY(y:number){candidates.push([{x:s.x,y},{x:t.x,y}])}
  viaX((s.x+t.x)/2)
  viaY((s.y+t.y)/2)
  const nearby=blocks.filter(n=>n===first||n===last||hits(s,t,n))
  viaX(Math.min(...nearby.map(n=>n.x))-12)
  viaX(Math.max(...nearby.map(n=>n.x+n.w))+12)
  viaY(Math.min(...nearby.map(n=>n.y))-12)
  viaY(Math.max(...nearby.map(n=>n.y+n.h))+12)
  let best=Infinity,result=[a,b]
  for(const bends of candidates){
    const raw=[a,s,...bends,t,b]
    const path:Point[]=[]
    for(const p of raw){
      const q=path.at(-1),r=path.at(-2)
      if(q&&q.x===p.x&&q.y===p.y)continue
      if(q&&r&&((p.x===q.x&&q.x===r.x&&(p.y-q.y)*(q.y-r.y)>=0)||
        (p.y===q.y&&q.y===r.y&&(p.x-q.x)*(q.x-r.x)>=0)))path.pop()
      path.push(p)
    }
    let score=path.length*12
    for(let i=2;i<raw.length-1;i++){
      const u=raw[i-1],v=raw[i]
      score+=Math.abs(u.x-v.x)+Math.abs(u.y-v.y)
      for(const n of blocks)if(hits(u,v,n))score+=1e8
    }
    if(score<best){best=score;result=path}
  }
  return result
}
export function rect(a:Point,b:Point):Box{
  return {x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),w:Math.abs(a.x-b.x),h:Math.abs(a.y-b.y)}
}
export function inBox(n:Box,a:Point,b:Point){
  const r=rect(a,b)
  return a.x<=b.x ? n.x>=r.x&&n.y>=r.y&&n.x+n.w<=r.x+r.w&&n.y+n.h<=r.y+r.h:
    n.x<=r.x+r.w&&n.y<=r.y+r.h&&n.x+n.w>=r.x&&n.y+n.h>=r.y
}
export function bounds(page:Page,selection?:string[]):Box{
  const map=new Map(page.nodes.map(n=>[n.id,n]))
  const boxes:Box[]=page.nodes.filter(n=>!selection||selection.includes(n.id))
  for(const e of page.edges)if(!selection||selection.includes(e.id)){
    for(const p of route(e,map))boxes.push({...p,w:0,h:0})
  }
  if(!boxes.length)return {x:0,y:0,w:800,h:500}
  let x=Infinity,y=Infinity,right=-Infinity,bottom=-Infinity
  for(const b of boxes){
    x=Math.min(x,b.x);y=Math.min(y,b.y);right=Math.max(right,b.x+b.w);bottom=Math.max(bottom,b.y+b.h)
  }
  return {x:x-32,y:y-32,w:Math.ceil(right-x+64),h:Math.ceil(bottom-y+64)}
}
export function remove(page:Page,selection:string[]):Page {
  const nodes=page.nodes.filter(n=>n.locked||!selection.includes(n.id))
  const ids=new Set(nodes.map(n=>n.id))
  return {...page,nodes,edges:page.edges.filter(e=>(e.locked||!selection.includes(e.id))&&ids.has(e.from.node)&&ids.has(e.to.node))}
}
export function duplicate(page:Page,selection:string[],offset=24){
  const selected=page.nodes.filter(n=>selection.includes(n.id))
  const ids=new Map(selected.map(n=>[n.id,id()]))
  const groups=new Map(selected.filter(n=>n.group).map(n=>[n.group,id()]))
  const shift=(p:Point)=>({x:p.x+offset,y:p.y+offset})
  const nodes=selected.map(n=>({...n,...shift(n),id:ids.get(n.id)!,group:groups.get(n.group)}))
  const end=(a:End)=>({...a,node:ids.get(a.node)!})
  const edges=page.edges.filter(e=>ids.has(e.from.node)&&ids.has(e.to.node)).map(e=>({
    ...e,id:id(),from:end(e.from),to:end(e.to),points:e.points?.map(shift),
  }))
  return {nodes,edges}
}
