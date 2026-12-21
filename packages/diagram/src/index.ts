import {pageRouter} from './routing'
export {route,routeInfo,pageRouter,linePath} from './routing'
export const ports=['left','right','top','bottom'] as const
export type Port=typeof ports[number]
export type Point={x:number,y:number}
export type End={node:string,port:Port,point?:Point}
export type Box=Point & {w:number,h:number}
export type Style={
  fill?:string,stroke?:string,color?:string,size?:number,width?:number,
  bold?:boolean,italic?:boolean,underline?:boolean,dash?:string,
  start?:boolean,end?:boolean,align?:string,font?:string,direction?:string,leading?:number,
  vertical?:string,startShape?:string,endShape?:string,crossing?:string
}
export type Item={id:string,text?:string,style?:Style,locked?:boolean,layer?:string}
export type Shape=Item & Box & {
  kind:string,group?:string,image?:string,src?:string,collapsed?:boolean,manual?:Point,
  owner?:string,lane?:string,attributes?:string,methods?:string,component?:string,
  target?:string,states?:Record<string,string>
}
export type Edge=Item & {from:End,to:End,route?:string,points?:Point[],relation?:string,
  multiplicityFrom?:string,multiplicityTo?:string,event?:string,guard?:string,level?:number}
export type Layer={id:string,name:string,hidden?:boolean,locked?:boolean}
export type Page={id:string,name:string,nodes:Shape[],edges:Edge[],background?:string,watermark?:string,
  size?:{w:number,h:number},crossings?:boolean,layers?:Layer[],type?:string}
export type Diagram={format:'x-builder.diagram',version:1,pages:Page[]}
export const id=()=>crypto.randomUUID()
export const clamp=(value:number,min:number,max:number)=>Math.max(min,Math.min(max,value))
export const colors=['#e7efff','#d9f6ee','#fff0ce','#fce1da','#eae5ff','#ffffff','#253959']
export const names:Record<string,string>={process:'处理',decision:'判断',terminator:'开始 / 结束',ellipse:'椭圆',data:'数据',database:'数据库',document:'文档',note:'便签',text:'文本',code:'代码块',image:'图片'}
Object.assign(names,{topic:'主题',position:'职位',lane:'泳道',actor:'参与者',boundary:'系统边界',usecase:'用例',class:'类',lifeline:'生命线',initial:'初态',state:'状态',final:'终态',frame:'画框',button:'按钮',input:'输入框',list:'列表',component:'组件',subdiagram:'子图引用'})
export const container=(n:Shape)=>['lane','frame','boundary'].includes(n.kind)
export function create(kind:string,x:number,y:number):Shape {
  const fill=kind==='decision'?colors[2]:kind==='terminator'?colors[1]:kind==='note'?'#fff6c9':colors[0]
  const n:Shape={id:id(),x,y,w:136,h:kind==='decision'?86:58,text:names[kind],kind,
    style:{fill,stroke:kind==='decision'?'#ba8124':kind==='terminator'?'#279079':'#547dcd'}}
  if(container(n))Object.assign(n,{w:kind==='lane'?690:380,h:kind==='lane'?176:390,style:{fill:'#f6f9ff',stroke:'#91a7cb',bold:true}})
  if(kind==='code')Object.assign(n,{w:268,h:120,text:'// 代码块',style:{fill:'#182843',color:'#e3edff',font:'monospace',align:'left'}})
  if(kind==='class')Object.assign(n,{w:208,h:138,attributes:'- id: String',methods:'+ save(): void',style:{fill:'#f3f7ff',stroke:'#547dcd'}})
  if(kind==='actor')Object.assign(n,{w:98,h:112})
  if(kind==='lifeline')Object.assign(n,{w:132,h:354})
  if(kind==='initial'||kind==='final')Object.assign(n,{w:30,h:30,text:''})
  if(kind==='button')Object.assign(n,{h:40,style:{fill:'#315ac7',stroke:'#315ac7',color:'#ffffff',bold:true}})
  if(kind==='input'||kind==='list')Object.assign(n,{w:244,h:kind==='input'?40:110,style:{align:'left',fill:'#ffffff',stroke:'#bac6de'}})
  if(kind==='subdiagram')Object.assign(n,{w:265,h:172})
  return n
}
export const hex=(c:unknown,def:string)=>typeof c==='string'&&/^(?:#[\da-f]{6}(?:[\da-f]{2})?|transparent)$/i.test(c)?c:def
export const layers=(page:Page):Layer[]=>page.layers??[{id:'base',name:'默认图层'}]
export const layerId=(page:Page,item:Item)=>item.layer??layers(page)[0].id
export const locked=(page:Page,item:Item)=>!!(item.locked||layers(page).some(l=>l.id===layerId(page,item)&&l.locked))
export function visible(page:Page):Page{
  const hidden=new Set(layers(page).filter(l=>l.hidden).map(l=>l.id))
  const excluded=new Set<string>()
  const children=new Map<string,string[]>()
  for(const e of page.edges)if(e.relation==='tree'){
    if(!children.has(e.from.node))children.set(e.from.node,[])
    children.get(e.from.node)!.push(e.to.node)
  }
  const queue=page.nodes.filter(n=>n.collapsed).map(n=>n.id)
  for(const key of queue)for(const child of children.get(key)??[]){
    if(!excluded.has(child)){excluded.add(child);queue.push(child)}
  }
  const shown=(o:Item)=>!hidden.has(layerId(page,o))
  const project=<T extends Item>(o:T)=>locked(page,o)&&!o.locked?{...o,locked:true}:o
  const nodes=page.nodes.filter(n=>shown(n)&&!excluded.has(n.id)).map(project)
  const ids=new Set(nodes.map(n=>n.id))
  return {...page,nodes,edges:page.edges.filter(e=>shown(e)&&[e.from,e.to].every(p=>!p.node||ids.has(p.node))).map(project)}
}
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
    if(page.layers&&(!Array.isArray(page.layers)||!page.layers.length||new Set(page.layers.map(l=>l.id)).size!==page.layers.length||
      page.layers.some(l=>!l.id||typeof l.id!=='string'||typeof l.name!=='string')))throw Error('图层结构错误')
    if(page.size&&![page.size.w,page.size.h].every(v=>Number.isFinite(v)&&v>0&&v<=1e7))throw Error('页面尺寸无效')
    if([page.watermark,page.type].some(v=>v!==undefined&&typeof v!=='string'))throw Error('页面属性无效')
    if(page.nodes.length>3000||page.edges.length>6000)throw Error('单页超过 3,000 个节点或 6,000 条连线')
    const ids=new Set<string>()
    for(const a of [...page.nodes,...page.edges]){
      if(!a||!a.id||typeof a.id!=='string'||ids.has(a.id)||
        (a.text!==undefined&&typeof a.text!=='string')||
        (a.style!==undefined&&(!a.style||typeof a.style!=='object')))throw Error('对象标识重复或属性错误')
      ids.add(a.id)
      if(a.layer!==undefined&&!layers(page).some(l=>l.id===a.layer))throw Error('图层不存在')
    }
    const nodes=new Set(page.nodes.map(n=>n.id))
    for(const n of page.nodes){
      if(!point(n)||!Number.isFinite(n.w)||!Number.isFinite(n.h)||n.w<=0||n.h<=0||Math.max(n.w,n.h)>1e7||
          typeof n.kind!=='string')throw Error('图形尺寸或坐标无效')
      if([n.src,n.owner,n.lane,n.attributes,n.methods,n.component,n.target].some(v=>v!==undefined&&typeof v!=='string')||
        (n.manual&&!point(n.manual))||(n.states&&Object.values(n.states).some(v=>typeof v!=='string')))throw Error('图形属性无效')
      if(n.image!==undefined&&(typeof n.image!=='string'||!/^data:image\/(png|jpeg|webp|gif);base64,[a-zA-Z0-9+/]+=*$/.test(n.image)))throw Error('图形只支持内嵌的本地位图')
    }
    for(const e of page.edges){
      if([e.from,e.to].some(p=>!p||!(p.node===''&&p.point&&point(p.point)||nodes.has(p.node))||!ports.includes(p.port)))throw Error('找不到连线端点')
      if([e.event,e.guard,e.multiplicityFrom,e.multiplicityTo,e.relation].some(v=>v!==undefined&&typeof v!=='string')||
        (e.level!==undefined&&(!Number.isFinite(e.level)||Math.abs(e.level)>1e7)))throw Error('连线属性无效')
      if(e.points!==undefined&&(!Array.isArray(e.points)||!e.points.every(point)))throw Error('折点坐标无效')
    }
  }
  return doc
}
export function anchor(n:Box,port:Port):Point {
  return {x:n.x+n.w*(port==='left'?0:port==='right'?1:.5),y:n.y+n.h*(port==='top'?0:port==='bottom'?1:.5)}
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
  const solve=pageRouter(new Map(page.nodes.map(n=>[n.id,n])))
  const boxes:Box[]=page.nodes.filter(n=>!selection||selection.includes(n.id))
  for(const e of page.edges)if(!selection||selection.includes(e.id)){
    for(const p of solve(e).path)boxes.push({...p,w:0,h:0})
  }
  if(!boxes.length)return {x:0,y:0,w:800,h:500}
  let x=Infinity,y=Infinity,right=-Infinity,bottom=-Infinity
  for(const b of boxes){
    x=Math.min(x,b.x);y=Math.min(y,b.y);right=Math.max(right,b.x+b.w);bottom=Math.max(bottom,b.y+b.h)
  }
  return {x:x-32,y:y-32,w:Math.ceil(right-x+64),h:Math.ceil(bottom-y+64)}
}
export function remove(page:Page,selection:string[]):Page {
  let nodes=page.nodes.filter(n=>locked(page,n)||!selection.includes(n.id))
  const ids=new Set(nodes.map(n=>n.id))
  nodes=nodes.map(n=>n.lane&&!ids.has(n.lane)?{...n,lane:undefined}:n)
  return {...page,nodes,edges:page.edges.filter(e=>(locked(page,e)||!selection.includes(e.id))&&(!e.from.node||ids.has(e.from.node))&&(!e.to.node||ids.has(e.to.node)))}
}
export function duplicate(page:Page,selection:string[],offset=24){
  const selected=page.nodes.filter(n=>selection.includes(n.id))
  const ids=new Map(selected.map(n=>[n.id,id()]))
  const groups=new Map(selected.filter(n=>n.group).map(n=>[n.group,id()]))
  const shift=(p:Point)=>({x:p.x+offset,y:p.y+offset})
  const nodes=selected.map(n=>({...n,...shift(n),id:ids.get(n.id)!,group:groups.get(n.group),
    manual:n.manual&&shift(n.manual),lane:n.lane&&ids.get(n.lane)}))
  const end=(a:End)=>({...a,node:ids.get(a.node)!})
  const edges=page.edges.filter(e=>ids.has(e.from.node)&&ids.has(e.to.node)).map(e=>({
    ...e,id:id(),from:end(e.from),to:end(e.to),points:e.points?.map(shift),level:e.level===undefined?undefined:e.level+offset,
  }))
  return {nodes,edges}
}
