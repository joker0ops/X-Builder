import {useEffect,useRef,useState} from 'react'
import {Bot,Check,ChevronRight,FilePenLine,FileOutput,FolderSync,Inbox,Locate,NotebookTabs,Plug,ShieldCheck,Undo2,Redo2,X} from 'lucide-react'
import type {DeskState} from '../shared'
import type {AgentController} from '../main/agent'
import type {Channel} from '../main/channel'
import Handoff from './Handoff'
import './agent.css'

type UI=ReturnType<AgentController['view']>
type Options=Awaited<ReturnType<Channel['choices']>>
type Preview=Awaited<ReturnType<Channel['preview']>>
type Run=<T=unknown>(action:string,payload?:Record<string,unknown>)=>Promise<T>
const sections=[
  ['share','交给智能体',FileOutput],['review','提案审阅',Inbox],['draft','需求草稿',FilePenLine],
  ['handoff','开发交接',NotebookTabs],['bridge','客户端连接',Plug],
] as const
const labels:Record<string,string>={pending:'待审',applied:'已应用',saved:'已保存',rejected:'已拒绝',cancelled:'已取消',undone:'已撤销',stale:'需重新比较',
  mixed:'部分处理',unknown:'磁盘状态未知',partial:'部分写入',present:'磁盘包含修改',absent:'磁盘无此修改'}
const readable:Record<string,string>={
  'diagram.setText':'改文字','diagram.moveNode':'移动节点','diagram.addNode':'新增节点','diagram.connect':'连接节点','diagram.removeNode':'移除节点',
  'link.propose':'建立文档关系','term.propose':'向词典新增术语','document.proposeNew':'新建规格（仅 .xbuilder/docs）',
  'json.add':'添加字段','json.replace':'替换值','json.remove':'移除字段','markdown.insertBlock':'插入块','markdown.replaceBlock':'替换块','markdown.linkDocument':'添加引用',
  'table.setCell':'改单元格','table.addRow':'添加行','table.removeRow':'删除行',
}
type Mode=typeof sections[number][0]
export default function AgentPanel({state,close}:{state:DeskState,close:()=>void}){
  const modal=useRef<HTMLDialogElement>(null)
  const [ui,setUi]=useState<UI>()
  const [error,setError]=useState('')
  const [notice,setNotice]=useState('')
  const [pending,setPending]=useState(0)
  const [mode,setMode]=useState<Mode>(state.agent?.pending?'review':state.project?'share':'draft')
  const [focused,focus]=useState('')
  const [checked,choose]=useState<string[]>([])
  const [client,selectClient]=useState('')
  const [purpose,setPurpose]=useState('')
  const [options,saveOptions]=useState<Record<string,Options>>({})
  const [selection,select]=useState<Record<string,number>>({})
  const [ops,setOps]=useState<string[]>([])
  const [report,setReport]=useState(false)
  const [preview,setPreview]=useState<Preview>()
  const [draft,change]=useState<Record<string,string>>({})
  const project=state.project
  const docs=project?.docs.filter(d=>!d.deleted)??[]
  const permitted=docs.filter(d=>project?.permitted.includes(d.id))
  const selected=Object.entries(selection).flatMap(([id,n])=>options[id]?.[n]?[{id,...options[id][n]}]:[])
  const choices=selected.map(({id,anchor})=>({id,anchor}))
  const allowed=Array.from(new Set(selected.flatMap(d=>d.ops)))
  const whole=selected.filter(s=>!Object.keys(s.anchor).length)
  if(whole.length>=2)allowed.push('link.propose')
  if(whole.some(s=>docs.find(d=>d.id===s.id)?.path==='.xbuilder/glossary.xtable'))allowed.push('term.propose')
  if(client&&whole.length)allowed.push('document.proposeNew')
  const projectsReady=!!ui?.project&&!!project&&!project.frozen&&!project.pending&&!project.readOnly
  const current=state.tabs.find(t=>t.id===state.activeId)
  const same=permitted.find(d=>project?.root.replaceAll('\\','/')+'/'+d.path===current?.path.replaceAll('\\','/'))
  const proposals=ui?.project?.proposals??[]
  const item=proposals.find(p=>p.proposalId===focused)??proposals[0]
  const {start,end}=useRef((()=>{
    const e=document.querySelector<HTMLTextAreaElement>('textarea[data-testid=content]')
    return {start:e?.selectionStart??0,end:e?.selectionEnd??0}
  })()).current
  const load=async()=>{
    const response=await window.desktop.agent('view')
    if(response.ok)setUi(response.value as UI)
  }
  const run:Run=async<T,>(action:string,data:Record<string,unknown>={})=>{
    setPending(v=>v+1);setError('');setNotice('')
    try{
      const response=await window.desktop.agent(action,data)
      if(!response.ok)throw Error(response.error)
      if(action==='handoff.locate')close()
      if(!['choices','preview'].includes(action))await load()
      return response.value as T
    }catch(e){setError((e as Error).message);throw e}
    finally{setPending(v=>v-1)}
  }
  function act(action:string,data:Record<string,unknown>={},done?:()=>void){
    void run(action,data).then(done).catch(()=>{})
  }
  function toggle(id:string){
    setPreview(undefined);setOps([])
    if(id in selection){select(s=>{const next={...s};delete next[id];return next});return}
    void run<Options>('choices',{id}).then(list=>{
      saveOptions(v=>({...v,[id]:list}));select(v=>({...v,[id]:0}))
    }).catch(()=>{})
  }
  function navigate(next:Mode){
    setMode(next);setError('');setNotice('')
    if(next==='handoff'&&projectsReady)act('handoff.refresh')
  }
  useEffect(()=>{const el=modal.current!;el.showModal();if(same)toggle(same.id);return ()=>el.close()},[])
  useEffect(()=>{void load()},[state.agent?.revision])
  useEffect(()=>{if(client&&!ui?.clients.some(c=>c.id===client)){selectClient('');setOps([]);setReport(false);setPreview(undefined)}},[ui])
  const busy=pending>0
  const importProposal=()=>void run<{proposalId:string}|null>('import').then(v=>{
    if(v){focus(v.proposalId);choose([]);navigate('review')}
  }).catch(()=>{})
  return <dialog ref={modal} className="ai-dialog" aria-label="智能体协作" data-testid="agent-panel" onCancel={close} onKeyDown={e=>e.stopPropagation()}>
    <div className="ai-frame">
    <nav>
      <strong><Bot size={20}/>智能体协作</strong>
      {sections.map(([k,label,Icon])=><button key={k} aria-pressed={mode===k} data-ai={k} onClick={()=>navigate(k)}><Icon size={16}/>{label}
        {k==='review'&&!!state.agent?.pending&&<b>{state.agent.pending}</b>}</button>)}
      <div className="ai-local"><ShieldCheck size={16}/>{ui?.running?'工具桥已开启':'本机模式'}<small>{project?.name??'独立文档'}</small></div>
    </nav>
    <section className="ai-body">
      <div className="ai-heading"><strong>{sections.find(r=>r[0]===mode)?.[1]}</strong>
        {busy&&<small>处理中…</small>}
        {projectsReady&&mode!=='handoff'&&<button data-testid="agent-import" disabled={busy} onClick={importProposal}><Inbox size={15}/>导入提案</button>}
        <button aria-label="关闭协作" onClick={close}><X size={18}/></button>
      </div>
      {error&&<p className="ai-error" role="alert">{error}</p>}
      {notice&&<p className="ai-ok" role="status">{notice}</p>}
      <div className="ai-scroll">
      {mode==='draft'?<>
        <p>记录业务原话和已知条件。未回答的选择会作为待确认项保留，生成的 Markdown 仍可编辑。</p>
        <div className="ai-form">
        {[['original','需求原话','例：顾客下单时要检查可售库存'],['role','谁来操作','顾客'],['condition','前提条件','登录且商品在售'],['step','用户动作','提交订单'],['result','可观察结果','订单号和剩余库存'],['repeat','重复提交','复用同一订单、拒绝或再次执行？影响扣减次数。'],['failure','中途失败','回滚还是保留待处理状态？影响补偿与重试。']].map(([k,label,hint])=>
          <label key={k}>{label}<textarea rows={k==='original'?3:2} aria-label={label} value={draft[k]??''} placeholder={hint} onChange={e=>change({...draft,[k]:e.target.value})}/></label>)}
        </div>
        <button className="ai-primary" disabled={!draft.original?.trim()||busy} onClick={()=>act('requirements',draft,close)}>新建 Markdown 草稿</button>
      </>:mode==='bridge'?<>
        <div className="ai-row"><Plug size={19}/><b>本机 MCP · stdio</b>
          <button className="ai-primary" disabled={busy} data-testid="agent-start" onClick={()=>act(ui?.running?'stop':'start')}>{ui?.running?'停止并撤销连接':'开启工具桥'}</button></div>
        <p>在支持 MCP 的客户端配置下方命令。调用 xb_project_select 时核对配对码，随后到“交给智能体”选择接收方和范围。使用本机 Node.js 24 运行适配器。</p>
        <pre>{ui?.config}</pre>
        <div className="ai-row"><button onClick={()=>void window.desktop.copyText(ui!.config).then(()=>setNotice('已复制客户端配置。'))}>复制配置</button>
        <button title={ui?.skill} onClick={()=>void window.desktop.copyText(ui!.skill).then(()=>setNotice('已复制 Skill 目录。'))}>复制 Skill 路径</button></div>
        <h3>已配对客户端</h3>
        {!ui?.clients.length&&<p>暂无连接。关闭工具桥不影响手工交换。</p>}
        {ui?.clients.map(c=><div className="ai-row" key={c.id}><b>{c.name} · {c.version}</b><small>{c.id.slice(0,8)}</small>
          <button onClick={()=>act('disconnect',{id:c.id})}>断开</button></div>)}
      </>:!projectsReady?<div className="ai-empty"><FolderSync size={32}/><h3>先打开项目</h3>
        <p>项目中的文档有稳定标识，能校验版本和提案来源。独立文档可在源码中选择文本，手工导出给接收方。</p>
        <div className="ai-row"><button className="ai-primary" onClick={()=>{close();void window.desktop.project({action:'open'})}}>打开项目</button>
        <button disabled={!current||start===end} onClick={()=>act('excerpt',{id:current?.id,start,end})}>导出选中文本</button></div>
      </div>:mode==='handoff'?<Handoff docs={permitted} view={ui!.project!.handoff} run={run}/>:mode==='share'?<>
        <p>仅发送已保存的版本。手工交换生成本地文件，内容不会自动上传。额外引用须逐份选择。</p>
        <div className="ai-row ai-fields"><label>接收方<select value={client} onChange={e=>{selectClient(e.target.value);setOps([]);setPreview(undefined);setReport(false)}}>
          <option value="">手工交换 · 本地 JSON</option>{ui?.clients.map(c=><option key={c.id} value={c.id}>{c.name} · {c.id.slice(0,8)}</option>)}
        </select></label>
        <label>目的<input aria-label="协作目的" maxLength={512} placeholder="说明允许接收方完成的任务" value={purpose} onChange={e=>{setPurpose(e.target.value);setPreview(undefined)}}/></label></div>
        <h3>文档与范围 <small>{selected.length} / {permitted.length} 可选</small></h3>
        {!permitted.length&&<p>{docs.length?'规则限制或文档不可读，请检查读取范围。':'没有已登记文档。'}</p>}
        <div className="ai-files">{docs.map(d=><div className="ai-row" key={d.id}>
          <label><input type="checkbox" data-ai-doc={d.id} disabled={!permitted.includes(d)||busy} checked={d.id in selection} onChange={()=>toggle(d.id)}/>{d.path}</label>
          {!permitted.includes(d)?<small>已排除</small>:d.id in selection&&<select aria-label={d.path+' 范围'} value={selection[d.id]}
            onChange={e=>{select({...selection,[d.id]:Number(e.target.value)});setOps([]);setPreview(undefined)}}>
            {options[d.id]?.map((o,i)=><option value={i} key={i}>{o.label}</option>)}</select>}
        </div>)}</div>
        <h3>可建议的操作 <small>{ops.length?'需手工审阅':'只读'}</small></h3>
        <div className="ai-chips">{allowed.map(op=><label key={op} title={op}><input data-ai-op={op} type="checkbox" checked={ops.includes(op)}
          onChange={()=>{setOps(ops.includes(op)?ops.filter(v=>v!==op):[...ops,op]);setPreview(undefined)}}/>{readable[op]??op}</label>)}</div>
        {client&&<label><input type="checkbox" checked={report} onChange={()=>{setReport(!report);setPreview(undefined)}}/> 另行允许读取已确认的交接任务并附上外部报告</label>}
        <div className="ai-row">
          <button className="ai-primary" data-testid="agent-preview" disabled={busy||!selected.length||!purpose.trim()} onClick={()=>void run<Preview>('preview',{choices,client,purpose,ops,report}).then(setPreview).catch(()=>{})}>预览授权范围<ChevronRight size={15}/></button>
          <button data-testid="agent-analysis" disabled={busy} onClick={()=>void run<string|undefined>('analysis',{choices})
            .then(message=>message?setNotice(message):close()).catch(()=>{})}>{selected.length?'生成本机现状草稿':'检查项目范围'}</button></div>
        {preview&&<div className="ai-preview"><h3>已保存版本 · {preview.bytes} 字节</h3>
          {!!preview.dirty.length&&<div className="ai-error">包含未保存的编辑。本次只交付磁盘版本。<button onClick={close}>返回编辑器先保存</button></div>}
          <pre>{preview.encoded}</pre>
          <div className="ai-row"><button data-testid="agent-grant" disabled={busy} className="ai-primary" onClick={()=>void run('grant',{id:preview.id,client}).then(v=>{
            if(v){setNotice(client?'已授权此客户端。':'已导出可手工转交的文件。');setPreview(undefined)}
          }).catch(()=>{})}>{client?'确认授权':'导出交换文件'}</button><button onClick={()=>setPreview(undefined)}>取消</button>
          <small>截止 {new Date(preview.expiresAt).toLocaleString()} {client?'· 空闲 30 分钟失效':''}</small></div>
        </div>}
        {!!ui?.project?.grants.length&&<h3>本次授权记录</h3>}
        {ui?.project?.grants.map(g=><div key={g.id} className="ai-row"><b>{g.purpose}</b><small>{g.client?'连接':'手工'} · {g.id.slice(0,8)}</small>
          {g.revoked?<small>已撤销</small>:<button onClick={()=>act('revoke',{id:g.id})}>撤销授权</button>}</div>)}
      </>:!item?<div className="ai-empty"><Inbox size={34}/><h3>暂无待审提案</h3><p>导入 .xbproposal.json 或等待已授权客户端提交。没有提案会自动应用。</p></div>:<>
        <div className="ai-row">
          <select aria-label="选择提案" value={item.proposalId} onChange={e=>{focus(e.target.value);choose([])}}>
            {proposals.map(p=><option key={p.proposalId} value={p.proposalId}>{labels[p.status]} · {p.reason.slice(0,80)}</option>)}</select>
          <small>{item.client?'客户端 '+item.client.slice(0,8):'手工交换'} · {item.proposalId.slice(0,8)}</small>
        </div>
        {item.projectEffect&&<p className="ai-ok">项目建议只在本次会话内暂存。点击“保存整批”才会{item.projectEffect==='new'?'在规格目录新建文件':'写入关系图谱'}。撤销后也需重新保存。</p>}
        <p>{item.reason} · {item.groups.length} 组修改，涉及 {new Set(item.diffs.map(d=>d.docId)).size} 份文档</p>
        {item.groups.map(g=><div key={g.group} className="ai-group" data-ai-state={g.status}>
          <div className="ai-row"><label><input type="checkbox" disabled={g.status!=='pending'} checked={checked.includes(g.group)&&g.status==='pending'}
            onChange={()=>choose(checked.includes(g.group)?checked.filter(n=>n!==g.group):[...checked,g.group])}/><b>{g.group}</b></label>
            <small>{labels[g.status]} · {labels[g.onDisk]} · #{g.eventSeq}</small>
            {!!g.dependsOn.length&&<small>依赖 {g.dependsOn.join('、')}</small>}</div>
          {item.diffs.map((d,index)=>d.group===g.group&&<div key={index}>
            <button onClick={()=>act('locate',{id:item.proposalId,index},close)}><Locate size={14}/>{d.path} · {d.label}</button>
            <div className="ai-diff"><pre><b>原文</b>{d.before||'（空）'}</pre><pre><b>建议修改</b>{d.after||'（空）'}</pre></div>
          </div>)}
          {g.batchId&&<div className="ai-row"><small>批次 {g.batchId.slice(0,8)}</small>
            <button disabled={busy} onClick={()=>act('history',{id:g.batchId,redo:g.status==='undone'})}>
              {g.status==='undone'?<><Redo2 size={14}/>重做整批</>:<><Undo2 size={14}/>撤销整批</>}</button>
            <button disabled={busy||g.status==='saved'} onClick={()=>act('save',{id:g.batchId})}>保存整批</button></div>}
        </div>)}
        {item.groups.some(g=>g.status==='pending')&&<div className="ai-row ai-foot">
          <button className="ai-primary" disabled={busy||!checked.length} onClick={()=>act('apply',{id:item.proposalId,groups:checked},()=>{choose([]);setNotice(item.projectEffect?'已暂存项目建议。请核对后保存整批。':'已应用至编辑器。保存后才会写入磁盘。')})}><Check size={15}/>应用所选组</button>
          <button disabled={busy||!checked.length} onClick={()=>act('reject',{id:item.proposalId,groups:checked},()=>choose([]))}>拒绝所选组</button>
          <button disabled={busy} onClick={()=>act('cancel',{id:item.proposalId,groups:[]},()=>choose([]))}>取消剩余提案</button>
        </div>}
      </>}
      </div>
    </section></div>
  </dialog>
}
