import {useEffect,useLayoutEffect,useMemo,useRef,useState,type PointerEvent as ReactPointer} from 'react'
import {Bold,Italic,Underline,Undo2,Redo2,Paintbrush,Trash2,ImagePlus,ZoomIn,ZoomOut,Maximize,PanelLeft,PanelRight,Plus,ChevronDown,Search,Link2,LockKeyhole} from 'lucide-react'
import {parseDiagram,duplicate,remove,route,ports,anchor,names,colors,clamp,create,bounds,inBox,rect,hex,id,
  type Page,type Diagram,type Shape,type Edge,type Style,type Item,type Point,type End,type Port} from '../../../../packages/diagram/src'
import type {EditorProps} from '../adapter'
import {Glyph,Line,serialize,png} from './Drawing'
import './diagram.css'

type Camera=Point & {z:number}
type Gesture={kind:'pan'|'menu'|'move'|'size'|'link'|'box',start:Point,cam:Camera,p:Point,now:Point,
  selected:string[],key?:string,from?:End,edge?:Edge,side?:'from'|'to',moved?:boolean,draft?:Page}
type Menu=[string,()=>void,boolean?]
let clip:ReturnType<typeof duplicate>|undefined
const zoomLabel=(cam:Camera)=>Math.round(cam.z*100)+'%'
const coord=(a:Point,cam:Camera)=>({x:(a.x-cam.x)/cam.z,y:(a.y-cam.y)/cam.z})
const pixel=(e:{clientX:number,clientY:number})=>({x:e.clientX,y:e.clientY})
const drawOrder=(items:Item[],ids:string[])=>items.filter(a=>ids.includes(a.id))
const historyStep=(redo=false)=>window.dispatchEvent(new CustomEvent('xb-history',{detail:redo}))
function parse(text:string){
  try{return {doc:parseDiagram(text)}}catch(e){return {error:e instanceof SyntaxError?'图形源码语法错误':(e as Error).message}}
}

export default function DiagramPanel(props:EditorProps){
  const [pending,setPending]=useState<{text:string,generation:number}>()
  const text=pending && pending.generation===props.tab.generation && props.input.current?.value===pending.text ? pending.text : props.text
  useLayoutEffect(()=>{
    if(pending && (pending.text===props.text||props.input.current?.value!==pending.text))setPending(undefined)
  },[props.text,props.tab.generation])
  function change(next:string){
    props.change(next)
    if(props.input.current?.value===next)setPending({text:next,generation:props.tab.generation})
  }
  const result=useMemo(()=>parse(text),[text])
  const [raw,setRaw]=useState(false)
  useEffect(()=>{
    if(!props.active)return
    const show=()=>setRaw(true)
    window.addEventListener('xb-source',show)
    return ()=>window.removeEventListener('xb-source',show)
  },[props.active])
  const source=raw||!result.doc
  return <div className="dg">
    {source?<div className="dg-bar">
      <button disabled={!result.doc} onClick={()=>setRaw(false)}>返回画布</button>
      <span>{result.error?result.error+'，已暂停画布编辑。请检查源码。':'图形源码'}</span>
    </div>:<Canvas {...props} text={text} change={change} doc={result.doc!} onRaw={()=>setRaw(true)}/>}
    <div className="dg-source" hidden={!source}>{props.source}</div>
  </div>
}

function Canvas(props:EditorProps & {doc:Diagram,onRaw:()=>void}){
  const {doc,tab,active,change}=props
  const [index,pageTo]=useState(0)
  const current=Math.min(doc.pages.length-1,index)
  const base=doc.pages[current]
  const [gesture,drag]=useState<Gesture>()
  const page=gesture?.draft??base
  const [selected,select]=useState<string[]>([])
  const nodes=new Map(page.nodes.map(n=>[n.id,n]))
  const items=[...page.nodes,...page.edges]
  const selection=drawOrder(items,selected)
  const one=selection.length===1?selection[0]:undefined
  const canEdit=selection.some(o=>!o.locked)
  const shape=one&&nodes.get(one.id)
  const [cam,move]=useState<Camera>({x:0,y:0,z:1})
  const [menu,popup]=useState('')
  const [context,contextAt]=useState<Point>()
  const [preview,showPreview]=useState(false)
  const [grid,setGrid]=useState(true)
  const [left,setLeft]=useState<boolean>(),[right,setRight]=useState<boolean>()
  const [wide,measure]=useState(1200)
  const [query,search]=useState('')
  const [message,notify]=useState('')
  const [editing,edit]=useState<string>()
  const [brush,paint]=useState<{style:Style,repeat:boolean}>()
  const [downsize,reduce]=useState<{selectedOnly:boolean}>()
  const svg=useRef<SVGSVGElement>(null),ink=useRef<SVGGElement>(null)
  const space=useRef(false)
  const root=useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{
    const observer=new ResizeObserver(([e])=>{if(e.contentRect.width)measure(e.contentRect.width)})
    observer.observe(root.current!)
    return ()=>observer.disconnect()
  },[])
  const library=left??wide>=740
  const properties=right??wide>=950
  const valid=()=>props.input.current?.value===props.text&&props.input.current?.dataset.testid==='content'
  function save(d:Diagram){
    if(!valid()){notify('文档已变化，请重试');return}
    const next=JSON.stringify(d,null,2)
    if(new TextEncoder().encode(next).length>8388608){notify('图形超过 8 MiB，操作已取消');return}
    change(next)
  }
  function commit(next:Page){save({...doc,pages:doc.pages.map((p,i)=>i===current?next:p)})}
  function apply(ids:string[],fn:(o:Item)=>Item,allowLocked=false){
    function update<T extends Item>(o:T){return ids.includes(o.id)&&(allowLocked||!o.locked)?{...o,...fn(o)}:o}
    commit({...base,nodes:base.nodes.map(update),edges:base.edges.map(update)})
  }
  function style(delta:Style,ids=selected){
    apply(ids,o=>({...o,style:{...o.style,...delta}}))
  }
  function value<K extends keyof Style>(key:K):Style[K]|"mixed-value"{
    const v=selection[0]?.style?.[key]
    return selection.some(n=>n.style?.[key]!==v)?'mixed-value':v
  }
  function field(k:string,v:unknown){apply(selected,n=>({...n,[k]:v}))}
  function local(p:Point){
    const r=svg.current!.getBoundingClientRect()
    return {x:p.x-r.left,y:p.y-r.top}
  }
  function zoom(factor:number,p?:Point){
    const r=svg.current!.getBoundingClientRect()
    const at=p??{x:r.width/2,y:r.height/2}
    const pos=coord(at,cam),z=clamp(cam.z*factor,.1,4)
    move({x:at.x-pos.x*z,y:at.y-pos.y*z,z})
  }
  function fit(){
    if(!svg.current)return
    const r=svg.current.getBoundingClientRect()
    const b=bounds(base),z=base.nodes.length?clamp(Math.min(r.width/b.w,r.height/b.h),.1,1.5):1
    move({x:r.width/2-(b.x+b.w/2)*z,y:r.height/2-(b.y+b.h/2)*z,z})
  }
  useEffect(()=>{if(active)fit()},[current,tab.generation])
  useEffect(()=>{
    if(!active){drag(undefined);popup('');contextAt(undefined);space.current=false}
  },[active])
  function add(kind:string,at?:Point,image?:string){
    if(!Object.hasOwn(names,kind)||!svg.current||!valid())return
    const r=svg.current.getBoundingClientRect()
    const cols=Math.max(1,Math.floor((r.width/cam.z-40)/180))
    const p=at??coord({x:106+base.nodes.length%cols*180*cam.z,y:94+Math.floor(base.nodes.length/cols)*114*cam.z},cam)
    const n=create(kind,0,0)
    if(image){n.image=image;n.text='';n.w=180;n.h=120}
    n.x=Math.round(p.x-n.w/2);n.y=Math.round(p.y-n.h/2)
    commit({...base,nodes:[...base.nodes,n]});select([n.id])
    if(wide<740)setLeft(undefined)
  }
  async function image(){
    const result=await props.image('embed')
    if(result)add('image',undefined,result.src)
  }
  function connect(){
    const ids=selected.filter(k=>nodes.has(k))
    if(ids.length!==2){notify('按住 Shift 选中两个图形，或从蓝色端口拖到另一个图形');return}
    line({node:ids[0],port:'right'},{node:ids[1],port:'left'})
  }
  function line(from:End,to:End){
    const edge:Edge={id:id(),from,to,route:'orthogonal',points:[]}
    commit({...base,edges:[...base.edges,edge]});select([edge.id])
  }
  function erase(){if(canEdit){commit(remove(base,selected));select([])}}
  function copy(){clip=duplicate(base,selected);notify('已复制 '+clip.nodes.length+' 个图形，可在其他页面粘贴')}
  function paste(){
    if(!clip?.nodes.length)return
    const {nodes,edges}=clip
    commit({...base,nodes:[...base.nodes,...nodes],edges:[...base.edges,...edges]})
    select(nodes.map(n=>n.id))
    clip=duplicate({...base,nodes,edges},nodes.map(n=>n.id))
  }
  function switchPage(i:number){select([]);pageTo(i);edit(undefined);drag(undefined)}
  function addPage(){
    const p:Page={id:id(),name:'页面 '+(doc.pages.length+1),nodes:[],edges:[]}
    save({...doc,pages:[...doc.pages,p]})
    switchPage(doc.pages.length)
  }
  function order(front:boolean){
    const moved=base.nodes.filter(n=>selected.includes(n.id)&&!n.locked),kept=base.nodes.filter(n=>!moved.includes(n))
    commit({...base,nodes:front?[...kept,...moved]:[...moved,...kept]})
  }
  async function output(ext:'svg'|'png',selectedOnly=false,small=false){
    if(!ink.current)return
    const ids=selectedOnly?[...selected,...base.edges.filter(e=>selected.includes(e.from.node)&&selected.includes(e.to.node)).map(e=>e.id)]:undefined
    const {svg,w,h}=serialize(ink.current,page,ids)
    try{
      const data=ext==='svg'?svg:await png(svg,w,h,small)
      if(!data){reduce({selectedOnly});return}
      if(await props.exportFile(ext,data))notify('已导出 '+ext.toUpperCase())
    }catch{notify('图片渲染失败，请缩小范围或导出 SVG')}
  }
  useEffect(()=>{
    if(!message)return
    const timer=setTimeout(()=>notify(''),4500)
    return ()=>clearTimeout(timer)
  },[message])
  function cancel(){
    if(gesture)move(gesture.cam)
    drag(undefined);space.current=false;reduce(undefined);popup('');contextAt(undefined);paint(undefined);notify('');showPreview(false)
  }
  useLayoutEffect(()=>{
    if(!active)return
    const key=(e:KeyboardEvent)=>{
      if(e.isComposing||e.defaultPrevented||document.querySelector('dialog[open]'))return
      if(e.key==='Escape'){cancel();return}
      if((e.target as HTMLElement)?.closest('input,textarea,select,[contenteditable=true],.ws-side'))return
      if(e.code==='Space'){space.current=true;e.preventDefault();return}
      if(preview)return
      const k=e.key.toLowerCase()
      if(e.ctrlKey||e.metaKey){
        if(k==='a')select(items.map(o=>o.id))
        else if(k==='c')copy()
        else if(k==='v')paste()
        else if(k==='x'){copy();erase()}
        else if(k==='z'||k==='y')historyStep(e.shiftKey||k==='y')
        else return
      }else if(k==='delete'||k==='backspace')erase()
      else if(k==='enter'&&one&&!one.locked)edit(one.id)
      else return
      e.preventDefault()
    }
    const up=(e:KeyboardEvent)=>{if(e.code==='Space')space.current=false}
    const outside=(e:PointerEvent)=>{if(!(e.target as HTMLElement).closest('.dg-menu,.dg-popup')){popup('');contextAt(undefined)}}
    window.addEventListener('keydown',key)
    window.addEventListener('keyup',up)
    window.addEventListener('pointerdown',outside)
    return ()=>{window.removeEventListener('keydown',key);window.removeEventListener('keyup',up);window.removeEventListener('pointerdown',outside)}
  })
  function target(el:Element|null){
    const t=el?.closest<SVGElement>('[data-node],[data-edge],[data-handle]')?.dataset
    return {key:t?.node??t?.edge??t?.handle,port:t?.port as Port,side:t?.side as 'from'|'to',size:t?.size}
  }
  function down(e:ReactPointer<SVGSVGElement>){
    if(!e.isPrimary)return
    e.preventDefault();svg.current!.focus()
    const start=pixel(e),p=coord(local(start),cam)
    const {key,port,side,size}=target(e.target as Element)
    if(wide<950)setRight(undefined)
    if(wide<740)setLeft(undefined)
    const state:Gesture={kind:'box',start,p,now:p,cam,key,selected}
    if(e.button===2)state.kind='menu'
    else if(e.button===1||space.current||preview)state.kind='pan'
    else if(key){
      const n=nodes.get(key)
      if(brush&&!port){style(brush.style,[key]);if(!brush.repeat)paint(undefined);return}
      const group=n?.group?page.nodes.filter(a=>a.group===n.group).map(a=>a.id):[key]
      if(e.shiftKey){
        select(selected.includes(key)?selected.filter(k=>!group.includes(k)):[...new Set([...selected,...group])]);return
      }
      state.selected=selected.includes(key)?selected:group
      if(port||side){
        state.kind='link'
        if(side){
          const edge=base.edges.find(a=>a.id===key)!
          state.edge=edge;state.side=side;state.from=edge[side==='from'?'to':'from']
        }else state.from={node:key,port}
      }else state.kind=size?'size':'move'
      select(state.selected)
    }else if(!e.shiftKey)select([])
    e.currentTarget.setPointerCapture(e.pointerId)
    drag(state)
  }
  function update(e:ReactPointer<SVGSVGElement>){
    if(!gesture)return
    const q=pixel(e),g={...gesture}
    const dx=q.x-g.start.x,dy=q.y-g.start.y
    if(!g.moved&&Math.hypot(dx,dy)<(g.kind==='menu'?5:2))return
    g.moved=true
    if(g.kind==='menu'||g.kind==='pan'){
      move({...g.cam,x:g.cam.x+dx,y:g.cam.y+dy})
    }else{
      g.now=coord(local(q),g.cam)
      if(g.kind==='move'||g.kind==='size'){
        const snap=(v:number)=>e.altKey||!grid?Math.round(v):Math.round(v/8)*8
        const ref=base.nodes.find(n=>n.id===g.key)
        if(ref&&!ref.locked){
          const x=snap(ref.x+dx/cam.z)-ref.x,y=snap(ref.y+dy/cam.z)-ref.y
          g.draft={...base,nodes:base.nodes.map(n=>n.locked||!g.selected.includes(n.id)?n:
            g.kind==='move'?{...n,x:n.x+x,y:n.y+y}:n===ref?{...n,w:Math.max(20,snap(n.w+dx/cam.z)),h:Math.max(20,snap(n.h+dy/cam.z))}:n)}
        }
      }
    }
    drag(g)
  }
  function up(e:ReactPointer<SVGSVGElement>){
    const g=gesture
    if(!g)return
    drag(undefined)
    const q=pixel(e),end=coord(local(q),g.cam)
    if(g.kind==='menu'&&!g.moved&&!preview){
      if(g.key&&!selected.includes(g.key))select([g.key])
      const r=root.current!.getBoundingClientRect()
      contextAt({x:clamp(q.x-r.x,0,r.width-165),y:clamp(q.y-r.y,0,r.height-236)})
    }else if(g.draft)commit(g.draft)
    else if(g.kind==='box'&&g.moved){
      select([...new Set([...(e.shiftKey?selected:[]),...page.nodes.filter(n=>inBox(n,g.p,end)).map(n=>n.id)])])
    }else if(g.kind==='link'&&g.from){
      const {key,port}=target(document.elementFromPoint(q.x,q.y))
      const n=key&&nodes.get(key)
      if(!n||n.id===g.from.node){notify('请将端点拖至其他图形');return}
      const distance=(p:Point)=>Math.hypot(p.x-end.x,p.y-end.y)
      const to={node:n.id,port:port??[...ports].sort((a,b)=>distance(anchor(n,a))-distance(anchor(n,b)))[0]}
      if(g.edge&&g.side)apply([g.edge.id],o=>({...o,[g.side!]:to}))
      else line(g.from,to)
    }
  }
  const copyStyle=(repeat=false)=>{if(one)paint({style:{...one.style},repeat})}
  const commands:Record<string,Menu[]>={
    文件:[['新建图形',()=>window.desktop.newText('diagram')],['预览',()=>showPreview(true)],['保存',()=>window.desktop.save(false)],
      ['导出 SVG',()=>output('svg')],['导出 PNG',()=>output('png')],['导出选区 SVG',()=>output('svg',true),!selection.length],
      ['导出选区 PNG',()=>output('png',true),!selection.length],['关闭',()=>window.desktop.close(tab.id)]],
    编辑:[['撤销',()=>historyStep()],['重做',()=>historyStep(true)],['复制',copy,!shape&&!selection.length],['粘贴',paste,!clip],
      ['格式刷',()=>copyStyle(),!one],['连续格式刷',()=>copyStyle(true),!one],['删除',erase,!canEdit]],
    选择:[['全选',()=>select(items.map(o=>o.id))],['所有图形',()=>select(base.nodes.map(n=>n.id))],
      ['所有连线',()=>select(base.edges.map(o=>o.id))],['所有图片',()=>select(base.nodes.filter(n=>n.kind==='image').map(n=>n.id))],['取消选择',()=>select([])]],
    插入:[['文本',()=>add('text')],['图片',image],['代码块',()=>add('code')],['连接所选图形',connect],['添加页面',addPage]],
    画布:[['适应内容',fit],[grid?'隐藏网格':'显示网格',()=>setGrid(!grid)],['恢复 100%',()=>zoom(1/cam.z)],['显示源码',props.onRaw]],
    排列:[['置于顶层',()=>order(true),!canEdit],['置于底层',()=>order(false),!canEdit],
      ['组合',()=>field('group',id()),selection.filter(o=>nodes.has(o.id)&&!o.locked).length<2],['取消组合',()=>field('group',undefined),!canEdit],
      ['锁定',()=>field('locked',true),!canEdit],['解锁',()=>apply(selected,o=>({...o,locked:false}),true),!selection.some(o=>o.locked)]],
  }
  const list=(options:Menu[])=>options.map(([title,run,disabled])=>
    <button key={title} disabled={disabled} onClick={()=>{popup('');contextAt(undefined);run()}}>{title}</button>)
  const toggle=(k:'bold'|'italic'|'underline',title:string,Icon:typeof Bold)=><button aria-label={title} title={title}
    aria-pressed={value(k)==='mixed-value'?'mixed':!!value(k)} disabled={!canEdit} onClick={()=>style({[k]:value(k)!==true})}><Icon size={16}/></button>
  const color=(k:'stroke'|'color'|'fill',label:string,def:string)=><label title={label}>{label}
    <input type="color" aria-label={label} disabled={!canEdit} value={hex(value(k),def)} onChange={e=>style({[k]:e.target.value})}/>
    {value(k)==='mixed-value'?'多种值':''}</label>
  const filtered=Object.keys(names).filter(k=>k!=='image'&&(names[k].includes(query)||k.includes(query.toLowerCase())))
  const first=gesture?.from?nodes.get(gesture.from.node):null
  const editItem=items.find(o=>o.id===editing)
  const editNode=editing&&nodes.get(editing)
  const editPos=editNode?{x:editNode.x+editNode.w/2,y:editNode.y+editNode.h/2}:undefined
  return <div className="dg-app" ref={root}>
    {!preview?<><div className="dg-bar">
      <button title="图形库" aria-label="图形库" aria-pressed={library} onClick={()=>setLeft(!library)}><PanelLeft size={16}/></button>
      {Object.entries(commands).map(([name,options])=><div key={name} className="dg-menu">
        <button aria-expanded={menu===name} onClick={()=>popup(menu===name?'':name)}>{name}<ChevronDown size={12}/></button>
        {menu===name&&<div className="dg-popup">{list(options)}</div>}
      </div>)}
      <span className="dg-spacer"/>
      <button data-testid="diagram-source" onClick={props.onRaw}>源码</button>
      <button onClick={()=>showPreview(true)}>预览</button>
      <button title="属性" aria-label="属性" aria-pressed={properties} onClick={()=>setRight(!properties)}><PanelRight size={16}/></button>
    </div>
    <div className="dg-bar dg-tools">
      <button title="撤销" onClick={()=>historyStep()}><Undo2 size={16}/></button>
      <button title="重做" onClick={()=>historyStep(true)}><Redo2 size={16}/></button>
      <i/>
      <button title="连接所选图形" onClick={connect}><Link2 size={16}/></button>
      <button title="插入图片" onClick={image}><ImagePlus size={16}/></button>
      <button title="格式刷，双击连续使用" aria-pressed={!!brush} disabled={!one} onClick={()=>copyStyle()} onDoubleClick={()=>copyStyle(true)}><Paintbrush size={16}/></button>
      <i/>
      <select aria-label="字号" disabled={!canEdit} value={value('size')??14} onChange={e=>style({size:Number(e.target.value)})}>
        {value('size')==='mixed-value'&&<option value="mixed-value">多种值</option>}
        {[10,12,14,16,18,20,24,28,32,36,42,48].map(n=><option key={n}>{n}</option>)}
      </select>
      {toggle('bold','加粗',Bold)}{toggle('italic','斜体',Italic)}{toggle('underline','下划线',Underline)}
      {color('color','字色','#203151')}{color('fill','填充','#e7efff')}{color('stroke','边线','#547dcd')}
      <i/><button title="删除" disabled={!canEdit} onClick={erase}><Trash2 size={16}/></button>
    </div></>:<div className="dg-bar">预览<span className="dg-spacer"/><button onClick={()=>showPreview(false)}>退出预览</button></div>}
    <div className="dg-body">
      {!preview&&library&&<aside className="dg-library">
        <label><Search size={15}/><input type="search" aria-label="搜索图形" placeholder="搜索图形" value={query}
          onChange={e=>search(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing&&filtered[0])add(filtered[0])}}/></label>
        <h3>常用图形</h3>
        <div>{filtered.map(k=><button key={k} data-shape={k} draggable onDragStart={e=>e.dataTransfer.setData('application/x-xb-kind',k)}
          onClick={()=>add(k)}>
          <svg width="46" height="29" viewBox="-5 -5 146 95"><Glyph n={{...create(k,0,12),h:64,text:k==='text'?'T':k==='code'?'</>':'',style:{fill:'#f2f6fc',stroke:'#546989',width:4,size:48}}}/></svg>{names[k]}
        </button>)}</div>
        {!filtered.length&&<p>未找到图形</p>}
        <p>从端口拖出连线<br/>按住空格移动画布</p>
      </aside>}
      <div className="dg-viewport">
        <svg ref={svg} className={'dg-surface'+(!preview&&grid?' dg-grid':'')} tabIndex={0} aria-label="图形画布" data-testid="canvas" data-zoom={cam.z}
          style={{backgroundColor:hex(page.background,'#ffffff'),backgroundPosition:cam.x+'px '+cam.y+'px',backgroundSize:Math.max(6,16*cam.z)+'px '+Math.max(6,16*cam.z)+'px'}}
          onWheel={e=>{if(e.ctrlKey||e.metaKey)zoom(e.deltaY<0?1.1:1/1.1,local(pixel(e)));else move({...cam,x:cam.x-e.deltaX,y:cam.y-e.deltaY})}}
          onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(!preview)add(e.dataTransfer.getData('application/x-xb-kind'),coord(local(pixel(e)),cam))}}
          onContextMenu={e=>e.preventDefault()} onPointerDown={down} onPointerMove={update} onPointerUp={up} onPointerCancel={cancel}
          onDoubleClick={e=>{const {key}=target(document.elementFromPoint(e.clientX,e.clientY));if(key&&!preview&&!items.find(n=>n.id===key)?.locked)edit(key)}}>
          <g data-camera="" transform={'translate('+cam.x+' '+cam.y+') scale('+cam.z+')'}>
            <g ref={ink} data-ink="">
              {page.edges.map(edge=><Line key={edge.id} edge={edge} map={nodes}/>)}
              {page.nodes.map(n=><Glyph key={n.id} n={n}/>)}
            </g>
            {!preview&&<>
              {page.nodes.filter(n=>selected.includes(n.id)||gesture?.kind==='link').map(n=><g key={n.id}>
                <rect x={n.x-3} y={n.y-3} width={n.w+6} height={n.h+6} pointerEvents="none" fill="none" stroke={n.locked?'#ce8c19':'#315fea'} strokeWidth={1.5/cam.z}/>
                {!n.locked&&<rect x={n.x+n.w-4} y={n.y+n.h-4} width={9} height={9} fill="#315fea" stroke="white" data-handle={n.id} data-size="resize" cursor="nwse-resize"/>}
                {ports.map(p=><circle key={p} data-handle={n.id} data-port={p} cx={anchor(n,p).x} cy={anchor(n,p).y}
                  r={4.5/cam.z} stroke="#315fea" strokeWidth={1.5/cam.z} fill="white" cursor="crosshair"/>)}
              </g>)}
              {page.edges.filter(e=>selected.includes(e.id)&&!e.locked).map(e=>{
                const pts=route(e,nodes)
                return <g key={e.id}>{(['from','to'] as const).map((side,i)=>{
                  const p=i?pts.at(-1)!:pts[0]
                  return <circle key={side} cx={p.x} cy={p.y} r={6/cam.z} stroke="white" fill="#315fea" data-handle={e.id} data-side={side} cursor="crosshair"/>
                })}</g>
              })}
              {gesture?.kind==='box'&&gesture.moved&&<rect {...(()=>{const {x,y,w,h}=rect(gesture.p,gesture.now);return {x,y,width:w,height:h}})()} fill="#315fea20" stroke="#315fea" pointerEvents="none"/>}
              {first&&gesture?.from&&<line x1={anchor(first,gesture.from.port).x} y1={anchor(first,gesture.from.port).y} x2={gesture.now.x} y2={gesture.now.y} stroke="#315fea" strokeWidth={2} pointerEvents="none"/>}
            </>}
          </g>
        </svg>
        {editItem&&<input className="dg-inline" aria-label="编辑图形文字" autoFocus defaultValue={editItem.text}
          style={{left:editPos?editPos.x*cam.z+cam.x:'50%',top:editPos?editPos.y*cam.z+cam.y:'50%'}}
          onFocus={e=>e.currentTarget.select()} onBlur={e=>{if(editing&&e.target.value!==(editItem.text??''))apply([editing],o=>({...o,text:e.target.value}));edit(undefined)}}
          onKeyDown={e=>{if(e.nativeEvent.isComposing)return;if(e.key==='Enter')e.currentTarget.blur();if(e.key==='Escape'){e.currentTarget.value=editItem.text??'';e.currentTarget.blur()}}}/>}
        {(!base.nodes.length&&!preview)&&<span className="dg-hint">单击或拖入图形开始绘制</span>}
        {(message||brush)&&<button className="dg-message" onClick={cancel}>{brush?(brush.repeat?'连续格式刷 · Esc 结束':'选择目标应用样式'):message}　×</button>}
        <div className="dg-scale">
          <button title="缩小" onClick={()=>zoom(1/1.2)}><ZoomOut size={15}/></button>
          <button onClick={()=>zoom(1/cam.z)}>{zoomLabel(cam)}</button>
          <button title="放大" onClick={()=>zoom(1.2)}><ZoomIn size={15}/></button>
          <button title="适应内容" onClick={fit}><Maximize size={15}/></button>
        </div>
      </div>
      {!preview&&properties&&<aside className="dg-props">
        <h3>{one?(shape?(Object.hasOwn(names,shape.kind)?names[shape.kind]:'图形'):'连线'):selection.length?'已选 '+selection.length+' 项':'画布属性'} {one?.locked&&<LockKeyhole size={14}/>}</h3>
        {one&&<label>文字<input key={one.id+one.text} aria-label="文字" disabled={one.locked} defaultValue={one.text}
          onBlur={e=>{if(e.target.value!==one.text)field('text',e.target.value)}} onKeyDown={e=>{if(!e.nativeEvent.isComposing&&e.key==='Enter')e.currentTarget.blur()}}/></label>}
        {shape&&<div className="dg-geo">{(['x','y','w','h'] as const).map((k,i)=><label key={shape.id+k+shape[k]}>{['X','Y','宽','高'][i]}
          <input type="number" defaultValue={shape[k]} disabled={shape.locked} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}} onBlur={e=>{
            const n=e.target.valueAsNumber
            if(!Number.isFinite(n)||n>(1e7)||n<(i<2?-1e7:1)){e.target.value=String(shape[k]);return}
            if(n!==shape[k])field(k,n)
          }}/></label>)}</div>}
        {selection.length?<><h3>样式</h3>
          <div className="dg-colors">{colors.map(c=><button key={c} title={c} style={{backgroundColor:c}} disabled={!canEdit}
            aria-pressed={value('fill')===c} onClick={()=>style({fill:c})}/>)}</div>
          <label>线宽<select disabled={!canEdit} value={value('width')??1.5} onChange={e=>style({width:Number(e.target.value)})}>
            <option disabled value="mixed-value">多种值</option>{[1,1.5,2,3,4,6].map(n=><option key={n}>{n}</option>)}</select></label>
          <label>线型<select disabled={!canEdit} value={value('dash')??'solid'} onChange={e=>style({dash:e.target.value})}>
            <option disabled value="mixed-value">多种值</option><option value="solid">实线</option><option value="dash">虚线</option><option value="dot">点线</option><option value="mixed">点划线</option></select></label>
          <label>对齐<select disabled={!canEdit} value={value('align')??'center'} onChange={e=>style({align:e.target.value})}>
            <option disabled value="mixed-value">多种值</option><option value="left">左对齐</option><option value="center">居中</option><option value="right">右对齐</option></select></label>
          {selection.some(o=>!nodes.has(o.id))&&<>
            <label>路径<select disabled={!canEdit} value={(one as Edge)?.route??'orthogonal'} onChange={e=>apply(base.edges.filter(o=>selected.includes(o.id)).map(o=>o.id),o=>({...o,route:e.target.value}))}>
              <option value="orthogonal">正交</option><option value="straight">直线</option></select></label>
            {(['start','end'] as const).map((k,i)=><label key={k}>{i?'终点箭头':'起点箭头'}
              <input type="checkbox" checked={value(k)===true||(i===1&&value(k)===undefined)} disabled={!canEdit} onChange={e=>style({[k]:e.target.checked})}/></label>)}
          </>}
          <button className="dg-wide" onClick={()=>apply(selected,o=>({...o,locked:!canEdit}),true)}>{canEdit?'锁定':'解锁'}</button>
        </>:<>
          <label>背景<input type="color" value={hex(page.background,'#ffffff')} onChange={e=>commit({...page,background:e.target.value})}/></label>
          <label>网格<input type="checkbox" checked={grid} onChange={()=>setGrid(!grid)}/></label>
          <h3>当前页面</h3><p>{base.nodes.length} 个图形　{base.edges.length} 条连线</p>
          <button className="dg-wide" onClick={()=>output('svg')}>导出 SVG</button>
          <button className="dg-wide" onClick={()=>output('png')}>导出 PNG</button>
        </>}
      </aside>}
    </div>
    {!preview&&<div className="dg-pages">
      {doc.pages.map((p,i)=><button key={p.id} aria-pressed={i===current} onClick={()=>switchPage(i)}>{p.name}</button>)}
      <button title="添加页面" onClick={addPage}><Plus size={15}/></button>
    </div>}
    {context&&<div className="dg-popup" data-testid="diagram-context" style={{left:context.x,top:context.y}}>
      {list([['复制',copy,!selection.length],['粘贴',paste,!clip],['删除',erase,!canEdit],['适应内容',fit],['添加页面',addPage]])}
    </div>}
    {downsize&&<div className="dg-reduce" role="alert">
      图片超过 8192 像素边长或 1600 万像素
      <button onClick={()=>{output('png',downsize.selectedOnly,true);reduce(undefined)}}>缩小后导出</button>
      <button onClick={()=>{output('svg',downsize.selectedOnly);reduce(undefined)}}>改用 SVG</button>
      <button onClick={()=>reduce(undefined)}>取消</button>
    </div>}
  </div>
}
