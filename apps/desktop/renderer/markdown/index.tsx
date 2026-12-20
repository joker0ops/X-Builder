import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import {
  Bold, Braces, CheckSquare, Code, Columns2, CornerDownRight, Eye, FileDown, FilePenLine, Heading1, Heading2, Image,
  Italic, Link, List, ListOrdered, ListTree, Minus, PanelLeft, Plus, Quote, SquareCode, Strikethrough, Table2, Underline, X,
  Paintbrush, Workflow, FileSymlink,
} from 'lucide-react'
import {
  commitField, compatibility, editField, insertBlock, insertLink, locate, parse, replace,
  diagramLink, diagramPath, paintMarks, sampleMarks,
  task, toggleMark, visibleText, type Block, type Bounds, type Field, type Mark,
  type Patch, type Run,
} from '../../../../packages/markdown/src'
import type {EditorProps} from '../adapter'
import { encodeNative } from '../../../../packages/table/src'
import { nativeTable } from '../../../../packages/markdown/src/table'
import type { parseMermaid } from '../../../../packages/markdown/src/mermaid'
import { Diagram } from './Diagram'
import { restoreSelection, selectedSource, visibleRange } from './selection'
import './markdown.css'

const modes=[
  ['visual','可视',FilePenLine],['source','源码',Braces],['split','分栏',Columns2],['preview','只读',Eye],
] as const
const components=[
  ['title','一级标题',Heading1],['heading','二级标题',Heading2],['list','无序列表',List],
  ['ordered','有序列表',ListOrdered],['task','任务项',CheckSquare],['quote','引用',Quote],
  ['table','表格',Table2],['fence','代码块',SquareCode],['rule','分隔线',Minus],
  ['link','链接',Link],['image','图片',Image],['mermaid','Mermaid',Workflow],['reference','图形引用',FileSymlink],
] as const
const styles=[
  ['strong','粗体',Bold,'B'],['em','斜体',Italic,'I'],['u','下划线',Underline,'U'],
  ['s','删除线',Strikethrough,'Shift+X'],['code','行内代码',Code,'E'],
] as const
type Mode=typeof modes[number][0]
type Component=typeof components[number][0]
type Popup=
  | {kind:'link',range:Bounds,label:string,address:string}
  | {kind:'image',range:Bounds,fromDrop?:boolean}
  | {kind:'export',data:ReturnType<typeof compatibility>}
  | {kind:'paste',range:Bounds,value:string}
  | {kind:'reference',range:Bounds}
  | {kind:'flow',flow:ReturnType<typeof parseMermaid>}
  | {kind:'table',block:Block}
const dragType='application/x-xbuilder-markdown'
const keyName=navigator.platform.startsWith('Mac') ? '⌘' : 'Ctrl+'

function styled(run:Run) {
  let child:ReactNode=run.value
  for (const Tag of run.styles) child=<Tag>{child}</Tag>
  return child
}

function Picture({run,preview,repair,active,path}:{run:Run,preview:EditorProps['previewImage'],repair?:()=>void,active:boolean,path:string}) {
  const [data,show]=useState<string|null>()
  const [attempt,retry]=useState(0)
  const src=run.href!
  const blocked=/^(?:[a-z][\w+.-]*:|[/\\])/i.test(src)
  useEffect(()=>{
    if(!active)return
    let stale=false
    show(undefined)
    if(blocked || !path)show(null)
    else preview(src).then(result=>{if(!stale)show(result)},()=>{if(!stale)show(null)})
    return ()=>{stale=true}
  },[active,path,src,attempt,blocked])
  return <div className="md-picture" data-md-image={src}>
    {data && <img src={data} alt={run.value} onError={()=>show(null)} loading="lazy"/>}
    <div>{data===null?(blocked?'已阻止外部资源':'图片缺失或无法读取'):data?'':'正在读取图片…'} <code>{src}</code>
      {data===null && !blocked && <button onClick={()=>retry(attempt+1)}>重试</button>}
      {repair && <button onClick={repair}>{data?'更换图片':'修复引用'}</button>}
    </div>
  </div>
}

function Modal({children,close,title}:{children:ReactNode,close:()=>void,title:string}) {
  const ref=useRef<HTMLDialogElement>(null)
  useLayoutEffect(()=>{
    const el=ref.current!
    el.showModal()
    return ()=>el.close()
  },[])
  return <dialog className="md-dialog" ref={ref} aria-label={title} onCancel={close}
    onKeyDown={e=>{if(e.key==='Escape')e.stopPropagation()}}>
    <h2>{title}</h2>{children}
  </dialog>
}

function oversized(value:string){
  if(value.length>1_000_000)return true
  let count=0
  for(let i=0;i<value.length;i++)if(value[i]==='\n' && ++count>12000)return true
  return false
}

export default function Markdown(props:EditorProps){
  const {active,tab,input}=props
  const [mode,setMode]=useState<Mode>(tab.initialView?.source?'source':'visual')
  const [side,setSide]=useState<'outline'|'blocks'|null>()
  const [popup,open]=useState<Popup|null>(null)
  const [message,notify]=useState('')
  const [pending,setPending]=useState<Mark[]>([])
  const [brush,setBrush]=useState<Mark[]>()
  const [drop,setDrop]=useState<{i:number,before:boolean}>()
  const [version,refresh]=useState(0)
  const canvas=useRef<HTMLDivElement>(null)
  const restore=useRef(false),composing=useRef(false)
  const previous=useRef<Block[]>([])
  const generation=useRef<number|null>(null)
  const switchTo=useRef<{mode:Mode,range:Bounds}|null>(null)
  // The parent installs the snapshot in a layout effect *after* this child.
  // A hidden tab may have an empty or stale textarea until that first commit.
  const snapshot=generation.current!==tab.generation
  const text=active && input.current && !snapshot ? input.current.value : props.text
  const large=useMemo(()=>oversized(text),[text])
  const view=large?'source':mode, visual=view==='visual', readOnly=view==='preview'
  const source=view==='split'||view==='source'
  const blocks=useMemo(()=>large?[]:parse(text,previous.current),[text,large])
  const fields=useMemo(()=>blocks.flatMap(b=>b.fields),[blocks])
  const headings=useMemo(()=>blocks.filter(b=>b.kind==='heading'),[blocks])
  const current=()=>({start:input.current!.selectionStart,end:input.current!.selectionEnd})
  const live=()=>!!input.current?.dataset.testid && generation.current===tab.generation && input.current.value===text
  function readSelection(){
    const el=document.activeElement
    if(!visual || !live() || composing.current || !(el instanceof HTMLElement) || !canvas.current?.contains(el))return
    const field=fields[Number(el.dataset.mdField)]
    if(!field || el.textContent!==visibleText(field))return
    const range=selectedSource(el,field)
    if(range)input.current?.setSelectionRange(range.start,range.end)
  }
  function focusRange(range:Bounds,asSource=source) {
    if(asSource){props.select(range.start,range.end);return}
    const {block,field}=locate(blocks,range.start)
    const row=canvas.current?.querySelector<HTMLElement>('[data-md-start="'+block.start+'"]')
    if(readOnly || !field) {
      row?.scrollIntoView({block:'nearest'})
      row?.focus({preventScroll:true})
    } else {
      const el=row?.querySelector<HTMLElement>('[data-md-field="'+fields.indexOf(field)+'"]')
      if(el)restoreSelection(el,field,range)
    }
  }
  useLayoutEffect(()=>{
    previous.current=blocks
    generation.current=active ? tab.generation : null
    if(snapshot){
      switchTo.current=null
      composing.current=false
      if(popup)open(null)
      if(pending.length)setPending([])
      if(brush){setBrush(undefined);notify('')}
      if(active && side===undefined)setSide(headings.length?'outline':'blocks')
    }
    if(!active || composing.current || popup)return
    const next=switchTo.current
    switchTo.current=null
    if(next && next.mode===view && live()){
      focusRange(next.range)
      return
    }
    if(!visual)return
    const host=canvas.current
    function restoreFocus(){
      if(!live() || !host || host!==canvas.current)return
      const el=document.activeElement
      if(restore.current || host.contains(el) || el===document.body){
        restore.current=false
        focusRange(current())
      }
    }
    // Wait for the textarea selection (including a reopened tab's initialView).
    if(snapshot)queueMicrotask(restoreFocus)
    else restoreFocus()
  },[active,tab.generation,blocks,view,version,popup])
  useLayoutEffect(()=>{
    if(!active)return
    const toSource=()=>{switchTo.current=null;setMode('source');setPending([]);setBrush(undefined);notify('')}
    const protect=(e:Event)=>{
      if(readOnly || composing.current){e.stopImmediatePropagation();return}
      if(!visual)return
      // The shared history changes the textarea synchronously. Do not let a
      // subsequent character use the old rendered field while awaiting IPC.
      queueMicrotask(()=>{
        if(!input.current?.dataset.testid || generation.current!==tab.generation || input.current.value===text)return
        restore.current=true
        flushSync(()=>{setPending([]);refresh(n=>n+1)})
      })
    }
    const nativeUndo=(e:InputEvent)=>{
      if(!(e.target instanceof Node) || !canvas.current?.contains(e.target))return
      if(e.inputType!=='historyUndo' && e.inputType!=='historyRedo')return
      e.preventDefault()
      window.dispatchEvent(new CustomEvent('xb-history',{detail:e.inputType==='historyRedo'}))
    }
    window.addEventListener('xb-source',toSource)
    window.addEventListener('xb-history',protect,true)
    window.addEventListener('beforeinput',nativeUndo)
    document.addEventListener('selectionchange',readSelection)
    return ()=>{
      window.removeEventListener('xb-source',toSource)
      window.removeEventListener('xb-history',protect,true)
      window.removeEventListener('beforeinput',nativeUndo)
      document.removeEventListener('selectionchange',readSelection)
    }
  })
  function changeMode(next:Mode,range=current()){
    if(composing.current)return
    setPending([])
    if(brush){setBrush(undefined);notify('')}
    input.current!.setSelectionRange(range.start,range.end)
    if(next===view){if(!large)focusRange(range);return}
    switchTo.current={mode:next,range}
    setMode(next)
  }
  function apply(patch:Patch) {
    if(readOnly || composing.current || !input.current?.dataset.testid)return
    if(!live()){notify('文档已变更，请重新选择位置。');refresh(n=>n+1);return}
    props.change(patch.text,patch.start,patch.end)
    restore.current=visual
    refresh(n=>n+1)
    setPending([])
    setBrush(undefined)
    notify('')
    if(source)props.select(patch.start,patch.end)
  }
  function jump(block:Block){
    const start=block.fields[0]?.start??block.start
    input.current?.setSelectionRange(start,start)
    focusRange({start,end:start})
  }
  function format(mark:Mark) {
    if(readOnly || large || composing.current)return
    readSelection()
    const range=current(),{field,block}=locate(blocks,range.start)
    if(!field || block.kind==='code' || range.start<field.start || range.end>field.end ||
      field.runs.some(r=>r.styles.includes('code') && mark!=='code' && range.start>=r.start && range.start<=r.end)){
      notify('请选择同一段或同一单元格内的普通文字。')
      return
    }
    if(range.start===range.end) {
      if(visual){
        setPending(pending.includes(mark)?pending.filter(m=>m!==mark):[...pending,mark])
        focusRange(range)
      } else apply(toggleMark(text,field,range,mark))
    } else apply(toggleMark(text,field,range,mark))
  }
  function paint() {
    if(!visual||composing.current)return
    readSelection()
    try {
      if(brush) {
        setBrush(undefined)
        apply(paintMarks(text,blocks,current(),brush))
      } else {
        setBrush(sampleMarks(blocks,current()))
        setPending([])
        notify('已取样。拖选目标文字，或用键盘选中后再次点击格式刷。Esc 取消。')
      }
    } catch(error) { notify((error as Error).message) }
  }
  function component(kind:Component, target?:Block, before=false, at?:Bounds) {
    if(readOnly || large || composing.current)return
    if(!target)readSelection()
    const range=at??current()
    const block=target??locate(blocks,range.start).block
    if((kind==='link'||kind==='image'||kind==='reference') && block.kind!=='code' && block.fields.length) {
      const field=locate(blocks,range.start).field
      const location=field && range.start>=field.start && range.end<=field.end?range:{start:block.fields[0].start,end:block.fields[0].start}
      if(kind==='image'||kind==='reference')open({kind,range:location})
      else open({kind,label:text.slice(location.start,location.end),range:location,address:''})
    } else if(kind==='image'||kind==='link'||kind==='reference')notify('请在普通文字或表格单元格中插入。')
    else if(target?.kind==='table' && at)notify('表格单元格只接受行内内容。')
    else apply(insertBlock(text,block,kind,before))
  }
  function leave(block:Block) {
    const next=blocks[blocks.indexOf(block)+1]
    if(next?.kind==='paragraph' && next.start===next.end)jump(next)
    else apply(replace(text,{start:block.end,end:block.end},'\n'))
  }
  function keydown(event:KeyboardEvent<HTMLElement>,block:Block,field:Field) {
    if(event.nativeEvent.isComposing || composing.current)return
    readSelection()
    const range=current(), key=event.key, ctrl=event.ctrlKey || event.metaKey
    const index=fields.indexOf(field)
    if(ctrl) {
      const name=key.toLowerCase()
      if(name==='z'||name==='y'){
        event.preventDefault()
        event.stopPropagation()
        window.dispatchEvent(new CustomEvent('xb-history',{detail:event.shiftKey||name==='y'}))
        return
      }
      const mark=styles.find(([, , ,k])=>k.toLowerCase()===(event.shiftKey?'shift+':'')+name)
      if(name==='k' || mark) {
        event.preventDefault()
        if(block.kind==='code')return
        if(mark)format(mark[0])
        else component('link')
        return
      }
    }
    if((key==='Escape'||(ctrl && key==='Enter')) && (block.kind==='code'||block.kind==='table')){
      event.preventDefault()
      event.stopPropagation()
      leave(block)
      return
    }
    if(key==='Tab' && block.kind==='table'){
      event.preventDefault()
      const next=fields[index+(event.shiftKey?-1:1)]
      if(next)focusRange(next)
      else leave(block)
      return
    }
    const pos=visibleRange(event.currentTarget)
    if(!pos)return
    const length=visibleText(field).length,collapsed=pos.start===pos.end
    if(key==='Enter' && block.kind==='table'){
      event.preventDefault()
      const next=block.fields[block.fields.indexOf(field)+block.columns!]
      if(next)focusRange(next)
      else leave(block)
    } else if(key==='Enter') {
      event.preventDefault()
      let marker=''
      if(['task','item','quote'].includes(block.kind)){
        if(!length){apply(replace(text,block,''));return}
        marker=text.slice(block.start,field.start).replace(/\[[xX]\]/,'[ ]').replace(/\d+/,n=>String(Number(n)+1))
      }
      if(pos.start===length && collapsed)range.start=range.end=field.end
      apply(editField(text,field,range,'\n'+marker))
    } else if(key==='Backspace' && collapsed && !pos.start){
      event.preventDefault()
      if(field.start>block.start && !['code','table'].includes(block.kind)){
        apply(replace(text,{start:block.start,end:field.start},''))
      } else {
        const prev=blocks[blocks.indexOf(block)-1]
        if(prev?.kind==='paragraph' && block.kind==='paragraph')apply(replace(text,{start:prev.end,end:block.start},''))
        else if(prev)jump(prev)
      }
    } else if(['ArrowUp','ArrowDown','ArrowRight','ArrowLeft'].includes(key) && !event.shiftKey && collapsed){
      const forward=key==='ArrowDown'||key==='ArrowRight'
      const other=fields[index+(forward?1:-1)]
      const vertical=key==='ArrowUp'||key==='ArrowDown'
      if(other && (vertical && block.kind!=='code' || pos.start===(forward?length:0))){
        event.preventDefault()
        const at=vertical?Math.min(other.end,other.start+pos.start):forward?other.start:other.end
        focusRange({start:at,end:at})
      }
    } else if(key==='Escape')setPending([])
  }
  function inputField(el:HTMLElement,block:Block,field:Field) {
    if(composing.current)return
    const next=el.textContent??''
    if(next===visibleText(field))return
    const caret=visibleRange(el)?.end??next.length
    apply(commitField(text,block,field,next,caret,pending))
  }
  function paste(e:ClipboardEvent<HTMLElement>,block:Block,field:Field) {
    e.preventDefault()
    readSelection()
    const range=current()
    if(e.clipboardData.files.length) {
      if(block.kind==='code')notify('请在代码块外插入图片。')
      else open({kind:'image',range,fromDrop:true})
      return
    }
    let value=e.clipboardData.getData('text/plain').replace(/\r\n?/g,'\n')
    if(!value){notify('请粘贴纯文本或选择本地图片。');return}
    if(block.kind==='table')value=value.replaceAll('|','\\|').replaceAll('\n',' ')
    if(block.kind!=='code' && /!\[[^\]]*\]\(/.test(value))open({kind:'paste',value,range})
    else apply(editField(text,field,range,value,pending))
  }
  function dropped(event:DragEvent<HTMLElement>,block:Block,i:number) {
    setDrop(undefined)
    const kind=event.dataTransfer.getData(dragType) as Component
    const file=event.dataTransfer.files[0]
    if(file && !file.type.startsWith('image/'))return
    event.preventDefault()
    event.stopPropagation()
    if(!visual || (!file && !components.some(c=>c[0]===kind)))return
    const element=(event.target as HTMLElement).closest<HTMLElement>('[data-md-field]')
    let at:Bounds|undefined
    if(element) {
      const caret=document.caretRangeFromPoint(event.clientX,event.clientY)
      if(caret && element.contains(caret.startContainer)){
        const sel=getSelection()
        sel?.removeAllRanges()
        sel?.addRange(caret)
        at=selectedSource(element,fields[Number(element.dataset.mdField)])
      }
    }
    const before=drop?.i===i && drop.before
    if(file){
      if(!block.fields.length || block.kind==='code'){notify('请在普通文字或表格单元格中插入图片。');return}
      open({kind:'image',range:at??{start:block.end,end:block.end},fromDrop:true})
    } else component(kind,block,before,at)
  }
  function editLink(run:Run) {
    if(!run.link)return
    const label=text.slice(run.link.start+1,text.indexOf('](',run.link.start))
    open({kind:'link',range:run.link,label,address:run.href??''})
  }
  async function reference(range:Bounds,embed:boolean) {
    open(null)
    try {
      const selected=await window.desktop.reference(tab.id)
      if(selected)apply(diagramLink(text,range,selected.src,embed))
    } catch(error) {notify(String(error))}
  }
  function openDiagram(src:string) {
    open(null)
    void window.desktop.reference(tab.id,src,true).catch(error=>notify(String(error)))
  }
  const indices=useMemo(()=>new Map(fields.map((f,i)=>[f,i])),[fields])
  function body(block:Block,field:Field) {
    const index=indices.get(field)!
    const images=field.runs.filter(r=>r.image)
    return <>
      <div key={field.value} className="md-field" data-md-field={index}
        role={visual?'textbox':undefined} aria-label={visual?'正文 '+(index+1):undefined}
        suppressContentEditableWarning contentEditable={visual?'plaintext-only':false}
        spellCheck={false} onMouseDown={()=>setPending([])}
        onMouseUp={e=>{
          const range=brush && visibleRange(e.currentTarget)
          if(range && range.end>range.start)paint()
        }}
        onCompositionStart={()=>{composing.current=true}}
        onCompositionEnd={e=>{composing.current=false;inputField(e.currentTarget,block,field)}}
        onInput={e=>inputField(e.currentTarget,block,field)}
        onKeyDown={e=>keydown(e,block,field)}
        onPaste={e=>paste(e,block,field)}
        onBlur={readSelection}
        onClick={e=>{
          const n=(e.target as HTMLElement).closest<HTMLElement>('[data-md-link]')
          if(n && (!visual||e.ctrlKey||e.metaKey))editLink(field.runs[Number(n.dataset.mdLink)])
        }}>
        {field.runs.map((r,j)=>r.link && !r.image?
          <span key={j} className="md-link" data-md-link={j} title={visual?keyName+'单击查看链接 · '+r.href:r.href}
            role="link" tabIndex={visual?undefined:0} onKeyDown={e=>{if(!visual && e.key==='Enter')editLink(r)}}>
            {styled(r)}
          </span>:<span key={j}>{styled(r)}</span>)}
      </div>
      {images.map((r,j)=>{
        const src=diagramPath(r.href!)
        if(src && !tab.path)return <div key={j} className="md-picture">请先保存文档，再预览 {src}</div>
        return src?<Diagram key={j} active={active} locate={()=>changeMode('source',r.link)}
          request={{kind:'file',source:src,id:tab.id,open:()=>openDiagram(src)}}/>:
          <Picture key={j} run={r} active={active} path={tab.path} preview={props.previewImage}
            repair={readOnly?undefined:()=>open({kind:'image',range:r.link!})}/>
      })}
    </>
  }
  function render(block:Block,i:number) {
    const {kind,fields:parts,columns=1,level=0}=block
    const exit=visual && <button className="md-exit" title="退出并继续书写 (Ctrl+Enter 或 Esc)" onClick={()=>leave(block)}><CornerDownRight size={14}/>退出</button>
    let content:ReactNode
    if(kind==='table'){
      const rows=Array.from({length:parts.length/columns},(_,row)=>{
        const Cell=row===0?'th':'td'
        return <tr key={row}>{parts.slice(row*columns,(row+1)*columns).map((f,n)=><Cell key={n}>{body(block,f)}</Cell>)}</tr>
      })
      content=<><div className="md-table-scroll"><table><thead>{rows[0]}</thead><tbody>{rows.slice(1)}</tbody></table></div>
        <button className="md-transfer" onClick={()=>open({kind:'table',block})}>转为原生表格</button>{exit}</>
    } else if(kind==='code') {
      content=<><div className="md-code-title">{block.language||'代码'}{exit}</div>{body(block,parts[0])}
        {block.language?.toLowerCase()==='mermaid' && <Diagram active={active} locate={()=>changeMode('source',parts[0])}
          request={{kind:'flow',source:parts[0].value,convert:flow=>open({kind:'flow',flow})}}/>}</>
    } else if(kind==='rule')content=<hr/>
    else if(kind==='raw')content=<><div className="md-code-title">保留原文
      <button onClick={()=>changeMode('source',block)}>转到源码</button></div>
      <pre>{block.original}</pre></>
    else content=<>
      {kind==='item' && <span className="md-marker">{/\d/.test(block.marker!)?block.marker:'•'}</span>}
      {kind==='task' && <input type="checkbox" aria-label={'任务 '+visibleText(parts[0])}
        checked={text[block.box!]!==' '} disabled={!visual} onChange={()=>apply(task(text,block))}/>}
      {body(block,parts[0])}
    </>
    return <div key={i} className={'md-block md-'+kind} data-md-start={block.start} data-level={level}
      role={kind==='heading'?'heading':undefined} aria-level={kind==='heading'?level:undefined}
      style={kind==='item'||kind==='task'?{paddingInlineStart:Math.min(180,level*9)}:undefined}
      tabIndex={-1} data-drop={drop?.i===i?drop.before?'before':'after':undefined}
      onDragOver={e=>{
        if(visual && (e.dataTransfer.types.includes(dragType) || e.dataTransfer.types.includes('Files'))) {
          e.preventDefault()
          const rect=e.currentTarget.getBoundingClientRect()
          setDrop({i,before:e.clientY<rect.top+rect.height/2})
        }
      }}
      onDrop={e=>dropped(e,block,i)}>{content}</div>
  }
  async function choose(mode:'copy'|'relative',range:Bounds) {
    open(null)
    try{
      const result=await props.image(mode)
      if(result)apply(insertLink(text,range,result.alt,result.src,true))
    }catch(e){notify(String(e))}
  }
  async function download(value:string){
    open(null)
    try{if(await props.exportFile('md',value))notify('已导出 Markdown 副本。')}
    catch(e){notify(String(e))}
  }
  function modal(){
    if(!popup)return null
    const close=()=>open(null)
    const cancel=<button type="button" onClick={close}>取消</button>
    if(popup.kind==='reference')return <Modal close={close} title="插入图形引用">
      <p>{tab.path?'选择项目内或当前目录及其子目录中的 .xdiagram 文件。链接保存相对路径，嵌入预览显示第一页。':'请先保存文档，再插入图形引用。'}</p>
      <div className="md-buttons">{cancel}
        {tab.path && <><button onClick={()=>reference(popup.range,false)}>插入链接</button>
          <button className="md-action" onClick={()=>reference(popup.range,true)}>嵌入预览</button></>}
      </div>
    </Modal>
    if(popup.kind==='flow'){
      const {diagram,direction,losses}=popup.flow
      const {nodes,edges}=diagram.pages[0]
      return <Modal close={close} title="转换 Mermaid 流程图">
        <p>{nodes.length} 个节点 · {edges.length} 条连线 · 方向 {direction}</p>
        {losses.map(line=><p key={line}>{line}</p>)}
        <div className="md-buttons">{cancel}
          <button className="md-action" onClick={()=>{
            // The shared commit guard refuses tab changes while a modal is open.
            flushSync(close)
            window.desktop.createDocument('diagram',JSON.stringify(diagram,null,2)+'\n')
          }}>新建原生图</button>
        </div>
      </Modal>
    }
    if(popup.kind==='table')return <Modal close={close} title="转为原生表格">
      <p>首行作为列名。仅复制显示文字，按文本保留编号并解码数字字符引用。行内样式、链接地址和图像会丢失。原 Markdown 保持不变。</p>
      <div className="md-buttons">{cancel}
        <button className="md-action" onClick={()=>{
          flushSync(close)
          window.desktop.createDocument('table',encodeNative(nativeTable(popup.block)))
        }}>新建原生表格</button>
      </div>
    </Modal>
    if(popup.kind==='export')return <Modal close={close} title="导出 Markdown 副本">
      {popup.data.labels.length>0?<><p>只保留文字会移除以下 {popup.data.labels.length} 处下划线。</p>
        <ul>{popup.data.labels.map((value,i)=><li key={i}><u>{value}</u></li>)}</ul></>:<p>文档没有使用下划线扩展。</p>}
      <div className="md-buttons">{cancel}
        {!!popup.data.labels.length && <button onClick={()=>download(popup.data.text)}>只保留文字</button>}
        <button className="md-action" onClick={()=>download(text)}>{popup.data.labels.length?'保留扩展':'导出副本'}</button>
      </div></Modal>
    if(popup.kind==='paste')return <Modal close={close} title="检查粘贴的图片引用">
      <p>相对路径将从当前文档目录解析。跨项目粘贴可能指向不同图片，外部资源不会加载。要把图片复制到本项目，请取消后选择“图片”。</p>
      <pre>{popup.value}</pre>
      <div className="md-buttons">{cancel}<button className="md-action" onClick={()=>{close();apply(replace(text,popup.range,popup.value))}}>按原路径粘贴</button></div>
    </Modal>
    if(popup.kind==='image')return <Modal close={close} title="插入本地图片">
      {popup.fromDrop && <p>请在系统选择器中确认原始图片文件。</p>}
      {tab.path?<><p>复制会在本文件旁的 assets 目录中保留副本，重名时追加 -2、-3。撤销正文不会删除图片。</p>
        <p>相对引用仅限当前目录及子目录。移动文档后需核对路径。支持 4 MiB 以内的 PNG、JPEG、GIF、WebP。</p></>:<p>请先保存文档，再插入本地图片。</p>}
      <div className="md-buttons">{cancel}
        {tab.path && <><button data-md-image-mode="relative" onClick={()=>void choose('relative',popup.range)}>相对引用</button>
          <button className="md-action" data-md-image-mode="copy" onClick={()=>void choose('copy',popup.range)}>复制到 assets</button></>}
      </div></Modal>
    const locked=readOnly||view==='split' && !!popup.address
    const diagram=diagramPath(popup.address)
    return <Modal close={close} title={locked?'查看链接':popup.address?'编辑链接':'插入链接'}>
      <form onSubmit={e=>{
        e.preventDefault()
        if(locked)return
        const data=new FormData(e.currentTarget)
        const href=String(data.get('href')).trim()
        if(!href)return
        close()
        apply(insertLink(text,popup.range,String(data.get('label')).trim()||href,href))
      }}>
        <label>显示文字<input name="label" readOnly={locked} defaultValue={popup.label}/></label>
        <label>地址<input name="href" readOnly={locked} required defaultValue={popup.address} placeholder="相对路径或网址"/></label>
        <p>地址仅作为文档内容保存，预览不会访问链接。</p>
        <div className="md-buttons">{cancel}
          {diagram && <button type="button" onClick={()=>openDiagram(diagram)}>打开原图</button>}
          {popup.address && <button type="button" onClick={async()=>{
            const copied=await window.desktop.copyText(popup.address)
            close()
            notify(copied?'已复制链接地址。':'复制失败，请手动复制地址。')
          }}>复制地址</button>}
          {!locked && <button type="submit" className="md-action">{popup.address?'更新链接':'插入'}</button>}
        </div>
      </form>
    </Modal>
  }

  return <section className="md-editor" aria-label="Markdown 文档"
    onDragEnd={()=>setDrop(undefined)}
    onKeyDown={e=>{if(e.key==='Escape' && !e.nativeEvent.isComposing){setPending([]);setBrush(undefined);notify('')}}}>
    <div className="md-tools" role="toolbar" aria-label="Markdown 工具">
      <button title="切换侧栏" aria-label="切换侧栏" aria-pressed={!!side} disabled={large}
        onClick={()=>setSide(side?null:'outline')}><PanelLeft size={17}/></button>
      <div className="md-divider"/>
      <button title="格式刷" aria-label="格式刷" disabled={!visual} aria-pressed={!!brush}
        onMouseDown={e=>e.preventDefault()} onClick={paint}><Paintbrush size={16}/></button>
      {styles.map(([id,label,Icon,key])=><button key={id} title={label+' ('+keyName+key+')'} aria-label={label}
        data-md-style={id} aria-pressed={pending.includes(id)} disabled={readOnly || large}
        onMouseDown={e=>e.preventDefault()} onClick={()=>format(id)}><Icon size={16}/></button>)}
      <button title="插入链接" aria-label="插入链接" disabled={readOnly||large}
        onMouseDown={e=>e.preventDefault()} onClick={()=>component('link')}><Link size={16}/></button>
      <button title="导出 Markdown 兼容副本" aria-label="导出 Markdown 兼容副本" disabled={large}
        onClick={()=>open({kind:'export',data:compatibility(text,blocks)})}><FileDown size={17}/></button>
      <div className="md-modes">
        {modes.map(([id,label,Icon])=><button key={id} aria-label={label} title={label} aria-pressed={id===view}
          data-testid={active?'markdown-'+id:undefined} disabled={large && id!=='source'}
          onClick={()=>changeMode(id)}><Icon size={15}/><span>{label}</span></button>)}
      </div>
    </div>
    {(large||message) && <div className="md-message" role="status">{large?'长文档使用源码编辑，保留全部内容。':message}
      {!large && <button aria-label="关闭提示" onClick={()=>{setBrush(undefined);notify('')}}><X size={15}/></button>}</div>}
    <div className="md-panes">
      {side && !large && view!=='source' && <aside className="md-side">
        <div className="md-switch">
          <button aria-pressed={side==='outline'} onClick={()=>setSide('outline')}><ListTree size={15}/>大纲</button>
          <button aria-pressed={side==='blocks'} onClick={()=>setSide('blocks')}><Plus size={15}/>组件</button>
        </div>
        {side==='outline' ? <>
          {!headings.length && <p>添加标题后会显示在这里。</p>}
          {headings.map(b=><button className="md-outline" key={b.start} title={visibleText(b.fields[0])}
            style={{paddingInlineStart:8+(b.level!-1)*12}} data-md-outline={b.start} onClick={()=>jump(b)}>
            {visibleText(b.fields[0])||'空标题'}</button>)}
        </>:<div className="md-components">
          {components.map(([id,label,Icon])=><button key={id} data-md-component={id} draggable={visual}
            disabled={readOnly} title={readOnly?'只读预览':visual?'点击或拖到正文':'插入源码'}
            onDragStart={e=>{e.dataTransfer.setData(dragType,id);e.dataTransfer.effectAllowed='copy'}}
            onClick={()=>component(id)}><Icon size={16}/>{label}</button>)}
        </div>}
      </aside>}
      <div className="md-source" hidden={!source}>{props.source}</div>
      {view!=='source' && <div className="md-canvas" ref={canvas} data-md-mode={view}>
        <article className="md-page">{blocks.map(render)}</article>
      </div>}
    </div>
    {active && modal()}
  </section>
}
