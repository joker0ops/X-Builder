import {useState,type ReactNode} from 'react'
import {id,layers,layerId,locked,route,type Diagram,type Page,type Shape,type Edge,type Style,type Item} from '../../../../packages/diagram/src'
import {treeNode,parentOf,reparent,layoutTree,swapLine,relationships,relation,hasCycle,inspect,kinds,templates,newTemplate} from '../../../../packages/diagram/src/specialties'

export function Field({label,value='',set,multi=false}:{label:string,value?:string,set:(s:string)=>void,multi?:boolean}){
  const props={defaultValue:value,'aria-label':label,onBlur:(e:{target:{value:string}})=>{if(e.target.value!==value)set(e.target.value)}}
  return <label>{label}{multi?<textarea key={value} rows={4} {...props}/>:<input key={value} {...props} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing)e.currentTarget.blur()}}/>}</label>
}
export function Modal({title,close,children}:{title:string,close:()=>void,children:ReactNode}){
  return <div className="dg-shade" onPointerDown={e=>{if(e.target===e.currentTarget)close()}}>
    <section className="dg-modal" role="dialog" aria-label={title}>
      <header><b>{title}</b><span className="dg-spacer"/><button onClick={close} aria-label="关闭面板">×</button></header>
      {children}
    </section>
  </div>
}
type Props={doc:Diagram,page:Page,save:(d:Diagram)=>void,commit:(p:Page)=>void,select:(ids:string[])=>void,
  selected:string[],notify:(s:string)=>void,switchPage:(i:number)=>void,close:()=>void}
export function Specialized({doc,page,commit,select,notify,shape:n,edge:e,branch,field,fit}:Props&{
  shape?:Shape,edge?:Edge,branch:(sibling?:boolean)=>void,field:(k:string,v:unknown)=>void,fit:(target:Page)=>void
}){
  const change=(next:Edge)=>{
    const edges=page.edges.map(o=>o.id===next.id?next:o)
    if(next.relation==='inherit'&&hasCycle(edges,'inherit'))return notify('无法创建继承环')
    commit({...page,edges})
  }
  const siblings=page.nodes.filter(x=>x.kind==='lifeline').sort((a,b)=>a.x-b.x)
  const props=(key:keyof Shape,label:string,multi=false)=><Field label={label} value={String(n?.[key]??'')} set={s=>field(key,s)} multi={multi}/>
  const attr=(key:keyof Edge,label:string)=><Field label={label} value={String(e?.[key]??'')} set={s=>field(key,s)}/>
  const treeLayout=(restore=false)=>{
    try{const next=layoutTree(page,restore);commit(next);fit(next)}catch(err){notify((err as Error).message)}
  }
  return <fieldset className="dg-special" disabled={!!(n?.locked||e?.locked)}>
    {n&&treeNode(n)&&<>
      <div className="dg-pair"><button onClick={()=>branch(false)}>添加下级</button><button onClick={()=>branch(true)}>添加同级</button></div>
      <label>更换上级<select value={parentOf(page,n)?.from.node??''} onChange={ev=>{
        try{commit(reparent(page,n,page.nodes.find(o=>o.id===ev.target.value)))}catch(err){notify((err as Error).message)}
      }}><option value="">根节点</option>{page.nodes.filter(o=>o.kind===n.kind&&o.id!==n.id).map(o=><option key={o.id} value={o.id}>{o.text}</option>)}</select></label>
      <button className="dg-wide" onClick={()=>field('collapsed',!n.collapsed)}>{n.collapsed?'展开分支':'折叠分支'}</button>
    </>}
    {(!n||treeNode(n))&&page.nodes.some(treeNode)&&<>
      <div className="dg-pair"><button onClick={()=>treeLayout()}>自动排布</button>
        <button disabled={!page.nodes.some(o=>o.manual)} onClick={()=>treeLayout(true)}>恢复位置</button></div>
      <small>Tab 添加下级，Enter 添加同级</small>
    </>}
    {n&&n.kind==='code'&&props('text','代码内容',true)}
    {n&&n.kind==='class'&&<>{props('attributes','属性',true)}{props('methods','方法',true)}</>}
    {n&&['process','decision','terminator','lane'].includes(n.kind)&&<>
      {props('owner','责任人')}
      {n.kind!=='lane'&&page.nodes.some(o=>o.kind==='lane')&&<label>所属泳道<select value={n.lane??''} onChange={ev=>{
        const lane=page.nodes.find(o=>o.id===ev.target.value)
        if(!lane)return field('lane',undefined)
        commit({...page,nodes:page.nodes.map(o=>o===n?{...o,lane:lane.id,x:lane.x+(lane.w-o.w)/2,y:lane.y+(lane.h-o.h)/2}:o)})
      }}><option value="">未分配</option>{page.nodes.filter(o=>o.kind==='lane').map(o=><option key={o.id} value={o.id}>{o.text}</option>)}</select></label>}
      {n.kind==='decision'&&page.edges.filter(o=>o.from.node===n.id).map(o=><fieldset key={o.id} disabled={locked(page,o)}>
        <Field label={'分支到 '+page.nodes.find(x=>x.id===o.to.node)?.text} value={o.text} set={s=>change({...o,text:s,relation:'branch'})}/></fieldset>)}
    </>}
    {n?.kind==='lifeline'&&<div className="dg-pair">{[-1,1].map(d=><button key={d} disabled={!siblings[siblings.indexOf(n)+d]}
      onClick={()=>commit(swapLine(page,n,d))}>{d<0?'左移':'右移'}生命线</button>)}</div>}
    {n&&['button','component','input','list','frame'].includes(n.kind)&&<>
      <label>页面跳转<select value={n.target??''} onChange={ev=>field('target',ev.target.value||undefined)}>
        <option value="">无</option>{doc.pages.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      {n.target&&!doc.pages.some(p=>p.id===n.target)&&<p>跳转目标已丢失</p>}
      <button className="dg-wide" onClick={()=>{
        const component=n.component??id()
        const clone={...n,id:id(),component,x:n.x+18,y:n.y+54}
        commit({...page,nodes:[...page.nodes.map(o=>o===n?{...o,component}:o),clone]});select([clone.id])
      }}>复用组件</button>
      {n.component&&<button className="dg-wide" onClick={()=>commit({...page,nodes:page.nodes.map(o=>o.component===n.component&&!locked(page,o)?
        {...o,text:n.text,style:n.style,w:n.w,h:n.h,states:n.states}:o)})}>同步组件样式与内容</button>}
      {Object.entries({empty:'空状态',loading:'加载中',error:'错误状态',normal:'正常状态'}).map(([k,label])=><Field key={k} label={label} value={n.states?.[k]}
        set={s=>field('states',{...n.states,[k]:s})}/>)}
    </>}
    {n?.src&&<p>{n.src}</p>}
    {e&&<>
      {e.relation!=='tree'&&<label>关系类型<select value={e.relation??'association'} onChange={ev=>change(relation(e,ev.target.value))}>
        {Object.entries(relationships).filter(([k])=>k!=='tree').map(([k,s])=><option key={k} value={k}>{s}</option>)}</select></label>}
      {e.relation==='transition'&&<>{attr('event','事件')}{attr('guard','守卫')}</>}
      {['sync','async','return'].includes(e.relation??'')&&<Field label="消息位置" value={String(e.level??96)} set={s=>{if(Number.isFinite(+s))field('level',+s)}}/>}
      {['composition','association',undefined].includes(e.relation)&&<>{attr('multiplicityFrom','起点多重性')}{attr('multiplicityTo','终点多重性')}</>}
      <div className="dg-pair"><button onClick={()=>{
        const pts=route(e,new Map(page.nodes.map(o=>[o.id,o])))
        const a=pts.at(-2)!,b=pts.at(-1)!
        field('points',[...pts.slice(1,-1),{x:(a.x+b.x)/2,y:(a.y+b.y)/2}])
      }}>添加折点</button><button disabled={!e.points?.length} onClick={()=>field('points',[])}>自动路线</button></div>
      {e.points?.map((p,i)=><div key={i} className="dg-geo">{(['x','y'] as const).map(k=><Field key={k} label={k.toUpperCase()} value={String(p[k])}
        set={s=>{if(Number.isFinite(+s)&&Math.abs(+s)<=1e7)field('points',e.points?.map((q,j)=>i===j?{...q,[k]:+s}:q))}}/>)}</div>)}
    </>}
  </fieldset>
}

export function FindPanel({doc,page,save,selected,select,switchPage,close,replace}:Props&{replace:boolean}){
  const [find,setFind]=useState(''),[sub,setSub]=useState(''),[scope,setScope]=useState('page')
  const matches:{page:Page,item:Item,before:string,after:string,locked:boolean}[]=[]
  const pages=doc.pages.map(p=>{
    if(!find||scope!=='all'&&p!==page)return p
    function update<T extends Shape|Edge>(o:T):T{
      if(scope==='selection'&&!selected.includes(o.id))return o
      const next={...o}
      for(const k of ['text','attributes','methods','owner','guard','event'] as const){
        const s=(o as Shape&Edge)[k]
        if(!s?.includes(find))continue
        const after=s.split(find).join(sub)
        matches.push({page:p,item:o,before:s,after,locked:locked(p,o)})
        if(!locked(p,o))Object.assign(next,{[k]:after})
      }
      return next
    }
    return {...p,nodes:p.nodes.map(update),edges:p.edges.map(update)}
  })
  const locks=matches.filter(m=>m.locked).length
  return <Modal title={replace?'替换':'查找'} close={close}>
    <label>查找内容<input autoFocus value={find} onChange={e=>setFind(e.target.value)}/></label>
    {replace&&<label>替换为<input value={sub} onChange={e=>setSub(e.target.value)}/></label>}
    <label>查找范围<select value={scope} onChange={e=>setScope(e.target.value)}><option value="page">当前页面</option>
      <option value="selection" disabled={!selected.length}>选区</option><option value="all">所有页面</option></select></label>
    <p>共 {matches.length} 项，跳过 {locks} 项锁定内容</p>
    {matches.slice(0,100).map((m,i)=><button className="dg-hit" key={i} onClick={()=>{switchPage(doc.pages.indexOf(m.page));select([m.item.id]);close()}}>
      {m.page.name} · {m.before}{replace&&(m.locked?'（锁定）':' → '+m.after)}</button>)}
    {replace&&<button className="dg-primary" disabled={matches.length===locks} onClick={()=>{save({...doc,pages});close()}}>全部替换</button>}
  </Modal>
}

export function Options(props:Props&{panel:string}){
  const {doc,page,commit,save,switchPage,select,close,panel}=props
  const [draft,setDraft]=useState(page)
  const levels=layers(page)
  if(panel==='新建图表'||panel==='添加模板页')return <Modal title={panel} close={close}>
    <div className="dg-cards">
      {panel==='新建图表'&&<button onClick={()=>{window.desktop.newText('diagram');close()}}>空白图表</button>}
      {kinds.map(k=><button key={k} data-template={k} onClick={()=>{
        const d=newTemplate(k)
        if(panel==='新建图表')window.desktop.createDocument('diagram',JSON.stringify(d,null,2))
        else {save({...doc,pages:[...doc.pages,...d.pages]});switchPage(doc.pages.length)}
        close()
      }}>{templates[k]}</button>)}
    </div>
  </Modal>
  if(panel==='查找'||panel==='替换')return <FindPanel {...props} replace={panel==='替换'}/>
  if(panel==='图层')return <Modal title="图层" close={close}>
    {levels.map(l=>{
      const update=(delta:Partial<typeof l>)=>commit({...page,layers:levels.map(o=>o===l?{...o,...delta}:o)})
      return <div className="dg-layer" key={l.id}>
        <Field label="名称" value={l.name} set={s=>{if(s.trim())update({name:s})}}/>
        <button onClick={()=>{select([]);update({hidden:!l.hidden})}}>{l.hidden?'显示':'隐藏'}</button>
        <button onClick={()=>update({locked:!l.locked})}>{l.locked?'解锁':'锁定'}</button>
        <button disabled={levels.length===1||[...page.nodes,...page.edges].some(o=>layerId(page,o)===l.id)}
          onClick={()=>commit({...page,layers:levels.filter(o=>o!==l)})}>删除</button>
      </div>
    })}
    <button className="dg-primary" onClick={()=>commit({...page,layers:[...levels,{id:id(),name:'图层 '+(levels.length+1)}]})}>新增图层</button>
    <p>在对象属性中指定所属图层。只有空图层可以删除。</p>
  </Modal>
  if(panel==='检查图表'){
    const issues=inspect(doc,page)
    return <Modal title={panel} close={close}>{issues.length?issues.map((issue,i)=><button key={i} onClick={()=>{select([issue.id]);close()}}>{issue.message}</button>):<p>未发现问题</p>}</Modal>
  }
  if(panel==='删除页面')return <Modal title={panel} close={close}>
    <p>此页包含 {page.nodes.length} 个图形和 {page.edges.length} 条连线。另有 {doc.pages.flatMap(p=>p.nodes).filter(n=>n.target===page.id).length} 个跳转指向此页。</p>
    <button className="dg-primary" onClick={()=>{save({...doc,pages:doc.pages.filter(p=>p!==page)});switchPage(0);close()}}>确认删除页面</button>
  </Modal>
  return <Modal title={panel} close={close}>
    <label>页面名称<input value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
    <label>固定页面<input type="checkbox" checked={!!draft.size} onChange={e=>setDraft({...draft,size:e.target.checked?{w:1280,h:720}:undefined})}/></label>
    {draft.size&&(['w','h'] as const).map(k=><label key={k}>{k==='w'?'页面宽度':'页面高度'}<input type="number" min={1} max={1e7} value={draft.size![k]}
      onChange={e=>setDraft({...draft,size:{...draft.size!,[k]:Number(e.target.value)}})}/></label>)}
    <label>背景颜色<input type="color" value={draft.background??'#ffffff'} onChange={e=>setDraft({...draft,background:e.target.value})}/></label>
    <label>水印文字<input value={draft.watermark??''} onChange={e=>setDraft({...draft,watermark:e.target.value})}/></label>
    <button className="dg-primary" disabled={!draft.name.trim()||!!draft.size&&![draft.size.w,draft.size.h].every(v=>v>0&&v<=1e7)}
      onClick={()=>{commit(draft);close()}}>应用设置</button>
  </Modal>
}

export function MoreStyles({value,style,canEdit,edges}:{value:(k:keyof Style)=>unknown,style:(s:Style)=>void,canEdit:boolean,edges:boolean}){
  const choices=(k:keyof Style,label:string,items:Record<string,string>)=><label>{label}<select disabled={!canEdit} value={String(value(k)??Object.keys(items)[0])}
    onChange={e=>style({[k]:e.target.value})}><option disabled value="mixed-value">多种值</option>
    {Object.entries(items).map(([key,title])=><option value={key} key={key}>{title}</option>)}</select></label>
  const arrows={triangle:'实心三角',hollow:'空心三角',open:'开放箭头',diamond:'菱形'}
  return <fieldset className="dg-special" disabled={!canEdit}>
    {choices('font','字体',{default:'默认',Arial:'Arial','Microsoft YaHei':'微软雅黑',SimSun:'宋体',serif:'衬线',monospace:'等宽'})}
    {choices('direction','文字方向',{horizontal:'横向',vertical:'纵向'})}
    {choices('vertical','垂直对齐',{middle:'垂直居中',top:'顶端对齐',bottom:'底端对齐'})}
    <Field label="行间距" value={String(value('leading')??1.32)} set={s=>{if(+s>=.75&&+s<=4)style({leading:+s})}}/>
    {edges&&<>{choices('startShape','起点样式',arrows)}{choices('endShape','终点样式',arrows)}
      {choices('crossing','跨线样式',{arc:'圆弧',gap:'留白',none:'无'})}</>}
    {(['fill','color','stroke'] as const).map((k,i)=><Field key={k} label={['填充色','文字色','边线色'][i]} value={value(k)==='mixed-value'?'多种值':String(value(k)??'')}
      set={s=>{if(/^(?:#[\da-f]{6}(?:[\da-f]{2})?|transparent)$/i.test(s))style({[k]:s})}}/>)}
    <small>可输入 #RRGGBB 或 transparent</small>
  </fieldset>
}
