import {anchor,container,type Point,type End,type Edge,type Shape,type Box} from './index'

const dist=(a:Point,b:Point)=>Math.abs(a.x-b.x)+Math.abs(a.y-b.y)
function intersect(a:Point,b:Point,r:Box){
  // Axis-aligned legs only need overlap with the open, padded rectangle.
  if(a.x===b.x)return a.x>r.x-8&&a.x<r.x+r.w+8&&Math.max(a.y,b.y)>r.y-8&&Math.min(a.y,b.y)<r.y+r.h+8
  if(a.y===b.y)return a.y>r.y-8&&a.y<r.y+r.h+8&&Math.max(a.x,b.x)>r.x-8&&Math.min(a.x,b.x)<r.x+r.w+8
  // Intersect the open, padded obstacle with the segment, including diagonal manual legs.
  let lo=0,hi=1
  for(const k of ['x','y'] as const){
    const min=r[k]-8,max=r[k]+(k==='x'?r.w:r.h)+8,d=b[k]-a[k]
    if(!d){if(a[k]<=min||a[k]>=max)return false;continue}
    const p=(min-a[k])/d,q=(max-a[k])/d
    lo=Math.max(lo,Math.min(p,q));hi=Math.min(hi,Math.max(p,q))
    if(lo>=hi)return false
  }
  return true
}
function simplify(raw:Point[]){
  const path:Point[]=[]
  for(const p of raw){
    const q=path.at(-1),r=path.at(-2)
    if(q&&!dist(q,p))continue
    if(q&&r&&((p.x===q.x&&q.x===r.x&&(p.y-q.y)*(q.y-r.y)>=0)||
      (p.y===q.y&&q.y===r.y&&(p.x-q.x)*(q.x-r.x)>=0)))path.pop()
    path.push(p)
  }
  return path.length<2?[raw[0],raw.at(-1)!]:path
}
// Fallback after cheap doglegs fail. Search intersections of obstacle margins,
// with a bounded frontier so a malformed dense page cannot stall the editor.
function detour(s:Point,t:Point,boxes:Box[]){
  const xs=new Set([s.x,t.x]),ys=new Set([s.y,t.y])
  for(const n of boxes){
    xs.add(n.x-10);xs.add(n.x+n.w+10);ys.add(n.y-10);ys.add(n.y+n.h+10)
  }
  const axis=(v:Set<number>)=>[...v].sort((a,b)=>a-b)
  const x=axis(xs),y=axis(ys),w=x.length
  const key=(p:Point)=>y.indexOf(p.y)*w+x.indexOf(p.x)
  const start=key(s),goal=key(t)
  const at=(i:number)=>({x:x[i%w],y:y[Math.floor(i/w)]})
  const cost=new Map([[start,0]]),parent=new Map<number,number>(),open=new Set([start])
  let budget=Math.min(6000,Math.ceil(500000/boxes.length))
  while(open.size&&budget-->0){
    let here=start,best=Infinity
    for(const k of open){
      const score=cost.get(k)!+dist(at(k),t)
      if(score<best){best=score;here=k}
    }
    if(here===goal){
      const path=[t]
      while(here!==start){here=parent.get(here)!;path.push(at(here))}
      return path.reverse()
    }
    open.delete(here)
    const p=at(here)
    for(const k of [here-w,here+w,here-1,here+1]){
      if(k<0||k>=w*y.length)continue
      const q=at(k)
      if(p.x!==q.x&&p.y!==q.y)continue
      const next=cost.get(here)!+dist(p,q)
      if((cost.get(k)??Infinity)<=next||boxes.some(r=>intersect(p,q,r)))continue
      parent.set(k,here);cost.set(k,next);open.add(k)
    }
  }
}
// Share one obstacle list for the entire visible page. Rebuild it for each
// geometry change so a moved obstacle can also change unrelated connections.
export function pageRouter(nodes:Map<string,Shape>){
  const boxes=[...nodes.values()].filter(n=>!container(n)&&n.kind!=='lifeline')
  return (edge:Edge)=>solve(edge,nodes,boxes)
}
export function routeInfo(edge:Edge,nodes:Map<string,Shape>){
  return pageRouter(nodes)(edge)
}
function solve(edge:Edge,nodes:Map<string,Shape>,boxes:Shape[]){
  const endpoint=(e:End)=>e.node?anchor(nodes.get(e.node)!,e.port):e.point!
  const a=endpoint(edge.from),b=endpoint(edge.to)
  const first=nodes.get(edge.from.node),last=nodes.get(edge.to.node)
  const other=(n:Shape)=>n!==first&&n!==last
  if(edge.points?.length){
    const path=[a,...edge.points,b]
    return {path,blocked:path.some((q,i)=>i>0&&boxes.some(r=>other(r)&&intersect(path[i-1],q,r)))}
  }
  if(first&&last&&first.kind==='lifeline'&&last.kind==='lifeline'){
    const y=edge.level??first.y+96
    const x=first.x+first.w/2
    return {path:first===last?[{x,y},{x:x+44,y},{x:x+44,y:y+24},{x,y:y+24}]:[{x,y},{x:last.x+last.w/2,y}],blocked:false}
  }
  if(first&&first===last){
    const x=first.x+first.w+32,y=first.y-32
    return {path:[a,{x,y:a.y},{x,y},{x:b.x,y},b],blocked:false}
  }
  if(edge.route==='straight')return {path:[a,b],blocked:false}
  const exit=(p:Point,e:End)=>e.node?{
    x:p.x+(e.port==='left'?-14:e.port==='right'?14:0),
    y:p.y+(e.port==='top'?-14:e.port==='bottom'?14:0)
  }:p
  const s=exit(a,edge.from),t=exit(b,edge.to)
  // The first candidate is already optimal for a clear, monotone straight
  // run. End shapes only obstruct the middle leg, never their own port exits.
  if((s.x===t.x||s.y===t.y)&&simplify([a,s,t,b]).length===2&&
    !boxes.some(n=>other(n)?intersect(a,b,n):intersect(s,t,n)))return {path:[a,b],blocked:false}
  const trapped=boxes.some(n=>other(n)&&(intersect(a,s,n)||intersect(t,b,n)))
  const candidates:Point[][]=[[{x:s.x,y:t.y}],[{x:t.x,y:s.y}]]
  function viaX(x:number){candidates.push([{x,y:s.y},{x,y:t.y}])}
  function viaY(y:number){candidates.push([{x:s.x,y},{x:t.x,y}])}
  viaX((s.x+t.x)/2);viaY((s.y+t.y)/2)
  const nearby=boxes.filter(n=>n===first||n===last||intersect(s,t,n))
  if(nearby.length){
    viaX(Math.min(...nearby.map(n=>n.x))-12)
    viaX(Math.max(...nearby.map(n=>n.x+n.w))+12)
    viaY(Math.min(...nearby.map(n=>n.y))-12)
    viaY(Math.max(...nearby.map(n=>n.y+n.h))+12)
  }
  let best=Infinity,result=[a,b]
  for(const bends of candidates){
    const raw=[s,...bends,t],path=simplify([a,...raw,b])
    let score=path.length*12
    for(let i=1;i<raw.length;i++){
      const u=raw[i-1],v=raw[i]
      score+=dist(u,v)
      if(boxes.some(n=>intersect(u,v,n)))score+=1e9
    }
    if(score<best){best=score;result=path}
    if(best<1e9&&result.length===2)break
  }
  if(best>=1e9&&!trapped){
    const alt=detour(s,t,boxes)
    if(alt)return {path:simplify([a,...alt,b]),blocked:false}
  }
  return {path:result,blocked:trapped||best>=1e9}
}
export const route=(edge:Edge,nodes:Map<string,Shape>)=>routeInfo(edge,nodes).path

export function linePath(points:Point[],prior:Point[][],rounded:boolean,crossing:string){
  const pair=(p:Point)=>p.x+' '+p.y
  let d='M'+pair(points[0])
  for(let i=1;i<points.length;i++){
    const p=points[i-1],q=points[i],next=points[i+1],dx=q.x-p.x,dy=q.y-p.y
    const len=Math.hypot(dx,dy)
    if(!len)continue
    const at=(v:number)=>({x:p.x+dx*v/len,y:p.y+dy*v/len})
    const cuts:number[]=[]
    if(crossing!=='none')for(const path of prior)for(let j=1;j<path.length;j++){
      const a=path[j-1],b=path[j],u=b.x-a.x,v=b.y-a.y,den=dx*v-dy*u
      if(!den)continue
      const t=((a.x-p.x)*v-(a.y-p.y)*u)/den,s=((a.x-p.x)*dy-(a.y-p.y)*dx)/den
      if(s>0&&s<1&&t*len>12&&(1-t)*len>12)cuts.push(t*len)
    }
    let prev=-10
    for(const cut of cuts.sort((a,b)=>a-b))if(cut>prev+10){
      d+=' L'+pair(at(cut-5))+(crossing==='gap'?' M':' a5 5 0 0 1 ')+pair(crossing==='gap'?at(cut+5):{x:dx*10/len,y:dy*10/len})
      prev=cut
    }
    const l=next?Math.hypot(next.x-q.x,next.y-q.y):0
    const r=rounded?Math.min(7,len/2,l/2):0
    d+=' L'+pair(at(len-r))
    if(r)d+=' Q'+pair(q)+' '+pair({x:q.x+(next.x-q.x)*r/l,y:q.y+(next.y-q.y)*r/l})
  }
  return d
}
