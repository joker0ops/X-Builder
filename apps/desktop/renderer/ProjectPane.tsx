import {useEffect,useRef,useState,type ReactNode,type DragEvent} from 'react'
import {ArrowRight,BookOpen,Boxes,Braces,ChevronRight,Ellipsis,FilePlus2,FileText,Folder,FolderOpen,FolderPlus,GitBranch,Import,Network,Plus,RefreshCw,Search,ShieldCheck,Table2,Trash2,Undo2,X} from 'lucide-react'
import {glossary,specs,type Doc,type Request,type ProjectView,type Relation} from '../../../packages/project/src/types'
import type {DeskState} from '../shared'
import './project.css'

type Run=(req:Request)=>Promise<boolean>
type Popup='files'|'map'|'access'|'trash'|'newFolder'|'newDoc'|'move'|'copy'|'options'
const title=(path:string)=>path===glossary?'业务词典':path.split('/').at(-1)!
const directory=(path:string)=>path.split('/').slice(0,-1).join('/')
const prefix=(path:string)=>path?path+'/':''
const location=(path:string)=>path.startsWith(specs+'/')?'规格文档 / '+path.slice(specs.length+1):path
const icon=(path:string)=>path===glossary?BookOpen:/\.xdiagram$/i.test(path)?Network:/\.jsonc?$/i.test(path)?Braces:/\.(xtable|csv|tsv)$/i.test(path)?Table2:FileText
function SymbolFor({path}:{path:string}){
  const Icon=icon(path)
  return <Icon size={16} className={Icon===Table2?'table':Icon===Braces?'json':Icon===Network?'diagram':'markdown'}/>
}
export function ProjectStart({recent=[]}:{recent:DeskState['recent']}){
  const run=window.desktop.project
  return <div className="pr-start">
    <div className="pr-flex"><b><Boxes size={17}/> 项目</b>
      <button data-testid="project-new" onClick={()=>run({action:'new'})}><Plus size={16}/>新建项目</button>
      <button data-testid="project-open" onClick={()=>run({action:'open'})}><FolderOpen size={16}/>打开项目</button>
      <button onClick={()=>run({action:'initialize'})}>在已有目录中建项</button>
    </div>
    {!!recent.length&&<div className="pr-recent">{recent.map(item=>
      <button title={item.root} key={item.root} onClick={()=>run({action:'recent',id:item.id,dest:item.root})}>
        <Folder size={14}/><b>{item.name}</b><span>{item.root}</span></button>)}</div>}
  </div>
}
function Modal({label,children,close,wide=false}:{label:string,children:ReactNode,close:()=>void,wide?:boolean}){
  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{const el=ref.current!;el.showModal();return ()=>el.close()},[])
  return <dialog ref={ref} aria-label={label} className={'pr-modal'+(wide?' pr-wide':'')} onCancel={close} onKeyDown={e=>e.stopPropagation()}>
    <div className="pr-flex pr-title"><strong>{label}</strong><button aria-label="关闭" onClick={close}><X size={18}/></button></div>
    {children}
  </dialog>
}
function Graph({p,focus,run,close}:{p:ProjectView,focus?:Doc,run:Run,close:()=>void}){
  const docs=p.docs.filter(d=>!d.deleted)
  const degree=new Map<string,number>()
  for(const e of p.edges)for(const id of [e.from,e.to])degree.set(id,(degree.get(id)??0)+1)
  const pick=docs.reduce((a,b)=>(degree.get(b.id)??0)>(degree.get(a.id)??0)?b:a,docs[0])
  const index=new Map(p.docs.map(d=>[d.id,d]))
  const [root,setRoot]=useState(focus?.id??pick.id)
  const [origin,setOrigin]=useState(''),[status,setStatus]=useState('')
  const [adding,setAdding]=useState(false)
  const [other,setOther]=useState(''),[relation,setRelation]=useState('依赖')
  const [source,setSource]=useState(''),[target,setTarget]=useState('')
  const [all,setAll]=useState(false)
  const [prompt,setPrompt]=useState('')
  const doc=(id:string)=>index.get(id)
  const center=doc(root)??pick
  const edges=p.edges.filter(e=>(!origin||origin===e.origin)&&(!status||e.status===status))
  const incoming=edges.filter(e=>e.to===root),outgoing=edges.filter(e=>e.from===root)
  const shown=all?edges:edges.filter(e=>e.to===root||e.from===root)
  const choose=(key:string)=>{setRoot(key);setAdding(false);setAll(false);setSource('');setTarget('');setPrompt('')}
  async function go(id:string,anchor=''){
    if(await run({action:'locate',id,target:anchor}))close()
  }
  function column(list:Relation[],side:'from'|'to'){
    return <div className="pr-col">
      <small>{side==='from'?'引用此文档':'此文档引用'} · {list.length}</small>
      {list.length===0?<span>暂无关系</span>:list.map(e=>{
        const item=doc(e[side])
        return <button className="pr-node" key={e.id} disabled={!item||!!item.deleted} data-state={e.status}
          onClick={()=>choose(e[side])} title={item?.path??e.detail}>
          {item?<SymbolFor path={item.path}/>:<X size={15}/>}<span>{item?title(item.path):e.detail}</span><small>{e.relation}</small>
        </button>
      })}
    </div>
  }
  const options=docs.map(d=><option key={d.id} value={d.id}>{location(d.path)}</option>)
  return <div data-testid="project-map">
    <div className="pr-flex pr-filters">
      <select aria-label="中心文档" value={root} onChange={e=>choose(e.target.value)}>{options}</select>
      <select aria-label="来源" value={origin} onChange={e=>setOrigin(e.target.value)}>
        <option value="">全部来源</option><option value="manual">手工建立</option><option value="parsed">来自原文</option></select>
      <select aria-label="状态" value={status} onChange={e=>setStatus(e.target.value)}>
        <option value="">全部状态</option><option value="ok">有效</option><option value="broken">断链</option><option value="stale">定位失效</option></select>
      <button onClick={()=>run({action:'rebuild'})}><RefreshCw size={14}/>重建</button>
      <button className="pr-primary" onClick={()=>{setOther(docs.find(d=>d.id!==root)?.id??root);setAdding(!adding)}}><Plus size={15}/>建立关系</button>
    </div>
    {adding&&<form className="pr-link" onSubmit={async e=>{
      e.preventDefault()
      if(await run({action:'link',id:root,source,other,target,relation})){setAdding(false);setSource('');setTarget('');setPrompt('');setStatus('');setOrigin('')}
      else setPrompt('请检查定位是否唯一，或是否已存在相同关系。')
    }}>
      <div className="pr-flex">
        <input aria-label="来源定位" value={source} onChange={e=>setSource(e.target.value)} placeholder="来源定位（选填）"/>
        <select aria-label="关系类型" value={relation} onChange={e=>setRelation(e.target.value)}>{['说明','依赖','实现','验证','术语','引用'].map(s=><option key={s}>{s}</option>)}</select>
        <select aria-label="目标文档" value={other} onChange={e=>{setOther(e.target.value);setTarget('')}}>{options}</select>
        {doc(other)?.path===glossary?<select aria-label="词条" value={target} onChange={e=>setTarget(e.target.value)}>
          <option value="">整本业务词典</option>{p.terms.map(t=><option key={t.id} value={t.id}>{t.domain} / {t.name} · {t.definition}</option>)}</select>
        :<input aria-label="目标定位" value={target} onChange={e=>setTarget(e.target.value)} placeholder="目标定位（选填）"/>}
        <button className="pr-primary">确认</button>
      </div>
      <small>留空关联整份文档。可填原文唯一片段、JSON Pointer、图元 ID、行 ID 或 行 ID::列 ID。</small>
      {prompt&&<p className="pr-warn">{prompt}</p>}
    </form>}
    <div className="pr-canvas">
      {column(incoming,'from')}<ArrowRight size={24}/>
      <button className="pr-node pr-center" title={center.path} onClick={()=>go(center.id)}>
        <SymbolFor path={center.path}/><span>{title(center.path)}</span></button>
      <ArrowRight size={24}/>{column(outgoing,'to')}
    </div>
    <div className="pr-flex pr-sub"><strong>{all?'全部关系':'直接关系'} · {shown.length}</strong>
      <button onClick={()=>setAll(!all)}>{all?'仅看中心文档':'查看整个项目'}</button></div>
    <div className="pr-edges">
      {shown.length===0?<p>当前没有匹配的关系。可建立手工关系，或在文档中插入本地引用后保存。</p>:shown.map(e=>{
        const endpoint=(id:string,anchor:string)=>{
          const d=doc(id)
          return <button disabled={!d||!!d.deleted} title={(d?.path??e.detail)+' '+anchor} onClick={()=>go(id,e.status==='stale'?'':anchor)}>
            {d&&<SymbolFor path={d.path}/>}<span>{d?title(d.path):e.detail}{anchor?' · '+anchor:''}</span></button>
        }
        return <div data-testid="project-edge" key={e.id} className="pr-edge">
          {endpoint(e.from,e.source)}<b>{e.relation} →</b>{endpoint(e.to,e.target)}
          <small title={e.detail}>{e.origin==='manual'?'手工':'原文'}</small>
          <small data-state={e.status}>{{ok:'有效',broken:'断链',stale:'定位失效'}[e.status]}</small>
          {e.origin==='manual'?<button title="移除手工关系" onClick={()=>run({action:'unlink',id:e.id})}><Trash2 size={14}/></button>:<span/>}
        </div>
      })}
    </div>
  </div>
}

export function ProjectPane({p,active,error}:{p:ProjectView,active?:string,error?:string|null}){
  const [query,setQuery]=useState('')
  const [pages,setPages]=useState<Record<string,number>>({})
  function page(items:Doc[],bucket:string){
    const count=(pages[bucket]??1)*100
    return <>{items.slice(0,count).map(file)}
      {items.length>count&&<button className="pr-add" onClick={()=>setPages(v=>({...v,[bucket]:(v[bucket]??1)+1}))}>
        显示更多 · 余 {items.length-count} 份
      </button>}</>
  }
  const [popup,show]=useState<Popup|null>(null)
  const [selected,select]=useState('')
  const [dest,setDest]=useState('')
  const [repair,setRepair]=useState(true)
  const [folded,fold]=useState<string[]>([])
  const [busy,setBusy]=useState(false)
  const [copied,setCopied]=useState(false)
  const docs=p.docs.filter(d=>!d.deleted)
  const trash=p.docs.filter(d=>d.deleted)
  const path=active?.replaceAll('\\','/')
  const current=docs.find(d=>p.root.replaceAll('\\','/')+'/'+d.path===path)
  const focus=docs.find(d=>d.id===selected)
  const close=()=>{show(null);setCopied(false)}
  const blocked=!!(p.pending||p.frozen||p.readOnly)
  const run:Run=async req=>{
    if(busy)return false
    setBusy(true)
    try{return await window.desktop.project({...req,projectId:p.projectId,revision:p.revision})}
    finally{setBusy(false)}
  }
  const doClose=async(req:Request)=>{if(await run(req))close()}
  function open(type:Popup,id='',value=''){
    select(id);setDest(value);setRepair(true);show(type);setCopied(false)
  }
  const folders=new Set<string>(p.folders)
  for(const d of [...p.folders,...docs.map(d=>d.path)]){
    for(let f=directory(d);f&&f!=='.xbuilder'&&f!==specs;f=directory(f))folders.add(f)
  }
  function drop(e:DragEvent,dir:string){
    e.preventDefault();e.stopPropagation()
    const d=docs.find(d=>d.id===e.dataTransfer.getData('application/x-xbuilder-id'))
    if(d&&dir!==directory(d.path))open('move',d.id,prefix(dir)+title(d.path))
  }
  function file(d:Doc){
    return <div key={d.id} className={'pr-row'+(current?.id===d.id?' pr-selected':'')}
      draggable={d.path!==glossary} onDragStart={e=>e.dataTransfer.setData('application/x-xbuilder-id',d.id)}
      onContextMenu={e=>{e.preventDefault();open('options',d.id)}}>
      <button disabled={blocked} title={d.path} onClick={()=>run({action:'openDoc',id:d.id})}>
        <SymbolFor path={d.path}/><span>{title(d.path)}</span>
        {d.path===glossary?<small>{p.terms.length}</small>:null}
      </button>
      <button disabled={blocked} aria-label={title(d.path)+' 操作'} onClick={()=>open('options',d.id)}><Ellipsis size={15}/></button>
    </div>
  }
  function branch(dir:string,label:string,level=0):ReactNode{
    const children=Array.from(folders).filter(d=>directory(d)===dir).sort()
    const items=docs.filter(d=>d.path!==glossary&&directory(d.path)===dir)
    const collapsed=folded.includes(dir)
    return <div className="pr-dir" key={dir}>
      <div className="pr-row pr-folder" onDragOver={e=>e.preventDefault()} onDrop={e=>drop(e,dir)}>
        <button title={dir||p.root} aria-expanded={!collapsed} onClick={()=>fold(collapsed?folded.filter(d=>d!==dir):[...folded,dir])}>
          <ChevronRight size={14} style={{transform:collapsed?'':'rotate(90deg)'}}/>{level>0&&<Folder size={15}/>}<span>{label}</span></button>
        <button title={'在'+label+'内新建文件夹'} onClick={()=>open('newFolder','',prefix(dir)+'新文件夹')}><FolderPlus size={14}/></button>
        <button title={'在'+label+'内新建文档'} onClick={()=>open('newDoc','',prefix(dir)+'未命名.md')}><FilePlus2 size={14}/></button>
      </div>
      {!collapsed&&<div className="pr-children">
        {children.map(f=>branch(f,title(f),level+1))}{page(items,'dir:'+dir)}
        {!items.length&&!children.length&&<button className="pr-add" onClick={()=>open('newDoc','',prefix(dir)+'未命名.md')}><Plus size={13}/>新建文档</button>}
      </div>}
    </div>
  }
  const labels={newDoc:'新建文档',newFolder:'新建文件夹',copy:'复制文档',move:'移动或重命名',files:'项目文件',map:'关系图谱',access:'工具读取范围',trash:'本机恢复区',options:focus?title(focus.path):'文档操作'}
  const matches=docs.filter(d=>location(d.path).toLowerCase().includes(query.toLowerCase()))
  const problems=p.edges.filter(e=>e.status!=='ok').length
  return <aside className="pr-pane" data-testid="project-panel" data-document-count={docs.length} data-project-id={p.projectId} data-revision={p.revision}>
    <div className="pr-row pr-heading">
      <Boxes size={17}/><strong title={p.root}>{p.name}</strong>
      <button title="刷新项目" disabled={busy||!!p.readOnly} onClick={()=>run({action:'refresh'})}><RefreshCw size={14}/></button>
      <button title="关闭项目" onClick={()=>run({action:'close'})}><X size={15}/></button>
    </div>
    <div className="pr-context" title={p.root}><GitBranch size={13}/>{p.context}</div>
    <div className="pr-scroll">
    {p.readOnly&&<button onClick={()=>run({action:'repairMetadata',dest:p.root})}>从本机快照恢复管理文件</button>}
    {p.frozen&&<div data-testid="project-frozen" className="pr-warn">{p.frozen}
      <button onClick={()=>run({action:'refresh'})}>重新打开当前分支</button></div>}
    {p.pending&&<div className="pr-warn"><b>未完成 · {p.pending.title}</b>{p.pending.paths.map(s=><p key={s}>{s}</p>)}
      <button onClick={()=>run({action:'resume'})}>继续</button>
      <button onClick={()=>run({action:'rollback'})}>回滚</button></div>}
    {p.issues.map(msg=><p key={msg} className="pr-warn">{msg}</p>)}
    {!blocked&&<>
      <div className="pr-search"><Search size={14}/><input aria-label="搜索已登记文档" value={query} onChange={e=>{setQuery(e.target.value);setPages(v=>({...v,query:1}))}} placeholder="搜索已登记文档"/></div>
      {query?<>{page(matches,'query')}{!matches.length&&<p className="pr-hint">没有匹配的文档</p>}</>:<>
        {branch('','项目文件')}{branch(specs,'规格文档')}
        <div className="pr-section">{docs.filter(d=>d.path===glossary).map(file)}
        <button data-testid="project-graph" onClick={()=>open('map',current?.id)}>
          <Network size={16}/>关系图谱<small className={problems?'pr-invalid':''}>{problems?problems+' 项待处理':p.edges.length}</small></button>
        <button onClick={()=>open('access')}><ShieldCheck size={16}/>工具读取范围</button>
        <button onClick={()=>open('trash')}><Trash2 size={16}/>本机恢复区<small>{trash.length}</small></button></div>
      </>}
    </>}
    </div>
    <div className="pr-bottom">
      {!blocked&&<>
        {p.undo&&<button disabled={busy} onClick={()=>run({action:'undo'})}><Undo2 size={15}/>撤销 · {p.undo}</button>}
        <div className="pr-flex"><button title="选择当前项目目录内的文件" onClick={()=>run({action:'register'})}><Plus size={15}/>登记文件</button>
          <button title="从外部复制到规格文档" onClick={()=>run({action:'import'})}><Import size={15}/>导入副本</button></div>
      </>}
      <button onClick={()=>run({action:'open'})}><FolderOpen size={15}/>切换项目</button>
    </div>
    {popup&&!blocked&&<Modal label={labels[popup]} close={close} wide={popup==='map'}>
      {error&&<button className="pr-warn" onClick={()=>window.desktop.dismiss()}>{error} ×</button>}
      {popup==='map'&&<Graph p={p} focus={focus} run={run} close={close}/>}
      {popup==='options'&&focus&&<div className="pr-options">
        <p>{focus.path}</p>
        <button onClick={()=>open('map',focus.id)}>查看关系与引用</button>
        <button onClick={async()=>setCopied(await window.desktop.copyText(focus.path))}>{copied?'已复制':'复制相对路径'}</button>
        <button onClick={async()=>{await window.desktop.copyText('doc:'+focus.id);close()}}>复制文档引用 ID</button>
        {focus.path!==glossary&&<>
          <button onClick={()=>open('move',focus.id,focus.path)}>移动或重命名</button>
          <button onClick={()=>open('copy',focus.id,prefix(directory(focus.path))+'副本-'+title(focus.path))}>复制到…</button>
          <button onClick={()=>doClose({action:'reconnect',id:focus.id})}>重连已外移原件…</button>
          <button className="pr-invalid" onClick={()=>doClose({action:'remove',id:focus.id})}>移至本机恢复区</button>
        </>}
      </div>}
      {(popup==='newFolder'||popup==='newDoc'||popup==='move'||popup==='copy')&&<form className="pr-options" onSubmit={e=>{
        e.preventDefault();void doClose({action:popup,id:selected,dest,repair})
      }}>
        <p>{p.root}</p>
        <div className="pr-flex"><button type="button" onClick={()=>setDest(title(dest))}>项目文件</button>
        <button type="button" onClick={()=>setDest(specs+'/'+title(dest))}>规格文档</button></div>
        <label>相对路径<input autoFocus required aria-label="相对路径" value={dest} onChange={e=>setDest(e.target.value)}/></label>
        {popup==='newDoc'&&<div className="pr-flex">{['.md','.xdiagram','.json','.xtable','.txt'].map(ext=>
          <button key={ext} type="button" onClick={()=>setDest(dest.replace(/\.[^./]+$/,'')+ext)}>{ext}</button>)}</div>}
        {popup==='move'&&<label><input type="checkbox" checked={repair} onChange={e=>setRepair(e.target.checked)}/> 同时更新已登记的文档引用</label>}
        <button className="pr-primary" disabled={busy}>继续</button>
      </form>}
      {popup==='trash'&&<div className="pr-options">
        {!trash.length&&<p>暂无已移除文档</p>}{trash.map(d=><button key={d.id} onClick={()=>run({action:'restore',id:d.id})}>恢复至 {d.path}</button>)}
      </div>}
      {popup==='access'&&<div className="pr-options">
        <p>以下为已登记文件的规则预览。尚未启动外部服务。手动打开文件不会授予工具权限。</p>
        {p.policy&&<p className="pr-warn">{p.policy}</p>}
        <div className="pr-flex"><button className="pr-primary" onClick={()=>doClose({action:'ruleFile'})}>编辑 .readignore</button>
        <button onClick={()=>run({action:'policy'})}>重新检查</button></div>
        {docs.map(d=><p key={d.id}>{p.permitted.includes(d.id)?'允许':'禁止'} · {p.tracked.includes(d.path)?'Git 跟踪':'本机共享'} · {d.path}</p>)}
      </div>}
    </Modal>}
  </aside>
}
