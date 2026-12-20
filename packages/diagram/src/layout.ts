import {locked,visible,type Page,type Box,type Point,type Shape} from './index'

export const arrangements={left:'左对齐',center:'居中对齐',right:'右对齐',top:'顶端对齐',middle:'垂直居中对齐',bottom:'底端对齐',
  across:'水平分布',down:'垂直分布',width:'宽度匹配',height:'高度匹配',both:'宽高匹配'}
export type Arrangement=keyof typeof arrangements
export const arrangementKeys=Object.keys(arrangements) as Arrangement[]
export function extents(group:Box[]):Box{
  const x=Math.min(...group.map(n=>n.x)),y=Math.min(...group.map(n=>n.y))
  return {x,y,w:Math.max(...group.map(n=>n.x+n.w))-x,h:Math.max(...group.map(n=>n.y+n.h))-y}
}
export function units(page:Page,selection:string[]){
  const groups=new Map<string,Shape[]>()
  const visibleIds=new Set(visible(page).nodes.map(n=>n.id))
  for(const n of page.nodes){
    const key=n.group??n.id
    if(!groups.has(key))groups.set(key,[])
    groups.get(key)!.push(n)
  }
  const items=new Map(page.nodes.map(n=>[n.id,n]))
  const keys=new Set<string>()
  for(const id of selection){
    const n=items.get(id)
    if(n){const key=n.group??id;keys.delete(key);keys.add(key)}
  }
  return [...keys].map(k=>groups.get(k)!).filter(group=>group.every(n=>visibleIds.has(n.id)&&!locked(page,n)))
    .map(group=>({...extents(group),group}))
}
export function arrange(page:Page,selection:string[],op:Arrangement,minGap=0){
  const list=units(page,selection)
  const anchor=list.at(-1)!
  const moved=new Map<string,Shape>()
  type Unit=typeof anchor
  function place(u:Unit,b:Box){
    for(const n of u.group)moved.set(n.id,{...n,x:b.x+(n.x-u.x)*b.w/u.w,y:b.y+(n.y-u.y)*b.h/u.h,w:n.w*b.w/u.w,h:n.h*b.h/u.h})
  }
  let warning=''
  if(list.length<(op==='across'||op==='down'?3:2))return {page,warning}
  if(op==='across'||op==='down'){
    const k=op==='across'?'x':'y',len=k==='x'?'w':'h'
    list.sort((a,b)=>a[k]-b[k])
    const first=list[0],last=list.at(-1)!
    const gap=(last[k]+last[len]-first[k]-list.reduce((s,n)=>s+n[len],0))/(list.length-1)
    if(gap<minGap)warning='预计间距 '+gap.toFixed(1)+' px，小于设定值 '+minGap+' px。首尾保持不动。'
    let at=first[k]+first[len]+gap
    for(const u of list.slice(1,-1)){place(u,{...u,[k]:at});at+=u[len]+gap}
  }else for(const u of list.slice(0,-1)){
    const b={...u}
    if(op==='left'||op==='center'||op==='right')b.x=anchor.x+(anchor.w-u.w)*(op==='left'?0:op==='right'?1:.5)
    if(op==='top'||op==='middle'||op==='bottom')b.y=anchor.y+(anchor.h-u.h)*(op==='top'?0:op==='bottom'?1:.5)
    if(op==='width'||op==='both')b.w=anchor.w
    if(op==='height'||op==='both')b.h=anchor.h
    place(u,b)
  }
  return {page:{...page,nodes:page.nodes.map(n=>moved.get(n.id)??n)},warning}
}
export function reorder(page:Page,selected:string[],where:'top'|'up'|'down'|'bottom'){
  const move=<T extends Shape|Page['edges'][number]>(items:T[])=>{
    const chosen=(o:T)=>selected.includes(o.id)&&!locked(page,o)
    const result=items.slice()
    const reverse=where==='down'||where==='bottom'
    if(reverse)result.reverse()
    if(where==='top'||where==='bottom')result.sort((a,b)=>+chosen(a)-+chosen(b))
    else for(let i=result.length-2;i>=0;i--)if(chosen(result[i])&&!chosen(result[i+1])){
      const n=result[i];result[i]=result[i+1];result[i+1]=n
    }
    return reverse?result.reverse():result
  }
  return {...page,nodes:move(page.nodes),edges:move(page.edges)}
}
export type Guide={axis:'x'|'y',at:number,gap?:number}
export function snapMove(box:Box,other:Box[],delta:Point,zoom:number,grid:boolean){
  const move={...delta},guides:Guide[]=[]
  for(const axis of ['x','y'] as const){
    const length=axis==='x'?'w':'h',near=6/zoom
    const current=box[axis]+delta[axis]
    let best=near+1,guide:Guide|undefined
    const consider=(offset:number,at:number,gap?:number)=>{
      if(Math.abs(offset)<=near&&Math.abs(offset)<best){
        move[axis]=delta[axis]+offset;best=Math.abs(offset);guide={axis,at,gap}
      }
    }
    let before=-Infinity,after=Infinity
    for(const n of other){
      for(const r of [0,.5,1])for(const s of [0,.5,1]){
        const at=n[axis]+n[length]*r
        consider(at-current-box[length]*s,at)
      }
      if(n[axis]+n[length]<current)before=Math.max(before,n[axis]+n[length])
      if(n[axis]>current+box[length])after=Math.min(after,n[axis])
    }
    const gap=(after-before-box[length])/2
    if(Number.isFinite(gap))consider(before+gap-current,before+gap,gap)
    if(guide)guides.push(guide)
    else if(grid)consider(Math.round(current/8)*8-current,current)
  }
  return {move,guides}
}
