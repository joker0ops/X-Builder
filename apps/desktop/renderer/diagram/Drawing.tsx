import {clamp,hex,route,bounds,type Page,type Shape,type Edge,type Item,type Point} from '../../../../packages/diagram/src'

function styleOf(item:Item){
  const s=item.style??{}
  const dash=s.dash==='dash'?'9 5':s.dash==='dot'?'2 4':s.dash==='mixed'?'9 4 2 4':undefined
  return {stroke:hex(s.stroke,'#587095'),strokeWidth:clamp(Number(s.width)||1.5,.5,16),strokeDasharray:dash,fill:hex(s.fill,'#edf3ff')}
}

function Label({item,x,y,w}:{item:Item,x:number,y:number,w:number}){
  if(!item.text)return null
  const s=item.style??{},size=clamp(Number(s.size)||14,6,120)
  const lines=item.text.split('\n')
  const left=s.align==='left',right=s.align==='right'
  return <text textAnchor={left?'start':right?'end':'middle'} fontSize={size} fontWeight={s.bold?700:400} fontStyle={s.italic?'italic':'normal'}
    fontFamily="Segoe UI, Microsoft YaHei, sans-serif" textDecoration={s.underline?'underline':'none'} fill={hex(s.color,'#203151')}>
    {lines.map((line,i)=><tspan key={i} x={x+(left?-w/2+9:right?w/2-9:0)} y={y+(i-(lines.length-1)/2)*size*1.32+size*.34}>{line}</tspan>)}
  </text>
}

export function Glyph({n}:{n:Shape}){
  const {w,h,kind}=n
  const style=styleOf(n)
  const shape=()=>{
    switch(kind){
      case 'decision':return <polygon {...style} points={w/2+',0 '+w+','+h/2+' '+w/2+','+h+' 0,'+h/2}/>
      case 'ellipse':return <ellipse {...style} cx={w/2} cy={h/2} rx={w/2} ry={h/2}/>
      case 'data':return <polygon {...style} points={w*.14+',0 '+w+',0 '+w*.86+','+h+' 0,'+h}/>
      case 'document':return <path {...style} d={`M0 0H${w}V${h*.88}C${w*.6} ${h*.5} ${w*.35} ${h*1.23} 0 ${h*.88}Z`}/>
      case 'database':return <path {...style} d={`M0 ${h*.14}C0 ${-h*.04} ${w} ${-h*.04} ${w} ${h*.14}V${h*.86}C${w} ${h*1.04} 0 ${h*1.04} 0 ${h*.86}Z M0 ${h*.14}C0 ${h*.32} ${w} ${h*.32} ${w} ${h*.14}`}/>
      case 'text':return <rect width={w} height={h} fill="transparent"/>
      case 'image':return <image width={w} height={h} href={n.image}/>
      default:return <rect {...style} width={w} height={h} rx={kind==='terminator'?h/2:kind==='note'?0:6}/>
    }
  }
  return <g transform={'translate('+n.x+' '+n.y+')'} data-node={n.id}>
    {shape()}<Label item={n} x={w/2} y={h/2} w={w}/>
  </g>
}
export function Line({edge,map}:{edge:Edge,map:Map<string,Shape>}){
  const pts=route(edge,map)
  const style=styleOf(edge)
  const a=pts[Math.floor((pts.length-1)/2)],b=pts[Math.floor(pts.length/2)]
  function arrow(p:Point,q:Point){
    const angle=Math.atan2(p.y-q.y,p.x-q.x)*180/Math.PI
    return <path d="M0 0 L-10 4 L-10 -4 Z" fill={style.stroke} transform={'translate('+p.x+' '+p.y+') rotate('+angle+')'}/>
  }
  const points=pts.map(p=>p.x+','+p.y).join(' ')
  return <g data-edge={edge.id}>
    <polyline strokeWidth={14} stroke="transparent" fill="none" points={points} data-hit=""/>
    <polyline {...style} fill="none" points={points} strokeLinejoin="round"/>
    {edge.style?.start&&arrow(pts[0],pts[1])}
    {edge.style?.end!==false&&arrow(pts.at(-1)!,pts.at(-2)!)}
    <Label item={edge} x={(a.x+b.x)/2+(a.x===b.x?14:0)} y={(a.y+b.y)/2-(a.x===b.x?0:12)} w={80}/>
  </g>
}

// Serialize the painted objects only. UI handles and grid are siblings.
export function serialize(ink:SVGGElement,page:Page,selection?:string[]){
  const root=document.createElementNS('http://www.w3.org/2000/svg','svg')
  const view=bounds(page,selection)
  for(const child of Array.from(ink.children)){
    const key=child.getAttribute('data-node')??child.getAttribute('data-edge')
    if(!selection||(key&&selection.includes(key)))root.append(child.cloneNode(true))
  }
  root.querySelectorAll('[data-hit]').forEach(el=>el.remove())
  root.querySelectorAll('[data-node],[data-edge]').forEach(el=>{el.removeAttribute('data-node');el.removeAttribute('data-edge')})
  const bg=document.createElementNS(root.namespaceURI,'rect')
  const attrs={x:view.x,y:view.y,width:view.w,height:view.h,fill:hex(page.background,'#ffffff')}
  for(const [k,v] of Object.entries(attrs))bg.setAttribute(k,String(v))
  root.prepend(bg)
  root.setAttribute('viewBox',[view.x,view.y,view.w,view.h].join(' '))
  root.setAttribute('width',String(view.w))
  root.setAttribute('height',String(view.h))
  return {svg:new XMLSerializer().serializeToString(root),...view}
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
