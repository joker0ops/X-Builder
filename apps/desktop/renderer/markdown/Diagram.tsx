import { Component, memo, useEffect, useRef, useState, type ReactNode } from 'react'
import { bounds, hex, parseDiagram, visible, type Page } from '../../../../packages/diagram/src'
import { parseMermaid } from '../../../../packages/markdown/src/mermaid'
import { Ink, Watermark } from '../diagram/Drawing'

type Flow=ReturnType<typeof parseMermaid>

class PreviewBoundary extends Component<{children:ReactNode},{failed:boolean}> {
  state={failed:false}
  static getDerivedStateFromError() { return {failed:true} }
  render() {
    return this.state.failed?<p role="alert">无法绘制此图，原文已保留。</p>:this.props.children
  }
}

const Canvas=memo(function Canvas({page}:{page:Page}) {
  const b=bounds(visible(page))
  return <svg role="img" aria-label={page.name} viewBox={[b.x,b.y,b.w,b.h].join(' ')}
    style={{background:hex(page.background,'#ffffff'),width:b.w,maxWidth:'100%',maxHeight:'52vh'}}>
    <Ink page={page}/><Watermark page={page}/>
  </svg>
})

type Props={
  active:boolean, locate:()=>void,
  request:{kind:'flow',source:string,convert:(flow:Flow)=>void} | {kind:'file',source:string,id:string,open:()=>void}
}
type Result={error:string}|{page:Page, flow?:Flow}

export function Diagram({active,request,locate}:Props) {
  const {kind,source}=request
  const ref=useRef<HTMLDivElement>(null)
  const [shown,setShown]=useState(false)
  const [attempt,retry]=useState(0)
  const [result,setResult]=useState<Result>()
  const owner=request.kind==='file'?request.id:undefined
  useEffect(()=>{
    const observer=new IntersectionObserver(entries=>setShown(entries[0].isIntersecting),{rootMargin:'240px'})
    observer.observe(ref.current!)
    return ()=>observer.disconnect()
  },[])
  useEffect(()=>{
    if(!active || !shown) return
    let stale=false
    setResult(undefined)
    const timer=setTimeout(async()=>{
      try {
        if (kind==='flow') {
          const flow=parseMermaid(source)
          if(!stale)setResult({page:flow.diagram.pages[0],flow})
        } else {
          const file=await window.desktop.reference(owner!,source)
          if(!file)throw Error('引用不可用或存在嵌入环，已停止预览。')
          const page=parseDiagram(file.text.replace(/^\uFEFF/,'')).pages[0]
          if(page.nodes.length>180 || page.edges.length>240)throw Error('图形过大，请打开原图查看。')
          if(!stale)setResult({page})
        }
      } catch(error) { if(!stale)setResult({error:(error as Error).message}) }
    },80)
    return ()=>{stale=true;clearTimeout(timer)}
  },[active,shown,kind,source,owner,attempt])
  return <div ref={ref} className="md-diagram" data-preview={kind}>
    {result && 'page' in result && <PreviewBoundary key={attempt}><Canvas page={result.page}/></PreviewBoundary>}
    <div>
      {!result && <span>等待预览…</span>}
      {result && 'error' in result && <button className="md-diagram-error" onClick={locate}>
        {result.error} · 定位源码
      </button>}
      {request.kind==='file' && <>
        <button onClick={request.open}>打开原图</button>
        <button onClick={()=>retry(attempt+1)}>刷新预览</button>
        <span>{source}</span>
      </>}
      {request.kind==='flow' && result && 'flow' in result && result.flow &&
        <button onClick={()=>request.convert(result.flow!)}>转换为新图</button>}
    </div>
  </div>
}
