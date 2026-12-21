import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { LockKeyhole } from 'lucide-react'
import { escapeField, letters, types, validation, type Column, type Row, type Sort } from '../../../../packages/table/src'

export type Point = { r:number, c:number }
export type Range = { start:Point, end:Point }
export function bounds({start,end}:Range) {
  return { top:Math.min(start.r,end.r), bottom:Math.max(start.r,end.r),
    left:Math.min(start.c,end.c), right:Math.max(start.c,end.c) }
}

const rowHeight=34, head=40, gutter=60
const clampWidth=(w:number)=>Math.round(Math.min(640,Math.max(100,w)))
const range=(from:number,to:number)=>Array.from({length:to-from},(_,i)=>i+from)

type Props = {
  active:boolean, rows:Row[], columns:Column[], sort?:Sort, frozen:boolean,
  indices:Map<string,number>, selection:Range, select:(start:Point,end?:Point)=>void,
  commit:(value:string)=>boolean, paste:(text:string)=>void, clear:()=>void, editColumn:()=>void,
  field:RefObject<HTMLTextAreaElement|null>, notice:(s:string)=>void,
}
export default function Viewport({
  active,rows,columns,sort,frozen,indices,selection,select,commit,paste,clear,editColumn,field,notice,
}:Props) {
  const scroll=useRef<HTMLDivElement>(null)
  const [view,setView]=useState({x:0,y:0,w:0,h:0})
  const [widths,setWidths]=useState(new Map<string,number>())
  const [draft,renderDraft]=useState<string>()
  const pending=useRef<string>(undefined)
  function setDraft(next?:string) {
    // Blur and the native save command may run before React repaints the field.
    pending.current=next
    renderDraft(next)
  }
  const editing=draft!==undefined
  const {start,end}=selection, {r,c}=end
  const area=bounds(selection)
  const cell=rows[r], column=columns[c]
  const value=cell && column ? cell.cells[column.id] : undefined
  const resize=useRef<{x:number,initial:number}|null>(null)
  const dragging=useRef(false)
  const composing=useRef(false)
  const offsets=useMemo(()=>{
    const x=[gutter]
    for (const col of columns) x.push(x.at(-1)!+(widths.get(col.id) ?? 188))
    return x
  },[columns,widths])
  const top=head+rowHeight*r, left=offsets[c], right=offsets[c+1]

  function measure() {
    const el=scroll.current!
    if (!el.clientWidth || !el.clientHeight) return // Keep this tab's last visible viewport.
    setView({x:el.scrollLeft,y:el.scrollTop,w:el.clientWidth,h:el.clientHeight})
  }
  useLayoutEffect(()=>{
    const observer=new ResizeObserver(measure)
    observer.observe(scroll.current!)
    measure()
    return ()=>observer.disconnect()
  },[])
  useLayoutEffect(()=>{
    if (!active || document.activeElement?.closest('.tab-list')) return
    field.current?.focus({preventScroll:true})
  },[active,field])
  useLayoutEffect(()=>{
    const el=scroll.current!
    if (!active || !el.clientWidth || !cell || !column) return
    const margin=frozen ? head : 0
    if (top<el.scrollTop+margin) el.scrollTop=top-margin
    if (top+rowHeight>el.scrollTop+el.clientHeight) el.scrollTop=top+rowHeight-el.clientHeight
    if (left<el.scrollLeft+gutter) el.scrollLeft=left-gutter
    if (right>el.scrollLeft+el.clientWidth) el.scrollLeft=right-el.clientWidth
  },[top,left,right,r,c])
  useLayoutEffect(()=>{
    if (!editing || !active) return
    function localHistory(e:Event) {
      e.stopImmediatePropagation()
      document.execCommand((e as CustomEvent<boolean>).detail?'redo':'undo')
    }
    window.addEventListener('xb-history',localHistory,true)
    return ()=>window.removeEventListener('xb-history',localHistory,true)
  },[editing,active])

  function focus() { field.current?.focus({preventScroll:true}) }
  // Place the initial caret in the same commit that installs the value.
  // A frame callback would collapse a selection already made by the user.
  const positionAtEnd=useRef(false)
  useLayoutEffect(()=>{
    if(!positionAtEnd.current)return
    positionAtEnd.current=false
    const el=field.current
    if(el&&editing&&active)el.setSelectionRange(el.value.length,el.value.length)
  })
  function begin() {
    if (!column || !cell) return
    if (column.locked) { notice('本列已锁定，请在列设置中解锁');return }
    positionAtEnd.current=true
    setDraft(value ?? '')
    focus()
  }
  function finish() {
    if (composing.current) {
      notice('请先完成输入法选词，再保存')
      return false
    }
    const next=pending.current
    if (next===undefined) return true
    if (next!==value && !commit(next)) {
      notice('单元格尚未提交，请检查内容后重试')
      return false
    }
    setDraft(undefined)
    notice('')
    return true
  }
  useLayoutEffect(()=>{
    if (!active) return
    function beforeSave(e:Event) {
      if (!finish()) e.preventDefault()
    }
    window.addEventListener('xb-commit',beforeSave)
    return ()=>window.removeEventListener('xb-commit',beforeSave)
  })
  function key(e:KeyboardEvent<HTMLTextAreaElement>) {
    if (e.nativeEvent.isComposing || composing.current || e.keyCode===229) return
    const ctrl=e.ctrlKey||e.metaKey
    if (ctrl && e.key.toLowerCase()==='a' && !editing) {
      e.preventDefault()
      select({r:0,c:0},{r:rows.length-1,c:columns.length-1})
      return
    }
    if (ctrl || e.altKey) return
    if (e.key==='Escape') {
      e.preventDefault();e.stopPropagation();setDraft(undefined);select(end);return
    }
    if (e.key==='Enter' || e.key==='Tab') {
      if (!cell || !column) return
      if (e.key==='Tab' && !editing && ((e.shiftKey && !r && !c) ||
          (!e.shiftKey && c===columns.length-1 && r===rows.length-1))) return
      e.preventDefault()
      if (!finish()) return
      const delta=e.shiftKey?-1:1
      if (e.key==='Enter') select({r:r+delta,c})
      else {
        const n=Math.max(0,Math.min(rows.length*columns.length-1,r*columns.length+c+delta))
        select({r:Math.floor(n/columns.length),c:n%columns.length})
      }
      return
    }
    if (editing) return
    if (e.key==='F2') {e.preventDefault();begin();return}
    if (e.key==='Backspace'||e.key==='Delete') {e.preventDefault();clear();return}
    const moves:Record<string,Point>={
      ArrowLeft:{r,c:c-1},ArrowRight:{r,c:c+1},ArrowUp:{r:r-1,c},ArrowDown:{r:r+1,c},
      Home:{r,c:0},End:{r,c:columns.length-1},
      PageUp:{r:r-Math.max(1,Math.floor((view.h-head)/rowHeight)),c},
      PageDown:{r:r+Math.max(1,Math.floor((view.h-head)/rowHeight)),c},
    }
    if (Object.hasOwn(moves,e.key)) {
      e.preventDefault()
      select(e.shiftKey?start:moves[e.key],moves[e.key])
    }
  }

  // Only mount the viewport plus a small buffer on each axis.
  let first=0,last=columns.length
  while (first<last-1 && offsets[first+1]<view.x-220) first++
  while (last>first && offsets[last-1]>view.x+view.w+220) last--
  const cols=range(first,last)
  const lines=range(Math.max(0,Math.floor((view.y-head)/rowHeight)-5),
    Math.min(rows.length,Math.ceil((view.y+view.h)/rowHeight)+5))
  const boundsFor=(i:number)=>({left:offsets[i],width:offsets[i+1]-offsets[i]})
  function width(id:string,w:number) {setWidths(prev=>new Map(prev).set(id,clampWidth(w)))}
  return <div ref={scroll} className="grid-scroll" data-testid="table-viewport" onScroll={measure}
    role="grid" aria-label="表格" aria-rowcount={rows.length+1} aria-colcount={columns.length+1}>
    <div className="grid-sheet" style={{width:offsets.at(-1),height:head+rows.length*rowHeight}}>
      <div className="grid-head" role="row" style={{height:head,position:frozen?'sticky':'relative'}}>
        <button className="grid-number" style={{width:gutter}} aria-label="全选"
          onClick={()=>{select({r:0,c:0},{r:rows.length-1,c:columns.length-1});focus()}}>#</button>
        {cols.map(i=>{
          const col=columns[i], w=offsets[i+1]-offsets[i]
          return <div role="columnheader" key={col.id} style={boundsFor(i)} className="grid-heading"
            aria-colindex={i+2} aria-selected={i>=area.left && i<=area.right}
            aria-sort={sort?.id!==col.id?'none':sort.direction===1?'ascending':'descending'}>
            <button title={col.name+' · '+types[col.type]+'，双击设置'}
              onClick={()=>{select({r:rows.length-1,c:i},{r:0,c:i});focus()}} onDoubleClick={editColumn}>
              <span>{col.name||'（空列名）'}</span>
              {col.required && '*'}{col.locked && <LockKeyhole size={13}/>}
              {sort?.id===col.id && (sort.direction===1?'↑':'↓')}<small>{types[col.type]}</small>
            </button>
            <div className="grid-resize" role="separator" aria-orientation="vertical" tabIndex={0}
              aria-label={'调整列宽 '+col.name} aria-valuenow={w} aria-valuemin={100} aria-valuemax={640}
              onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);resize.current={x:e.clientX,initial:w}}}
              onPointerMove={e=>{if (resize.current) width(col.id,resize.current.initial+e.clientX-resize.current.x)}}
              onLostPointerCapture={()=>{resize.current=null}}
              onDoubleClick={()=>width(col.id,188)}
              onKeyDown={e=>{if (['ArrowLeft','ArrowRight'].includes(e.key)) {
                e.preventDefault();width(col.id,w+(e.key==='ArrowLeft'?-12:12))
              }}}/>
          </div>
        })}
      </div>
      {lines.map(j=>{
        const row=rows[j], num=indices.get(row.id)!
        return <div key={row.id} role="row" className="grid-row" aria-rowindex={j+2}
          style={{top:head+j*rowHeight,height:rowHeight}}>
          <button className="grid-number" style={{width:gutter}} tabIndex={-1} aria-label={'选中源行 '+num}
            aria-pressed={j>=area.top && j<=area.bottom}
            onClick={()=>{select({r:j,c:columns.length-1},{r:j,c:0});focus()}}>{num}</button>
          {cols.map(i=>{
            const col=columns[i], v=row.cells[col.id], error=validation(col,v)
            const addr=letters(i)+num
            const selected=j>=area.top && j<=area.bottom && i>=area.left && i<=area.right
            return <div key={col.id} className="grid-cell" data-cell={addr} data-current={j===r&&i===c}
              role="gridcell" aria-colindex={i+2} aria-invalid={!!error} aria-selected={selected}
              aria-readonly={!!col.locked} style={boundsFor(i)}
              title={addr+' · '+(error?error+' · ':'')+(v===undefined?'缺失':v===''?'空字符串':v)}
              onMouseDown={e=>{
                if (e.button!==0) return
                e.preventDefault()
                if (editing && !finish()) return
                focus();dragging.current=true
                select(e.shiftKey?start:{r:j,c:i},{r:j,c:i})
              }}
              onMouseEnter={e=>{if (dragging.current && e.buttons===1) select(start,{r:j,c:i})
                else dragging.current=false}}
              onMouseUp={()=>{dragging.current=false}} onDoubleClick={begin}>
              {error && <b>!</b>}{v===''?<small>""</small>:v}
            </div>
          })}
        </div>
      })}
      <textarea ref={field} aria-label="单元格内容" data-testid="table-cell-editor" className="grid-entry"
        style={{...boundsFor(c),top,height:editing?Math.max(rowHeight,Math.min(120,(draft.split('\n').length*22+12))):rowHeight}}
        data-editing={editing} spellCheck={false} value={draft??''}
        onKeyDown={key} onBlur={finish}
        onCompositionStart={()=>{composing.current=true}} onCompositionEnd={()=>{composing.current=false}}
        onChange={e=>{
          if (!column || !cell) notice('请先添加行列或清除筛选')
          else if (column.locked) notice('本列已锁定，请在列设置中解锁')
          else setDraft(e.target.value)
        }}
        onPaste={e=>{if (!editing) {e.preventDefault();paste(e.clipboardData.getData('text/plain'))}}}
        onCopy={e=>{
          if (editing) return
          e.preventDefault()
          const selected=columns.slice(area.left,area.right+1)
          e.clipboardData.setData('text/plain',rows.slice(area.top,area.bottom+1).map(row=>
            selected.map(col=>escapeField(row.cells[col.id]??'','\t')).join('\t')).join('\n'))
        }}/>
    </div>
  </div>
}
