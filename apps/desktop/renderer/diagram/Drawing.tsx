import {memo} from 'react'
import {createRoot} from 'react-dom/client'
import {flushSync} from 'react-dom'
import {clamp,hex,pageRouter,bounds,visible,container,linePath,type Page,type Shape,type Edge,type Item,type Point} from '../../../../packages/diagram/src'

function styleOf(item:Item){
  const s=item.style??{}
  const dash=s.dash==='dash'?'9 5':s.dash==='dot'?'2 4':s.dash==='mixed'?'9 4 2 4':undefined
  return {stroke:hex(s.stroke,'#587095'),strokeWidth:clamp(Number(s.width)||1.5,.5,16),strokeDasharray:dash,fill:hex(s.fill,'#edf3ff')}
}


function Label({item,x,y,w,h=0}:{item:Item,x:number,y:number,w:number,h?:number}){
  if(!item.text)return null
  const s=item.style??{},size=clamp(Number(s.size)||14,6,120)
  const lines=item.text.split('\n'),leading=clamp(Number(s.leading)||1.32,.75,4)
  const left=s.align==='left',right=s.align==='right',vertical=s.direction==='vertical'
  const dy=(s.vertical==='top'?-1:s.vertical==='bottom'?1:0)*Math.max(0,(h-size*leading*lines.length)/2-6)
  return <text textAnchor={left?'start':right?'end':'middle'} fontSize={size} fontWeight={s.bold?700:400} fontStyle={s.italic?'italic':'normal'}
    fontFamily={['serif','monospace','Arial','Microsoft YaHei','SimSun'].includes(s.font??'')?s.font:'Segoe UI, Microsoft YaHei, sans-serif'}
    writingMode={vertical?'vertical-rl':undefined} xmlSpace="preserve" textDecoration={s.underline?'underline':'none'} fill={hex(s.color,'#203151')}>
    {lines.map((line,i)=><tspan key={i} x={x+(vertical?(i-(lines.length-1)/2)*size*leading:left?-w/2+9:right?w/2-9:0)}
      y={y+dy+(vertical?0:(i-(lines.length-1)/2)*size*leading+size*.34)}>{line}</tspan>)}
  </text>
}
export function Glyph({n,reference}:{n:Shape,reference?:Page}){
  const {w,h,kind}=n
  const style=styleOf(n)
  const x=w/2,y=h/2
  const shape=()=>{
    switch(kind){
      case 'actor':return <>
        <rect width={w} height={h} fill="transparent"/>
        <circle {...style} cx={x} cy={h*.14} r={h*.12}/>
        <path {...style} fill="none" d={`M${x} ${h*.26}V${h*.55}L${w*.28} ${h*.78} M${x} ${h*.55}L${w*.72} ${h*.78}M${w*.22} ${h*.38}H${w*.78}`}/>
      </>
      case 'class':return <>
        <rect {...style} width={w} height={h}/>
        <path d={`M0 ${h*.27}H${w} M0 ${h*.64}H${w}`} stroke={style.stroke}/>
        {[n.attributes,n.methods].map((text,i)=><Label key={i} item={{...n,text,style:{...n.style,align:'left',size:12}}} x={x} y={h*(.455+i*.37)} w={w}/>)}
      </>
      case 'lifeline':return <>
        <rect fill="transparent" width={w} height={h}/>
        <rect {...style} width={w} height={Math.min(h,44)} rx={5}/>
        <path stroke={style.stroke} strokeWidth={style.strokeWidth} strokeDasharray="6 5" d={`M${x} 44V${h}`}/>
      </>
      case 'initial':
      case 'final':return <>
        {kind==='final'&&<ellipse {...style} cx={x} cy={y} rx={x} ry={y}/>}
        <ellipse fill={style.stroke} cx={x} cy={y} rx={x*(kind==='final'?.68:1)} ry={y*(kind==='final'?.68:1)}/>
      </>
      case 'lane':
      case 'boundary':
      case 'frame':return <>
        <rect {...style} width={w} height={h} rx={kind==='frame'?10:0}/>
        <path d={'M0 34H'+w} stroke={style.stroke}/>
      </>
      case 'list':return <>
        <rect {...style} width={w} height={h} rx={6}/>
        <path stroke={style.stroke} d={`M${w-36} ${y-6}h20m-20 6h20m-20 6h20`}/>
      </>
      case 'subdiagram':{
        const view=reference&&bounds(visible(reference))
        return <>
          <rect {...style} width={w} height={h} rx={6}/>
          {reference&&view&&<svg x={4} y={30} width={Math.max(1,w-8)} height={Math.max(1,h-34)} pointerEvents="none"
            viewBox={[view.x,view.y,view.w,view.h].join(' ')}><Ink page={reference}/></svg>}
        </>
      }
      case 'topic':
      case 'usecase':
      case 'ellipse':return <ellipse {...style} cx={w/2} cy={h/2} rx={w/2} ry={h/2}/>
      case 'decision':return <polygon {...style} points={w/2+',0 '+w+','+h/2+' '+w/2+','+h+' 0,'+h/2}/>
      case 'data':return <polygon {...style} points={w*.14+',0 '+w+',0 '+w*.86+','+h+' 0,'+h}/>
      case 'document':return <path {...style} d={`M0 0H${w}V${h*.88}C${w*.6} ${h*.5} ${w*.35} ${h*1.23} 0 ${h*.88}Z`}/>
      case 'database':return <path {...style} d={`M0 ${h*.14}C0 ${-h*.04} ${w} ${-h*.04} ${w} ${h*.14}V${h*.86}C${w} ${h*1.04} 0 ${h*1.04} 0 ${h*.86}Z M0 ${h*.14}C0 ${h*.32} ${w} ${h*.32} ${w} ${h*.14}`}/>
      case 'text':return <rect width={w} height={h} fill="transparent"/>
      case 'image':return <image width={w} height={h} href={n.image}/>
      default:return <rect {...style} width={w} height={h} rx={kind==='terminator'?h/2:kind==='note'?0:6}/>
    }
  }

  const labelY=kind==='actor'?h*.91:kind==='class'?h*.135:kind==='lifeline'?22:container(n)||kind==='subdiagram'?17:y
  return <g transform={'translate('+n.x+' '+n.y+')'} data-node={n.id}>
    {shape()}<Label item={n} x={x} y={labelY} w={w} h={labelY===y?h:0}/>
    {n.collapsed&&<text x={w-16} y={17} fill="#315ac7">+</text>}
  </g>
}

const StableGlyph=memo(Glyph)
const Line=memo(function Line({edge,pts,prior}:{
  edge:Edge,pts:Point[],prior?:Point[][]
}){
  const style=styleOf(edge)
  const a=pts[Math.floor((pts.length-1)/2)],b=pts[Math.floor(pts.length/2)]
  function arrow(p:Point,q:Point,kind?:string){
    const angle=Math.atan2(p.y-q.y,p.x-q.x)*180/Math.PI
    return <path d={kind==='diamond'?'M0 0L-9 5L-18 0L-9 -5Z':kind==='open'?'M-10 5L0 0L-10 -5':'M0 0 L-11 5 L-11 -5 Z'}
      fill={kind==='hollow'?'white':kind==='open'?'none':style.stroke} stroke={style.stroke} strokeWidth={1.5}
      transform={'translate('+p.x+' '+p.y+') rotate('+angle+')'}/>
  }
  const points=pts.map(p=>p.x+','+p.y).join(' ')
  const rel=edge.relation
  const text=[rel==='include'||rel==='extend'?'«'+rel+'»':'',edge.text,edge.event,edge.guard?'['+edge.guard+']':''].filter(Boolean).join(' ')
  return <g data-edge={edge.id}>
    <polyline strokeWidth={14} stroke="transparent" fill="none" points={points} data-hit=""/>
    <path {...style} fill="none" strokeLinejoin="round" d={linePath(pts,prior??[],edge.route==='rounded',prior?edge.style?.crossing??'arc':'none')}/>
    {edge.style?.start&&arrow(pts[0],pts[1],edge.style.startShape)}
    {edge.style?.end!==false&&arrow(pts.at(-1)!,pts.at(-2)!,edge.style?.endShape)}
    <Label item={{...edge,text}} x={(a.x+b.x)/2+(a.x===b.x?14:0)} y={(a.y+b.y)/2-(a.x===b.x?0:12)} w={80}/>
    {[edge.multiplicityFrom,edge.multiplicityTo].map((text,i)=>{
      const p=i?pts.at(-1)!:pts[0],q=i?pts.at(-2)!:pts[1]
      return <Label key={i} item={{...edge,text}} x={p.x+Math.sign(q.x-p.x)*22} y={p.y-15} w={50}/>
    })}
  </g>
// A crossing bridge can change when *another* edge moves. Reuse the SVG
// only if the complete prior-path input and the edge's own geometry agree.
},(a,b)=>a.edge===b.edge&&a.prior===b.prior&&a.pts.length===b.pts.length&&
  a.pts.every((p,i)=>p.x===b.pts[i].x&&p.y===b.pts[i].y))

export type References=Map<string,Page>
export const Ink=memo(function Ink({page,refs,diagnostics=false}:{page:Page,refs?:References,diagnostics?:boolean}){
  const shown=visible(page),solve=pageRouter(new Map(shown.nodes.map(n=>[n.id,n])))
  const lines=shown.edges.map(solve)
  const render=(n:Shape)=><StableGlyph key={n.id} n={n} reference={refs?.get(n.src??'')}/>
  return <>
    {shown.nodes.filter(n=>container(n)||n.kind==='lifeline').map(render)}
    {shown.edges.map((edge,i)=><Line key={edge.id} edge={edge} pts={lines[i].path}
      prior={page.crossings?lines.slice(0,i).map(l=>l.path):undefined}/>)}
    {shown.nodes.filter(n=>!container(n)&&n.kind!=='lifeline').map(render)}
    {diagnostics&&lines.map(({blocked,path},i)=>blocked&&<g key={i} data-hit="" pointerEvents="none">
      <polyline fill="none" stroke="#c23d26" strokeWidth={3} strokeDasharray="6 4" points={path.map(p=>p.x+','+p.y).join(' ')}/>
      <text x={path[0].x} y={path[0].y-9} fontSize={12} fill="#b73d2c">路线冲突，请调整折点</text>
    </g>)}
  </>
})
export function Watermark({page}:{page:Page}){
  if(!page.watermark)return null
  const box=page.size?{...page.size,x:0,y:0}:bounds(visible(page))
  const x=box.x+box.w/2,y=box.y+box.h/2
  return <text x={x} y={y} transform={`rotate(-24 ${x} ${y})`} fill="#597396" opacity={.28} pointerEvents="none" fontSize={38} textAnchor="middle">{page.watermark}</text>
}
export type ExportOptions={background:boolean,watermark:boolean}
export function serialize(ink:SVGGElement,page:Page,selection?:string[],options:ExportOptions={background:true,watermark:true}){
  const root=document.createElementNS('http://www.w3.org/2000/svg','svg')
  const view=!selection&&page.size?{x:0,y:0,...page.size}:bounds(visible(page),selection)
  for(const child of Array.from(ink.children)){
    const key=child.getAttribute('data-node')??child.getAttribute('data-edge')
    if((!selection||key&&selection.includes(key))&&!child.hasAttribute('data-hit'))root.append(child.cloneNode(true))
  }
  root.querySelectorAll('[data-hit]').forEach(el=>el.remove())
  root.querySelectorAll('[data-node],[data-edge]').forEach(el=>{el.removeAttribute('data-node');el.removeAttribute('data-edge')})
  if(options.background){
    const bg=document.createElementNS(root.namespaceURI,'rect')
    const attrs={x:view.x,y:view.y,width:view.w,height:view.h,fill:hex(page.background,'#ffffff')}
    for(const [k,v] of Object.entries(attrs))bg.setAttribute(k,String(v))
    root.prepend(bg)
  }
  if(options.watermark&&page.watermark){
    const mark=document.createElementNS(root.namespaceURI,'text')
    const x=view.x+view.w/2,y=view.y+view.h/2
    for(const [k,v] of Object.entries({x,y,transform:`rotate(-24 ${x} ${y})`,fill:'#597396',opacity:.28,'font-size':38,'text-anchor':'middle'}))mark.setAttribute(k,String(v))
    mark.textContent=page.watermark
    root.append(mark)
  }
  root.setAttribute('viewBox',[view.x,view.y,view.w,view.h].join(' '))
  root.setAttribute('width',String(view.w))
  root.setAttribute('height',String(view.h))
  return {svg:new XMLSerializer().serializeToString(root),...view}
}

export function serializeAll(pages:Page[],options:ExportOptions,refs:References){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
  let w=0,h=0
  for(const p of pages){
    const g=document.createElementNS(svg.namespaceURI!,'g') as SVGGElement
    const root=createRoot(g)
    try{
      flushSync(()=>root.render(<Ink page={p} refs={refs}/>))
      const part=serialize(g,p,undefined,options)
      const nested=new DOMParser().parseFromString(part.svg,'image/svg+xml').documentElement
      nested.setAttribute('y',String(h))
      svg.append(nested)
      h+=part.h;w=Math.max(w,part.w)
    }finally{root.unmount()}
  }
  svg.setAttribute('width',String(w));svg.setAttribute('height',String(h))
  return {svg:new XMLSerializer().serializeToString(svg),w,h}
}
export async function png(svg:string,w:number,h:number,reduce:boolean){
  const ratio=Math.min(1,8192/w,8192/h,Math.sqrt(16000000/(w*h)))
  if(ratio<1&&!reduce)return null
  const canvas=document.createElement('canvas')
  canvas.width=Math.max(1,Math.round(w*ratio))
  canvas.height=Math.max(1,Math.round(h*ratio))
  const url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}))
  try{
    const img=new Image()
    img.src=url
    await img.decode()
    const ctx=canvas.getContext('2d')
    if(!ctx)throw Error()
    ctx.drawImage(img,0,0,canvas.width,canvas.height)
    const blob=await new Promise<Blob|null>(done=>canvas.toBlob(done,'image/png'))
    if(!blob)throw Error()
    return new Uint8Array(await blob.arrayBuffer())
  }finally{URL.revokeObjectURL(url)}
}
