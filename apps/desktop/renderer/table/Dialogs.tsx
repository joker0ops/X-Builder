import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  encodeNative, exportDelimited, types, validation,
  type Column, type Delimited, type Row, type Table,
} from '../../../../packages/table/src'
import type { EditorProps } from '../adapter'
import { markdownTable } from '../../../../packages/markdown/src/table'

export function Modal({ title, children, close }: { title:string, children:ReactNode, close:()=>void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(()=>{
    const el=ref.current!
    el.showModal()
    return ()=>el.close()
  },[])
  return <dialog className="grid-dialog" ref={ref} aria-label={title}
    onCancel={e=>{e.preventDefault();close()}}>
    <h2>{title}</h2>
    {children}
  </dialog>
}

export function Actions({ close, label, disabled }: { close:()=>void, label:string, disabled?:boolean }) {
  return <div className="grid-controls">
    <button type="button" onClick={close}>取消</button>
    <button className="grid-submit" type="submit" disabled={disabled}>{label}</button>
  </div>
}

export function ColumnDialog({ column, native, header, apply, close }: {
  column:Column, native:boolean, header:boolean, apply:(column:Column)=>void, close:()=>void,
}) {
  const [c,update]=useState(column)
  const [options,setOptions]=useState(c.enum?.join('\n') ?? '')
  const next = {...c, enum:c.type==='enum' ? options.split('\n').filter(Boolean) : c.enum}
  const invalid = next.default!==undefined && validation(next,next.default)
  return <Modal title="列设置" close={close}>
    <form onSubmit={e=>{e.preventDefault();apply(next)}}>
      <label>列名<input value={c.name} onChange={e=>update({...c,name:e.target.value})}
        disabled={!header}/></label>
      {native ? <>
        <label>列类型<select value={c.type} onChange={e=>update({...c,type:e.target.value as Column['type']})}>
          {Object.entries(types).map(([id,label])=><option key={id} value={id}>{label}</option>)}
        </select></label>
        {c.type==='enum' && <label>枚举值<textarea required placeholder="每行一项"
          value={options} onChange={e=>setOptions(e.target.value)}/></label>}
        <label>字符上限<input type="number" min={1} max={Number.MAX_SAFE_INTEGER} placeholder="不限"
          value={c.length ?? ''} onChange={e=>update({...c,length:e.target.valueAsNumber || undefined})}/></label>
        <label><input type="checkbox" checked={c.default!==undefined}
          onChange={e=>update({...c,default:e.target.checked?'':undefined})}/>新增行使用默认值</label>
        {c.default!==undefined && <label>默认值<textarea value={c.default}
          onChange={e=>update({...c,default:e.target.value})}/></label>}
        {invalid && <p role="alert">默认值{invalid}</p>}
        <label><input type="checkbox" checked={!!c.required} onChange={e=>update({...c,required:e.target.checked})}/>必填</label>
        <label><input type="checkbox" checked={!!c.locked} onChange={e=>update({...c,locked:e.target.checked})}/>锁定本列内容</label>
        <p>列 ID · {column.id}　修改类型仅重新校验，保留原始输入。</p>
      </> : <p>CSV / TSV 使用文本列。{!header && '请先启用“首行列名”。'}如需类型与约束，导出原生表格后打开。</p>}
      <Actions close={close} label="应用" disabled={!!invalid || !header}/>
    </form>
  </Modal>
}

type Extension = 'xtable'|'csv'|'tsv'|'md'
export function ExportDialog({ table, rows, source, tab, exportFile, close }: {
  table:Table, rows:Row[], source?:Delimited, close:()=>void,
} & Pick<EditorProps,'tab'|'exportFile'>) {
  const [ext,setExt]=useState<Extension>(source?'xtable':'csv')
  const [visible,setVisible]=useState(false)
  const [safe,setSafe]=useState(true)
  const [header,setHeader]=useState(source?.header ?? true)
  const [bom,setBom]=useState(tab.bom)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const target=visible ? {...table,rows} : table
  const eol=tab.eol==='CRLF'?'\r\n':tab.eol==='CR'?'\r':'\n'
  const out=ext==='xtable'||ext==='md' ? undefined : exportDelimited(target,ext==='csv'?',':'\t',safe,header,eol)
  const markdown=ext==='md'
  const empty=markdown && !table.columns.length
  const constraints=table.columns.filter(c=>c.locked||c.type!=='text'||c.required||c.default!==undefined||c.length||c.enum)
  return <Modal title="导出表格" close={close}>
    <form onSubmit={async e=>{
      e.preventDefault()
      setBusy(true)
      try {
        const data=ext==='xtable' ? encodeNative(target) :
          (bom?'\uFEFF':'')+(out?.text??markdownTable(target)).replace(/\r\n|\n|\r/g,eol)
        if (await exportFile(ext,data)) close()
        else setError('未导出。请检查目标文件或取消操作。')
      } catch (err) { setError(String(err)) }
      finally { setBusy(false) }
    }}>
      <label>导出格式<select value={ext} onChange={e=>setExt(e.target.value as Extension)}>
        <option value="xtable">原生表格 .xtable</option>
        <option value="csv">CSV · 逗号</option><option value="tsv">TSV · 制表符</option>
        <option value="md">Markdown 表格 .md</option>
      </select></label>
      <label><input type="checkbox" checked={visible} onChange={e=>setVisible(e.target.checked)}/>仅可见行</label>
      <p>{target.rows.length} 行 · {visible?'按视图排序':'全部行按源顺序'} · 列按源顺序</p>
      {out || markdown ? <>
        {!markdown && <label><input type="checkbox" checked={header} onChange={e=>setHeader(e.target.checked)}/>包含列名</label>}
        <label><input type="checkbox" checked={bom} onChange={e=>setBom(e.target.checked)}/>UTF-8 BOM</label>
        <p>文本格式无法保留行列 ID、列约束、引用关系、资源和视图设置。空缺与空串将合并。需要保留类型时请导出原生表格。</p>
        {!!constraints.length && <p>受影响的列 · {constraints.map(c=>c.name+'（'+types[c.type]+'）').join('、')}</p>}
        {markdown && <p>包含列名，转义 Markdown 标记。换行和首尾空白写为数字字符引用。公式按原始文本保留。</p>}
        {empty && <p role="alert">请先添加列。</p>}
        {out && <label><input type="checkbox" checked={safe} onChange={e=>setSafe(e.target.checked)}/>安全导出，给公式形文本添加单引号</label>}
        {!!out?.differences.length && <>
          <p className="grid-warning">{out.differences.length} 个公式形字段 · {safe?'将按下方差异修改副本':'保持原文，其他表格应用可能执行公式'}</p>
          <div className="grid-detail">{out.differences.join('\n')}</div>
        </>}
      </> : <p>保留列定义、原始字符串、空缺和行列 ID。CSV / TSV 的所有列按文本导入。</p>}
      {error && <p role="alert">{error}</p>}
      <Actions close={close} label={busy?'导出中…':'导出'} disabled={busy || empty}/>
    </form>
  </Modal>
}
