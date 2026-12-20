import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowDownAZ, ArrowUpAZ, Columns3, Download, Plus, Rows3, Search, Settings2, Snowflake, Trash2 } from 'lucide-react'
import {
  checkDecision, decisionTable, dictionaryTable, encodeNative, isDecisionTable, letters, matches,
  newColumn, newRow, parseNative, planEdits, planPaste,
  readDelimited, records, removeColumn, types, validation, visibleRows, writeDelimited,
  type Column, type Delimited, type Edit, type Filter, type Sort, type Table,
} from '../../../../packages/table/src'
import type { EditorProps } from '../adapter'
import { Actions, ColumnDialog, ExportDialog, Modal } from './Dialogs'
import Viewport, { bounds, type Point } from './Viewport'
import './table.css'

type Sheet = { table:Table, source?:Delimited }
function parse(text:string, name:string, header:boolean):Sheet | { error:string } {
  try {
    if (/\.[ct]sv$/i.test(name)) {
      const source=readDelimited(text,/\.csv$/i.test(name)?',':'\t',header)
      return {table:source.table,source}
    }
    return {table:parseNative(text)}
  } catch (e) { return {error:e instanceof Error?e.message:String(e)} }
}

export default function TableEditor(props:EditorProps) {
  const {tab,active,input,text}=props
  const [raw,setRaw]=useState(false)
  const [header,setHeader]=useState(true)
  // The workspace updates the shared textarea synchronously, before its IPC echo.
  const [pending,setPending]=useState<string>()
  const current=pending!==undefined && input.current?.value===pending ? pending : text
  const sheet=useMemo(()=>parse(current,tab.name,header),[current,tab.name,header])
  const invalid='error' in sheet
  const showSource=raw || invalid
  useLayoutEffect(()=>{
    if (text===pending || input.current?.value!==pending) setPending(undefined)
  },[text,tab.generation])
  useLayoutEffect(()=>{
    if (!active) return
    const reveal=()=>setRaw(true)
    window.addEventListener('xb-source',reveal)
    return ()=>window.removeEventListener('xb-source',reveal)
  },[active])
  useLayoutEffect(()=>{if (invalid && active) setRaw(true)},[invalid,active])
  function save(next:Table) {
    if (!active || invalid || input.current?.value!==current) return false
    const nextText=sheet.source ? writeDelimited(next,sheet.source).replace(/\r\n?/g,'\n') : encodeNative(next)
    if (nextText!==current) {
      props.change(nextText)
      if (input.current.value!==nextText) return false
      setPending(nextText)
    }
    return true
  }
  return <div className="grid-editor">
    <div className="grid-modes">
      <button onClick={()=>setRaw(false)} aria-pressed={!showSource} disabled={invalid}
        title={invalid?'请先修复源码':'编辑表格'} data-testid="table-visual">表格</button>
      <button onClick={()=>{setRaw(true);requestAnimationFrame(()=>input.current?.focus())}}
        aria-pressed={showSource} data-testid="table-source">源码</button>
      {invalid ? <span className="grid-warning" role="alert">{sheet.error}</span> :
        sheet.source ? <>
          <span>UTF-8{tab.bom?' BOM':''} · {sheet.source.separator===','?'逗号':'制表符'} · 双引号</span>
          <label><input type="checkbox" checked={header} onChange={e=>setHeader(e.target.checked)}/>首行列名</label>
          {!!sheet.source.warnings.length && <button className="grid-warning"
            title={sheet.source.warnings.map(w=>w.message).join('\n')}
            onClick={()=>{
              const line=sheet.source!.warnings[0].line
              const at=current.split('\n',line-1).reduce((sum,v)=>sum+v.length+1,0)
              setRaw(true)
              requestAnimationFrame(()=>props.select(at,at+current.slice(at).split('\n',1)[0].length))
            }}>{sheet.source.warnings[0].message} · 共 {sheet.source.warnings.length} 处</button>}
        </> : <span>原生表格 · {sheet.table.rows.length} 行 × {sheet.table.columns.length} 列</span>}
      <button className="grid-template" onClick={()=>window.desktop.createDocument('table',encodeNative(dictionaryTable()))}>
        <Plus size={14}/>新建词典
      </button>
      <button onClick={()=>window.desktop.createDocument('table',encodeNative(decisionTable()))}>
        <Plus size={14}/>新建决策表
      </button>
    </div>
    <div className="grid-source" hidden={!showSource}>{props.source}</div>
    {!invalid && <Grid key={tab.generation} {...sheet} {...{tab,save,header}} selectSource={showSource}
      active={active&&!showSource} exportFile={props.exportFile}/>}
  </div>
}

type Preview = {
  title:string, detail:string, next?:Table, submit?:string, retry?:string,
}
type Pos={row?:string, col?:string}
type GridProps=Sheet & Pick<EditorProps,'tab'|'active'|'exportFile'> & {
  save:(next:Table)=>boolean, header:boolean, selectSource:boolean,
}
function Grid({table,source,header,selectSource,active,tab,exportFile,save}:GridProps) {
  const [sort,setSort]=useState<Sort>()
  const [filter,setFilter]=useState<Filter>()
  const [order,setOrder]=useState<string[]>([])
  const [frozen,setFrozen]=useState(true)
  const [checking,setChecking]=useState(false)
  const decision=!source && isDecisionTable(table)
  const findings=useMemo(()=>active && checking && decision ? checkDecision(table) : [],[table,active,checking,decision])
  const [selection,setSelection]=useState<[Pos,Pos]>([{},{}])
  const [message,notice]=useState('')
  const [added,setAdded]=useState<string>()
  const [dialog,setDialog]=useState<'column'|'export'|'fill'|'find'|'preview'>()
  const [preview,setPreview]=useState<Preview>()
  const [search,setSearch]=useState('')
  const [replacement,setReplacement]=useState('')
  const [fill,setFill]=useState('')
  const [retry,setRetry]=useState<string>()
  const field=useRef<HTMLTextAreaElement>(null)
  const indices=useMemo(()=>new Map(table.rows.map((row,i)=>[row.id,i+1])),[table])
  const positions=useMemo(()=>new Map(table.columns.map((col,i)=>[col.id,i])),[table])
  const filtered=!!filter?.query && positions.has(filter.id)
  const rows=useMemo(()=>visibleRows(table,sort,filtered?filter:undefined),[table,sort,filter,filtered])
  const columns=useMemo(()=>{
    if (!order.length) return table.columns
    const seen=new Set(order)
    return [...order.filter(id=>positions.has(id)).map(id=>table.columns[positions.get(id)!]),
      ...table.columns.filter(col=>!seen.has(col.id))]
  },[table,order,positions])
  const viewRows=useMemo(()=>new Map(rows.map((r,i)=>[r.id,i])),[rows])
  const viewCols=useMemo(()=>new Map(columns.map((c,i)=>[c.id,i])),[columns])
  const point=(pos:Pos)=>({r:viewRows.get(pos.row!)??0,c:viewCols.get(pos.col!)??0})
  const [start,end]=selection.map(point)
  const area=bounds({start,end})
  const row=rows[end.r], column=columns[end.c]
  const value=row && column ? row.cells[column.id] : undefined
  const warning=column && row && validation(column,value)
  const addr=column && row ? letters(positions.get(column.id)!)+indices.get(row.id) : '—'
  const filterId=filter && positions.has(filter.id)?filter.id:column?.id
  function focus() { requestAnimationFrame(()=>field.current?.focus({preventScroll:true})) }
  function select(a:Point,b:Point=a) {
    const at=({r,c}:Point)=>({
      row:rows[Math.max(0,Math.min(rows.length-1,r))]?.id,
      col:columns[Math.max(0,Math.min(columns.length-1,c))]?.id,
    })
    setSelection([at(a),at(b)]);notice('')
  }
  function close() { setDialog(undefined);setPreview(undefined);focus() }
  function confirm(p:Preview) {setPreview(p);setDialog('preview')}
  function apply(next:Table) {
    if (!save(next)) {notice('内容已变化，请重新操作');close();return}
    notice('');close()
  }
  function reset() {setSort(undefined);setFilter(undefined);setOrder([]);focus()}
  function addRow() {
    const i=row?indices.get(row.id)!:table.rows.length
    const item=newRow(table.columns)
    const id=source?'r'+(i+1):item.id
    const pos={row:id,col:column?.id}
    setSelection([pos,pos]);setAdded(id)
    const next=[...table.rows]
    next.splice(i,0,item)
    // A text document without a header needs at least one physical cell.
    if (source && !table.columns.length) apply({...table,columns:[newColumn(0)],rows:next})
    else apply({...table,rows:next})
  }
  function addColumn() {
    const i=table.columns.length
    const col=newColumn(i)
    const id=source?'c'+(i+1):col.id
    const pos={row:row?.id??(source?'r1':undefined),col:id}
    setSelection([pos,pos])
    const next={...table,columns:[...table.columns,col]}
    if (source && !header && !next.rows.length) next.rows=[newRow(next.columns)]
    apply(next)
  }
  function deleteColumn() {
    const {affected,references,next}=removeColumn(table,column)
    const reason=column.locked?'请先解锁本列。':source && columns.length===1 && table.rows.length?
      '文本表至少需要一列，请先删除所有行。':''
    confirm({title:'删除列「'+column.name+'」',submit:'删除列',next:reason?undefined:next,
      detail:'列 ID · '+column.id+'，影响 '+affected+' 行，可一次撤销。\n本列文档引用 '+references.length+
        ' 项。未检查其他文档的入边。\n'+references.join('\n')+'\n'+reason})
  }
  function deleteRows() {
    const targets=new Set(rows.slice(area.top,area.bottom+1))
    const locked=table.columns.filter(col=>col.locked)
    confirm({title:'删除选中行',submit:'删除行',detail:'仅删除可见的 '+targets.size+' 行，可一次撤销。'+
      (locked.length?'\n请先解锁列 '+locked.map(c=>c.name).join('、'):''),
      next:locked.length?undefined:{...table,rows:table.rows.filter(r=>!targets.has(r))}})
  }
  function move(offset:number) {
    const ids=columns.map(c=>c.id)
    ids.splice(end.c,1);ids.splice(end.c+offset,0,column.id)
    setOrder(ids);focus()
  }
  function batch(title:string,plan:ReturnType<typeof planEdits>,detail='') {
    const {targets,errors,locks,next,count}=plan
    const lines=[detail,'按源坐标修改 '+count+' 格 · '+targets.join('、')]
    if (filtered) lines.push('跳过隐藏源行 · '+table.rows.filter(r=>!viewRows.has(r.id)).map(r=>indices.get(r.id)).join('、'))
    if (locks.length) lines.push('以下单元格已锁定，整批未写入 · '+locks.join('、'))
    if (errors.length) lines.push('类型冲突，确认后保留输入并标记\n'+errors.join('\n'))
    confirm({title,detail:lines.filter(Boolean).join('\n'),next:count?next:undefined})
  }
  function paste(text:string) {
    try {
      const matrix=records(text,'\t').result.map(row=>row.values)
      const plan=planPaste(table,rows,columns,end.r,end.c,matrix,filtered)
      batch('粘贴预览',plan,'扩展 '+plan.addRows+' 行、'+plan.addCols+' 列 · 目标行 '+plan.targetRows.join('、'))
    } catch (e) {
      confirm({title:'无法粘贴',detail:e instanceof Error?e.message:String(e),
        retry:filtered && String(e).includes('可见行不足')?text:undefined})
    }
  }
  useLayoutEffect(()=>{if (retry!==undefined && !filtered) {setRetry(undefined);paste(retry)}},[retry,filtered])
  function fillArea(v?:string) {
    const edits:Edit[]=[]
    for (let i=area.top;i<=area.bottom && rows[i];i++)
      for (let j=area.left;j<=area.right && columns[j];j++)
        edits.push({row:rows[i],column:columns[j],value:v})
    if (!edits.length) return
    const plan=planEdits(table,edits)
    if (v===undefined && edits.length===1 && plan.next) apply(plan.next)
    else batch(v===undefined?'清除所选内容':'填充预览',plan)
  }
  function commit(v:string) {
    if (!row || !column || column.locked) return false
    const plan=planEdits(table,[{row,column,value:v}])
    return !!plan.next && save(plan.next)
  }
  const found=dialog==='find'?matches(rows,columns,search,replacement):[]
  function findNext() {
    const hit=found.find(edit=>{
      const r=viewRows.get(edit.row.id)!
      return r>end.r || (r===end.r && viewCols.get(edit.column.id)!>end.c)
    }) ?? found[0]
    if (hit) {select(point({row:hit.row.id,col:hit.column.id}));close()}
  }
  const hiddenNew=filtered && added && indices.has(added) && !viewRows.has(added)
  return <div className="grid-main" hidden={selectSource}>
    <div className="grid-tools" role="group" aria-label="表格操作">
      <button data-testid="table-add-row" title="在当前行之后新增行" onClick={addRow}><Rows3/><Plus/>行</button>
      <button data-testid="table-add-column" title="在末尾新增列" onClick={addColumn}><Columns3/><Plus/>列</button>
      <button disabled={!column} onClick={()=>setDialog('column')}><Settings2/>列设置</button>
      <button disabled={!row} onClick={deleteRows}><Trash2/>删行</button>
      <button disabled={!column} onClick={deleteColumn}>删列</button>
      <span/>
      <button disabled={!column || !row} onClick={()=>{setFill(value??'');setDialog('fill')}}>填充</button>
      <button onClick={()=>setDialog('find')}><Search/>查找替换</button>
      <button aria-pressed={frozen} onClick={()=>setFrozen(v=>!v)}><Snowflake/>冻结表头</button>
      <button onClick={()=>setDialog('export')} data-testid="table-export"><Download/>导出表格</button>
      {decision && <button aria-pressed={checking} onClick={()=>setChecking(!checking)}>规则检查</button>}
    </div>
    <div className="grid-tools grid-filter">
      <button title="将当前列左移，仅改变视图" disabled={!column||end.c===0} onClick={()=>move(-1)}>左移列</button>
      <button title="将当前列右移，仅改变视图" disabled={!column||end.c===columns.length-1} onClick={()=>move(1)}>右移列</button>
      {([1,-1] as const).map(direction=><button key={direction} disabled={!column}
        aria-pressed={!!column && sort?.id===column.id && sort.direction===direction}
        onClick={()=>{setSort({id:column.id,direction});focus()}}>
        {direction===1?<ArrowDownAZ/>:<ArrowUpAZ/>}{direction===1?'升序':'降序'}</button>)}
      <button disabled={!sort} onClick={()=>setSort(undefined)}>取消排序</button>
      <select aria-label="筛选列" disabled={!columns.length} value={filterId??''}
        onChange={e=>setFilter({id:e.target.value,query:filter?.query??''})}>
        {columns.map(c=><option key={c.id} value={c.id}>{c.name||'（空列名）'}</option>)}
      </select>
      <input aria-label="筛选内容" placeholder="筛选包含…" disabled={!columns.length}
        value={filtered?filter!.query:''} onChange={e=>setFilter({id:filterId,query:e.target.value})}/>
      <button onClick={reset}>恢复源视图</button>
    </div>
    <div className="grid-info">
      <strong>{addr}</strong>
      {column && <span>{types[column.type]}{column.locked?' · 已锁定':''}</span>}
      <span>{rows.length}/{table.rows.length} 行</span>
      {hiddenNew && <button onClick={()=>{setFilter(undefined);setAdded(undefined);focus()}}>显示新行</button>}
      <span className={message||warning?'grid-warning':''} aria-live="polite">{message || warning ||
        (!row||!column ? filtered?'没有匹配的行':'添加行或列以开始编辑' :
          value===undefined?'缺失 · 双击或 F2 编辑':value===''?'空字符串':value)}</span>
    </div>
    {decision && checking && <section className="grid-rules" aria-label="决策表规则检查">
      <p>检查全部源行的互斥与覆盖，忽略优先级。任一行填写取值域，如 0..100 或 红,黄,绿。
        条件可用闭区间、整数比较、枚举列表或 *。外部条件请人工复核。</p>
      <div aria-live="polite">{findings.length ? '共 '+findings.length+' 项，以下显示前 100 项' : '已覆盖全部取值，条件互斥'}</div>
      {findings.slice(0,100).map((f,i)=><div key={i} className="grid-warning">
        {f.kind==='conflict'?'冲突反例':f.kind==='gap'?'漏项反例':'人工复核'}
        {f.witness!==undefined && ' · 取值 '+f.witness} · {f.detail}
        {f.rows.length>0 && '（源行 '+f.rows.join('、')+'）'}
      </div>)}
    </section>}
    <Viewport {...{active,rows,columns,sort,frozen,indices,select,commit,paste,field,notice}}
      selection={{start,end}} clear={()=>fillArea(source?'':undefined)} editColumn={()=>setDialog('column')}/>
    {active && dialog==='column' && column &&
      <ColumnDialog column={column} native={!source} header={!source||header} close={close}
        apply={col=>apply({...table,columns:table.columns.map(c=>c.id===col.id?col:c)})}/>}
    {active && dialog==='export' && <ExportDialog {...{table,rows,source,tab,exportFile,close}}/>}
    {active && dialog==='fill' && <Modal title="填充选区" close={close}>
      <form onSubmit={e=>{e.preventDefault();fillArea(fill)}}>
        <p>仅填充可见的选中单元格。可拖动框选，或单击表头选中整列。</p>
        <label>填充值<textarea value={fill} onChange={e=>setFill(e.target.value)}/></label>
        <Actions close={close} label="预览填充"/>
      </form>
    </Modal>}
    {active && dialog==='find' && <Modal title="查找替换" close={close}>
      <form onSubmit={e=>{e.preventDefault();findNext()}}>
        <label>查找内容<input value={search} onChange={e=>setSearch(e.target.value)}/></label>
        <label>替换内容<input value={replacement} onChange={e=>setReplacement(e.target.value)}/></label>
        <p>仅查找可见行，区分大小写。匹配 {found.length} 格。</p>
        <button type="button" disabled={!found.length} onClick={()=>batch('替换预览',planEdits(table,found),
          JSON.stringify(search)+' → '+JSON.stringify(replacement))}>预览全部替换</button>
        <Actions close={close} label="查找下一个" disabled={!found.length}/>
      </form>
    </Modal>}
    {active && dialog==='preview' && preview && <Modal title={preview.title} close={close}>
      <form onSubmit={e=>{
        e.preventDefault()
        if (preview.next) apply(preview.next)
        else if (preview.retry) {setFilter(undefined);setRetry(preview.retry)}
      }}>
        <div className="grid-detail">{preview.detail}</div>
        <Actions close={close} label={preview.retry?'清除筛选并预览':preview.submit??'确认写入'}
          disabled={!preview.next&&!preview.retry}/>
      </form>
    </Modal>}
  </div>
}
