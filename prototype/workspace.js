(() => {
'use strict';
const q=s=>document.querySelector(s), el=id=>document.getElementById(id);
const icons={
  'chevron-right':'M9 6l6 6-6 6','chevron-down':'M6 9l6 6 6-6',plus:'M5 12h14M12 5v14',minus:'M5 12h14',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',more:'M5 12h.1m7 0h.1m7 0h.1',
  x:'M6 6l12 12M6 18 18 6',save:'M4 3h13l4 4v14H3V3zM7 3v6h9V3M7 21v-8h10v8',download:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  file:'M5 3h9l5 5v13H5zM14 3v6h5M8 13h8M8 17h6',folder:'M3 6a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v11H3zM3 10h18',
  opened:'M3 19V5h6l3 3h7v3M3 19h16l3-8H6z',files:'M8 3h8l4 4v11H8zM16 3v5h4M4 7v14h11',
  graph:'M9 3h6v5H9zM3 16h6v5H3zm12 0h6v5h-6zM12 8v4m-6 4v-4h12v4',agent:'M7 3 3 7v10l4 4m10-18 4 4v10l-4 4M6 12h12m-4-4 4 4-4 4',
  circle:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0Z',square:'M4 4h16v16H4z',panel:'M3 4h18v16H3zM9 4v16',
  help:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM9 9a3 3 0 1 1 5 2c-1 1-2 1-2 3m0 3h.1',
  book:'M12 6C8 4 5 4 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  undo:'M9 5l-6 5 6 5M3 10h12a5 5 0 0 1 0 10h-4',redo:'M15 5l6 5-6 5m6-5H9a5 5 0 0 0 0 10h4',
  pencil:'M4 20l1-5L17 3l4 4-12 12zM14 6l4 4',trash:'M3 6h18M6 6l1 15h10l1-15M9 6V3h6v3m-5 4v7m4 0v-7',
  copy:'M8 8h12v13H8zM4 16V3h11',grid:'M4 4h16v16H4zm5 0v16m6 0V4M4 9h16m0 6H4',
  'zoom-in':'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6M7 10h6m-3-3v6','zoom-out':'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6M7 10h6',
  fit:'M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5','arrow-left':'M3 12h18M9 6l-6 6 6 6','arrow-right':'M3 12h18m-6-6 6 6-6 6',
  'arrow-up':'M12 21V3M6 9l6-6 6 6','arrow-down':'M12 3v18M6 15l6 6 6-6',move:'M12 2v20M2 12h20M8 6l4-4 4 4M8 18l4 4 4-4M6 8l-4 4 4 4m12-8 4 4-4 4',
  link:'M10 14l4-4M9 9l4-4a4 4 0 0 1 6 6l-4 4m0 0m-6-6-4 4a4 4 0 0 0 6 6l4-4',lock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3',
  unlock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0',image:'M3 4h18v16H3zM3 17l5-5 4 4 3-3 6 6M16 9a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
  type:'M4 8V4h16v4M12 4v16M8 20h8','align-left':'M3 5h18M3 10h12M3 15h18M3 20h10','align-center':'M3 5h18M6 10h12M3 15h18M7 20h10','align-right':'M3 5h18M9 10h12M3 15h18M11 20h10',
  bold:'M6 4h8a4 4 0 1 1 0 8H6zm0 8h9a4 4 0 1 1 0 8H6z',italic:'M10 4h10M4 20h10M14 4 9 20',underline:'M6 4v7a6 6 0 0 0 12 0V4M4 21h16',
  settings:'M3 6h4m4 0h10m-18 6h11m4 0h3M3 18h6m4 0h8M7 4h4v4H7zm7 6h4v4h-4zm-5 6h4v4H9z',
  eye:'M2 12Q12-4 22 12 12 28 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',code:'M8 6l-6 6 6 6m8-12 6 6-6 6m-3-14-2 16',
  table:'M3 4h18v16H3zm0 5h18M3 14h18M9 9v11m6 0V9',list:'M4 6h1m4 0h12M4 12h1m4 0h12M4 18h1m4 0h12',filter:'M3 4h18l-7 8v6l-4 2v-8z',
  diagram:'M3 4h8v6H3zM13 14h8v6h-8zM11 7h6v7m-3-3 3 3 3-3M3 17h5m-3-3 3 3-3 3',
  json:'M9 3H7q-2 0-2 3v3q0 3-3 3 3 0 3 3v3q0 3 2 3h2M15 3h2q2 0 2 3v3q0 3 3 3-3 0-3 3v3q0 3-2 3h-2',
  markdown:'M2 19V5h20v14zM5 15V9l3 4 3-4v6m5-6v6m-2-2 2 2 2-2',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 6v6l4 2',check:'M4 13l5 5L20 6'
};
const esc=t=>String(t??'').replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[c]));
const icon=(n,s=16)=>'<svg aria-hidden="true" width="'+Number(s)+'" height="'+Number(s)+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="'+(n==='more'?3:1.7)+'" stroke-linecap="round" stroke-linejoin="round"><path d="'+(icons[n]||icons.file)+'"/></svg>';
const types={diagram:['图形画布','.xdiagram','#3465ea'],markdown:['Markdown','.md','#4361a6'],json:['JSON','.json','#ba761b'],table:['表格','.xtable','#11846b']};
const fi=(t,s=17)=>'<span class="file-ico" style="flex:none;color:'+types[t][2]+'">'+icon(t,s)+'</span>';
const b=(a,i,t,extra='',label='',s=16)=>'<button class="xb-btn '+extra+'" data-xact="'+a+'" title="'+esc(t)+'" aria-label="'+esc(t)+'">'+(i?icon(i,s):'')+label+'</button>';
const logo='<svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#315fea"/><path fill="white" d="M5 7h7l15 18h-7zM5 25l6-8 3.5 4.3L12 25z"/><path fill="#b1ddff" d="M27 7h-7l-3 4.2 3.5 4.1z"/></svg>';
const bar=el('xbar'),tree=el('xtree'),tabs=el('xtabs'),rail=el('xrail'),area=el('xedit'),modal=el('xmodal'),form=el('xform');
bar.innerHTML='<div id="xbrand">'+logo+'X-Builder</div><div class="xsep"></div><button id="xprojname" data-xact="project">订单管理系统 '+icon('chevron-down',13)+'</button><button class="xb-btn" id="xsearch" data-xact="find">'+icon('search',15)+'<span>快速打开文档</span><kbd class="xkey">Ctrl P</kbd></button><div class="xright"><div id="xstate"></div>'+b('save','save','保存到浏览器 · Ctrl+S','small')+b('export','download','下载文档副本 · Ctrl+Shift+S','small')+'<div class="xsep"></div>'+b('agent','agent','智能体上下文','outline','智能体')+b('new','plus','新建文档 · Ctrl+N','xmain','新建')+'</div>';
rail.innerHTML=b('tree','files','项目文件 · Ctrl+\\','small','','19')+b('find','search','搜索文档 · Ctrl+P','small','','19')+b('open','opened','打开本地副本 · Ctrl+O','small','','19')+'<div class="xgap"></div>'+b('relations','graph','文档关系','small','','19')+b('terms','book','语义词典','small','','19')+'<div class="end"></div>'+b('help','help','快捷键和使用说明','small','','18')+b('project','settings','演示项目设置','small','','19');
el('xstrip').insertAdjacentHTML('beforeend',b('new','plus','新建文档','small')+'<div class="xfill"></div>'+b('actions','more','当前文档操作','small'));
const key='xbuilder.workbench.demo.editors.v2',docs=[],opened=[],sessions=new Map(),saved=new Map(),collapsed=new Set();
const original=new Map(),rawBase=new Map(),storePrefix=key+'.doc.';
const signature=d=>JSON.stringify([d.name,d.data]);
function dirty(d){const base=saved.get(d.id)||original.get(d.id);return !base||signature(d)!==signature(base)}
let active=null,timer,side=innerWidth>=1340;
const get=id=>docs.find(d=>d.id===id);
const clone=o=>JSON.parse(JSON.stringify(o));
const add=(name,type,data,group='其他文档',id='d'+crypto.randomUUID().replaceAll('-',''))=>{let doc={name,type,data,id,group};docs.push(doc);if(!id.startsWith('d'))original.set(id,clone(doc));return doc};
const seeds=()=>[
 add('订单处理流程.xdiagram','diagram',XB.diagram.seed(),'业务设计','flow'),
 add('订单业务说明.md','markdown',XB.markdown.seed(),'业务设计','md'),
 add('订单接口.json','json',XB.json.seed(),'数据定义','api'),
 add('订单字段表.xtable','table',XB.table.seed(),'数据定义','fields')
];
const toast=t=>{let msg=el('xmsg');msg.textContent=t;msg.className='show';clearTimeout(timer);timer=setTimeout(()=>msg.className='',2700)};
const list=(arr)=>arr.map(d=>'<button class="xrow" data-xdoc="'+d.id+'">'+fi(d.type)+'<span class="xcut">'+esc(d.name)+'</span><small>'+esc(d.group)+'</small></button>').join('');
const openDialog=(title,html,wide=false)=>{
  modal.className=wide?'wide':'';
  q('#xmodal .xtitle').innerHTML=esc(title)+'<span class="xfill"></span>'+b('dismiss','x','关闭','small');
  form.innerHTML=html; if(!modal.open)modal.showModal();
  form.scrollTop=0;let target=form.querySelector('input,button,textarea');if(target)target.focus();
};
function mount(d){
  if(sessions.has(d.id))return;
  const host=document.createElement('div');
  host.className='xhost';host.dataset.type=d.type;host.id='view-'+d.id;
  area.append(host);
  const api={icon,toast,changed(){d.dirty=dirty(d);indicators()},save:()=>save(d),exportFile:()=>exportDoc(d),newDoc,duplicate,rename:()=>rename(d),close:()=>close(d)};
  const controller=XB[d.type].mount(host,d,api)||{};
  sessions.set(d.id,{controller,host});
}
function indicators(){
  let d=get(active),st=el('xstate');st.className=d?.dirty?'dirty':'';
  st.innerHTML=d?'<i></i>'+(d.dirty?'未保存':saved.has(d.id)?'已存于浏览器':'本地演示'):'工作台';
  for(const x of tabs.querySelectorAll('.xclose'))x.classList.toggle('unsaved',!!get(x.dataset.xclose)?.dirty);
  for(const x of tree.querySelectorAll('.xmark'))x.hidden=!get(x.dataset.mid)?.dirty;
}
function renderFiles(){
  rail.querySelector('[data-xact=tree]').classList.toggle('xcur',side);
  tree.hidden=!side;
  let groups=[...new Set(docs.map(d=>d.group))];
  tree.innerHTML='<div class="xtitle">项目文件<span class="xfill"></span>'+b('new','plus','新建文档','small')+b('tree','panel','收起项目栏','small')+'</div><div class="xitems">'+groups.map((g,i)=>'<button class="xrow" data-xgroup="'+i+'">'+icon(collapsed.has(g)?'chevron-right':'chevron-down',13)+icon('folder',16)+esc(g)+'</button>'+(collapsed.has(g)?'':docs.filter(d=>d.group===g).map(d=>'<button title="'+esc(d.name)+'" class="xfile '+(d.id===active?'active':'')+'" data-xdoc="'+d.id+'">'+fi(d.type,16)+'<span>'+esc(d.name)+'</span><i class="xdirty xmark" data-mid="'+d.id+'"></i></button>').join(''))).join('')+'</div><div class="xfoot"><button class="xrow" data-xact="relations">'+icon('graph')+'文档关系</button><button class="xrow" data-xact="terms">'+icon('book')+'语义词典</button></div>';
  tabs.innerHTML=opened.map(id=>{let d=get(id);return '<div class="xtab" role="tab" aria-selected="'+(active===id)+'"><button class="xopen" title="'+esc(d.name)+'" data-xdoc="'+id+'">'+fi(d.type)+'<span class="xcut">'+esc(d.name)+'</span></button><button class="xclose" title="关闭 '+esc(d.name)+'" aria-label="关闭 '+esc(d.name)+'" data-xclose="'+id+'"><b class="xdirty"></b>'+icon('x',14)+'</button></div>'}).join('');
  tabs.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest',inline:'nearest'});
  indicators()
}
function switchTo(id){
  const d=get(id);if(!d)return;
  modal.close();area.querySelector('.xempty')?.remove();
  if(!opened.includes(id))opened.push(id);
  active=id;collapsed.delete(d.group);
  for(const [k,v] of sessions)v.host.hidden=k!==id;
  renderFiles();mount(d);
  document.title=d.name+' · X-Builder';
}
function save(d){
  if(!d)return toast('请先打开文档');
  try{
    if(d.type==='json'){
      const issue=XB.json.inspect(d.data,/\.jsonc$/i.test(d.name));
      if(issue&&!window.confirm(issue+'\n文件未通过校验。仍然按原文保存到浏览器？'))return false;
    }
    let cp=clone(d);delete cp.dirty;
    try{
      if(cp.type==='table')validateTable(cp.data);
      if(cp.type==='diagram')validateDiagram(cp.data);
    }catch(error){toast('未保存 · '+error.message+'。可下载副本保留当前内容。');return false}
    const k=storePrefix+d.id,raw=JSON.stringify(cp);
    if(localStorage.getItem(k)!==(rawBase.get(d.id)??null)){
      toast('此文档的浏览器副本已变化。请下载当前内容，或创建副本后再保存。');
      return false;
    }
    localStorage.setItem(k,raw);
    rawBase.set(d.id,raw);
    saved.set(d.id,cp);d.dirty=false;sessions.get(d.id)?.controller.saved?.();indicators();
    toast('已保存至当前浏览器。可用下载按钮另存到磁盘')
  }catch(e){toast('浏览器存储不可用或容量不足，请下载文档副本');return false}
  return true;
}
function dispose(d){let node=sessions.get(d.id);node?.controller.dispose?.();node?.host.remove();sessions.delete(d.id)}
function close(d,confirmed=false){
  if(!d)return;
  if(d.dirty&&!confirmed){
    openDialog('保留未保存的更改？','<p>'+esc(d.name)+'</p><div class="xline">'+b('dismiss','','取消','outline','取消')+'<span class="xfill"></span><button class="xb-btn outline" id="xdiscard">放弃更改</button><button class="xb-btn xmain" id="xkeep">保存并关闭</button></div>');
    el('xkeep').onclick=()=>{if(save(d))close(d,true)};
    el('xdiscard').onclick=()=>close(d,true);return;
  }
  modal.close();dispose(d);
  let i=opened.indexOf(d.id);if(i>=0)opened.splice(i,1);
  if(d.dirty){
    if(saved.has(d.id))Object.assign(d,clone(saved.get(d.id)),{dirty:false});
    else if(original.has(d.id))Object.assign(d,clone(original.get(d.id)),{dirty:false});
    else docs.splice(docs.indexOf(d),1);
  }
  if(!get(d.id))edges=edges.filter(([a,b])=>a!==d.id&&b!==d.id);
  if(active===d.id)active=opened[Math.max(0,i-1)]||null;
  if(active)switchTo(active);
  else{renderFiles();area.innerHTML='<div class="xempty">'+logo.replace('<svg ','<svg width="48" ')+'<h2>开始编辑文档</h2><div class="xline">'+b('new','plus','新建文档','xmain','新建文档')+b('find','search','打开文档','outline','打开文档')+'</div></div>'}
}
function unique(name){let n=name,i=1;while(docs.some(x=>x.name.toLowerCase()===n.toLowerCase()))n=name.replace(/(\.[^.]+)?$/,m=>' ('+(++i)+')'+m);return n}
function duplicate(name,t,data){let d=add(unique(name),t,clone(data));d.dirty=true;switchTo(d.id);return d}
function templatePreview(t){
 const d=t.make(),xs=d.nodes.flatMap(n=>[n.x,n.x+n.w]),ys=d.nodes.flatMap(n=>[n.y,n.y+n.h]);
 const x=Math.min(...xs),y=Math.min(...ys),w=Math.max(...xs)-x,h=Math.max(...ys)-y;
 const center=id=>{let n=d.nodes.find(n=>n.id===id);return [n.x+n.w/2,n.y+n.h/2]};
 const edge=d.edges.map(e=>{
  const [a,b]=center(e.from),[c,f]=center(e.to);
  const path=e.start==='b'?'V'+((b+f)/2)+'H'+c+'V'+f:'H'+((a+c)/2)+'V'+f+'H'+c;
  return '<path d="M'+a+' '+b+path+'" fill="none" stroke="'+e.stroke+'" stroke-width="5"/>'
 }).join('');
 return '<svg aria-hidden="true" viewBox="'+[x-12,y-12,w+24,h+24].join(' ')+'">'+edge+d.nodes.map(n=>{
   if(n.kind==='text')return '<rect x="'+n.x+'" y="'+(n.y+n.h/2)+'" width="'+n.w*.7+'" height="8" rx="3" fill="#8296b7"/>';
   const attrs=' fill="'+n.fill+'" stroke="'+n.stroke+'" stroke-width="5"';
   if(n.kind==='diamond')return '<path d="M'+[n.x+n.w/2,n.y]+' L'+[n.x+n.w,n.y+n.h/2]+' '+[n.x+n.w/2,n.y+n.h]+' '+[n.x,n.y+n.h/2]+'Z"'+attrs+'/>';
   return '<rect x="'+n.x+'" y="'+n.y+'" width="'+n.w+'" height="'+n.h+'" rx="'+(n.kind==='use'?n.h/2:11)+'"'+attrs+'/>';
 }).join('')+'</svg>'
}
function templateList(){
 return XB.templates.map(t=>'<button class="xtpl" data-xtpl="'+t.id+'">'+templatePreview(t)+'<strong>'+esc(t.name)+'</strong><span>'+esc(t.description)+'</span></button>').join('')
}
function newDoc(t){
 if(!Object.hasOwn(types,t)){
    openDialog('新建文档','<div class="xblank">'+Object.keys(types).map(k=>'<button data-xnew="'+k+'">'+fi(k,21)+'<b>'+(k==='diagram'?'空白画布':types[k][0])+'</b></button>').join('')+'</div><h4>从图形模板开始</h4><div id="xtemplates">'+templateList()+'</div><button class="xrow" data-xact="open">'+icon('opened')+'打开本地文件的副本<small>Ctrl O</small></button>',true);return
 }
 const d=duplicate('未命名'+types[t][1],t,XB[t].blank());rename(d)
}
function rename(d){
 if(!d)return;
 let dot=d.name.lastIndexOf('.'),ext=d.name.slice(dot);
 openDialog('重命名文档','<div class="xline"><input class="xentry" id="xname" aria-label="名称"><b style="padding-bottom:10px">'+esc(ext)+'</b></div><div class="xerr"></div><div class="xline"><span class="xfill"></span>'+b('dismiss','','取消','outline','取消')+'<button id="xok" class="xb-btn xmain">确定</button></div>');
 let input=el('xname');input.value=d.name.slice(0,dot);input.select();
 el('xok').onclick=()=>{
  let v=input.value.trim(),name=v+ext;
  if(!v||/[\\/:*?"<>|\x00-\x1f]/.test(v)||docs.some(o=>o!==d&&o.name.toLowerCase()===name.toLowerCase())){q('#xform .xerr').textContent='请填写有效且不重复的名称';return}
  if(name!==d.name){d.name=name;d.dirty=dirty(d)}
  modal.close();renderFiles();document.title=d.name+' · X-Builder';
 };
 input.onkeydown=e=>{if(!e.isComposing&&e.key==='Enter'){e.preventDefault();e.stopPropagation();el('xok').click()}}
}


function download(name,body){
 const blob=new Blob([body],{type:'application/octet-stream'});
 if(blob.size>2097152)toast('此副本超过演示导入限制 2 MiB。可下载保存，无法在此原型重新打开。');
 const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;
 document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),3000);modal.close()
}
function delimited(data,sep){
 const encode=v=>{
   const raw=String(v??'');const s=/^[\t\r]|^\s*[=+@-]/.test(raw)&&!/^-\d+(\.\d+)?$/.test(raw)?"'"+raw:raw;
   return '"'+s.replaceAll('"','""')+'"'
 };
 return '\uFEFF'+[data.columns,...data.rows].map(row=>row.map(encode).join(sep)).join('\r\n')
}
function exportDoc(d){
 if(!d)return toast('请先打开文档');
 if(d.type==='table'){
  openDialog('下载表格','<p>原生表格保留列设置。CSV、TSV 仅保存文本，公式样式的字段会加单引号保护。</p><label class="xline" style="margin-bottom:12px"><input type="checkbox" id="xview">CSV / TSV 只导出筛选后的可见行，按当前排序</label>'+['xtable','csv','tsv'].map((k,i)=>'<button class="xrow" data-ext="'+k+'">'+icon('table')+['原生表格','逗号分隔文本','制表符分隔文本'][i]+'<small>.'+k+'</small></button>').join(''));
  for(const item of form.querySelectorAll('[data-ext]'))item.onclick=()=>{
    const ext=item.dataset.ext;download(d.name.replace(/\.[^.]+$/,'.'+ext),ext==='xtable'?JSON.stringify(d.data,null,2):delimited(el('xview').checked?sessions.get(d.id)?.controller.viewData?.()||d.data:d.data,ext==='csv'?',':'\t'))
  };return
 }
 download(d.name,typeof d.data==='string'?d.data:JSON.stringify(d.data,null,2))
}
function parseCsv(s,sep){
 let rows=[],row=[],cur='',quoted=false;
 s=s.replace(/\r\n?/g,'\n').replace(/\n$/,'');
 for(let i=0;i<s.length;i++){
  let c=s[i];
  if(quoted&&c==='"'&&s[i+1]==='"'){cur+='"';i++}
  else if(c==='"'&&(quoted||cur===''))quoted=!quoted;
  else if(!quoted&&(c===sep||c==='\n')){row.push(cur);cur='';if(c==='\n'){rows.push(row);row=[]}}
  else cur+=c
 }
 if(quoted)throw Error('引号不成对');
 row.push(cur);rows.push(row);return {columns:rows.shift(),rows}
}
function validateTable(v){
 if(!v||!Array.isArray(v.columns)||!v.columns.length||v.columns.length>100||!v.columns.every(x=>typeof x==='string')||!Array.isArray(v.rows)||v.rows.length>2000||!v.rows.every(r=>Array.isArray(r)&&r.length===v.columns.length&&r.every(x=>['number','boolean','string'].includes(typeof x))))throw Error('请检查表头、行列数和单元格内容。演示上限为 100 列、2000 行');
 if(v.types&&(!Array.isArray(v.types)||!v.types.every(t=>typeof t==='string')))throw Error('无效类型');
 if(v.choices&&(!Array.isArray(v.choices)||!v.choices.every(c=>c==null||Array.isArray(c)&&c.every(t=>typeof t==='string'))))throw Error('枚举值无效');
 if(v.widths&&(!Array.isArray(v.widths)||!v.widths.every(Number.isFinite)))throw Error('无效的列宽');
 return v
}
function validateDiagram(v){
 const good=s=>typeof s==='string'&&/^[\w.-]+$/.test(s);
 const check=o=>{ for(const [key,v] of Object.entries(o)){
  if(['__proto__','constructor','prototype'].includes(key))throw Error('无效属性');
  if(typeof v==='string'&&!['label','src','watermark'].includes(key)&&/[<>"'\x60;&]/.test(v))throw Error('不支持该图形属性');
  if(typeof v==='object'&&v)check(v)
 }};
 if(!v||!Array.isArray(v.nodes)||!Array.isArray(v.edges)||v.nodes.length>1000||v.edges.length>2000)throw Error('仅能打开原型生成的图形文件');
 check(v);const error=XB.diagram.validate(v);if(error)throw Error(error);let ids=new Set(v.nodes.map(n=>n.id));
 if(ids.size!==v.nodes.length||v.nodes.some(n=>!good(n.id)||!good(n.kind)||typeof n.label!=='string'||![n.x,n.y,n.w,n.h].every(Number.isFinite)||n.w<=0||n.h<=0)||v.edges.some(e=>!good(e.id)||(e.from!=null&&!ids.has(e.from))||(e.to!=null&&!ids.has(e.to))))throw Error('图形格式或端点无效');
 return v
}
el('xfopen').onchange=async e=>{
 const f=e.target.files[0];e.target.value='';if(!f)return;
 try{
  if(f.size>2097152)throw Error('演示文件应小于 2 MiB');
  const ext=f.name.split('.').pop().toLowerCase(),src=new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer());
  if(['md','markdown','json','jsonc'].includes(ext))duplicate(f.name,ext.startsWith('j')?'json':'markdown',src);
  else if(['xtable','csv','tsv'].includes(ext))duplicate(f.name.replace(/\.[^.]+$/,'.xtable'),'table',validateTable(ext==='xtable'?JSON.parse(src):parseCsv(src,ext==='csv'?',':'\t')));
  else if(ext==='xdiagram')duplicate(f.name,'diagram',validateDiagram(JSON.parse(src)));
  else throw Error('文件格式不受支持');
  toast('已打开副本，不会覆盖原文件')
 }catch(error){toast('打开失败 · '+error.message)}
};
function find(){
 openDialog('快速打开','<input placeholder="输入文件名或内容" aria-label="查找文档" id="xquery" class="xentry" autocomplete="off"><div class="xlist"></div>');
 const query=el('xquery'),results=q('#xform .xlist');
 query.oninput=()=>{
 const needle=query.value.toLowerCase().trim();results.innerHTML=list(docs.filter(d=>(d.name+' '+JSON.stringify(d.data)).toLowerCase().includes(needle)))||'<p>未找到相关文档</p>'
 };
 query.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)results.querySelector('[data-xdoc]')?.click()};
 query.oninput()
}
function terms(){
 if(!get('glossary'))add('语义词典.xtable','table',{columns:['术语','业务定义','接口字段','类型','说明'],rows:[
  ['订单号','一笔订单的唯一编号','orderId','文本','保留前导零'],['商品编码','单个可售规格','sku','文本','标识库存项'],['购买数量','本次下单件数','quantity','整数','大于零'],['订单状态','当前所处业务阶段','status','枚举','由业务操作触发迁移']]},'项目资料','glossary');
 switchTo('glossary')
}
let edges=[['md','flow','说明'],['flow','api','调用'],['api','fields','字段定义']];
function relations(){
 const d=get(active)||docs[0],adj=edges.filter(x=>[x[0],x[1]].includes(d.id)&&get(x[0])&&get(x[1]));
 const link=(e,i)=>{
  const [a,j,r]=e,forward=d.id===a,neighbor=get(forward?j:a);
  return '<div class="xbranch"><div class="xtie '+(forward?'':'reverse')+'"><span class="xcut" title="'+esc(r)+'">'+esc(r)+'</span>'+icon(forward?'arrow-right':'arrow-left',14)+'</div>'+
    '<button class="xneighbor" data-xdoc="'+neighbor.id+'" title="打开 '+esc(neighbor.name)+'">'+fi(neighbor.type)+'<span class="xcut">'+esc(neighbor.name)+'</span></button>'+
    '<button class="xb-btn small" data-xunlink="'+i+'" title="移除关联" aria-label="移除关联">'+icon('x',14)+'</button></div>';
 };
 openDialog('文档关系','<p>箭头指向被引用的文档。点击相邻文档即可打开。新增和移除关系仅影响本次演示。</p>'+
   '<div class="xnet"><div class="xhub" title="'+esc(d.name)+'">'+fi(d.type)+'<span class="xcut">'+esc(d.name)+'</span></div><div class="xlinks">'+(adj.map(link).join('')||'<div class="xunder" style="padding:20px">还没有关联，可从下方添加。</div>')+'</div></div>'+
   '<h4>从当前文档新增关联</h4><div class="xline"><input id="xlinktext" class="xentry" style="width:115px;margin:0" value="引用" maxlength="30" aria-label="关系名称"><select id="xtarget" style="margin:0;min-width:0" class="xentry" aria-label="关联文档">'+docs.filter(x=>x!==d).map(x=>'<option value="'+x.id+'">'+esc(x.name)+'</option>').join('')+'</select><button class="xb-btn xmain" id="xlinkadd">添加</button></div><div class="xerr" role="status"></div>',true);
 for(const button of form.querySelectorAll('[data-xunlink]'))button.onclick=()=>{
  const item=adj[Number(button.dataset.xunlink)];
  if(!item)return;
  edges=edges.filter(e=>e!==item);relations()
 };
 el('xlinkadd').onclick=()=>{
  const relation=[d.id,el('xtarget').value,el('xlinktext').value.trim()];
  if(!relation[2]||!relation[1]||edges.some(x=>x.join('|')===relation.join('|'))){q('#xform .xerr').textContent='请填写关系名称，且不要重复添加相同关联。';return}
  edges.push(relation);relations()
 }
}
function agent(){
 const d=get(active);if(!d)return toast('请先打开文档');
 const problem=d.type==='json'&&XB.json.inspect?.(d.data,/\.jsonc$/i.test(d.name));
 openDialog('智能体 · 上下文预览','<p>当前未连接智能体。选择当前文档的内容作为离线材料，预览不会发送数据。</p><div class="xn"><b>'+esc(d.name)+'</b>　'+(d.dirty?'未保存的工作副本':'当前版本')+'</div>'+(problem?'<p>无法导出结构化参数。'+esc(problem)+'</p>':'<label for="xgoal">交给智能体的问题</label><textarea id="xgoal" class="xentry" rows="3">请指出这份文档中未定义的边界条件，标明来源和需要我确认的选项。不要直接改动文件。</textarea><div class="xline"><span class="xfill"></span><button class="xb-btn xmain" id="xpackage">下载单文档上下文</button></div>')+'<h4>数据范围</h4><p>仅含当前页原文和上述问题，图片数据也可能包含在内。请先检查敏感内容。本原型不扫描磁盘，不执行 Skill。</p>');
 if(el('xpackage'))el('xpackage').onclick=()=>download('context.json',JSON.stringify({demo:true,instruction:el('xgoal').value,document:{type:d.type,name:d.name,data:d.data}},null,2))
}
function project(){
 openDialog('订单管理系统 · 演示项目','<p>这是可离线编辑的原型。保存仅写入当前浏览器的本地存储，刷新后可恢复已保存内容。请下载重要文档留存。</p>'+b('open','opened','打开本地副本','outline','打开本地副本')+'<h4>演示数据</h4><div class="xline"><span>'+docs.length+' 份文档 · '+saved.size+' 份已保存</span><div class="xfill"></div><button class="xb-btn outline" id="xreset">重置演示…</button></div>');
 el('xreset').onclick=()=>{
 openDialog('重置演示项目？','<p>这会清除本原型在当前浏览器里保存的文档及未保存修改。已下载的文件不受影响。</p><div class="xline">'+b('dismiss','','取消','outline','取消')+'<span class="xfill"></span><button class="xb-btn xmain" id="xclear">确认重置</button></div>');
 el('xclear').onclick=()=>{try{for(const k of Object.keys(localStorage))if(k.startsWith(storePrefix))localStorage.removeItem(k)}catch{} docs.forEach(d=>d.dirty=false);location.reload()}
 }
}
function handle(a){
 const d=get(active);
 switch(a){
 case'project':return project();
 case'dismiss':return modal.close();
 case'new':return newDoc();
 case'tree':side=!side;renderFiles();return;
 case'find':return find();
 case'agent':return agent();
 case'terms':return terms();
 case'relations':return relations();
 case'open':modal.close();return el('xfopen').click();
 case'save':modal.close();return save(d);
 case'export':modal.close();return exportDoc(d);
 case'rename':return rename(d);
 case'close':modal.close();return close(d);
 case'duplicate':if(d)return duplicate(d.name,d.type,d.data);return;
 case'actions':if(!d)return newDoc();return openDialog(d.name,[['rename','pencil','重命名','F2'],['duplicate','copy','创建副本',''],['save','save','保存至浏览器','Ctrl S'],['export','download','下载副本','Ctrl Shift S'],['relations','graph','文档关系',''],['close','x','关闭标签','Ctrl W']].map(([k,i,t,s])=>'<button class="xrow" data-xact="'+k+'">'+icon(i)+t+'<small>'+s+'</small></button>').join(''));
 case'help':return openDialog('快捷键与使用说明','<p>通过标签页切换编辑器。单击项目栏的文件重新打开。浏览器可能优先处理部分系统快捷键，可改用界面按钮。</p>'+[['新建文档','Ctrl N'],['打开本地副本','Ctrl O'],['快速打开','Ctrl P'],['保存于浏览器','Ctrl S'],['下载副本','Ctrl Shift S'],['显示或收起项目栏','Ctrl \\'],['撤销 / 重做','Ctrl Z / Y']].map(([k,c])=>'<div class="xrow">'+k+'<span class="xfill"></span><kbd>'+c+'</kbd></div>').join('')+'<h4>原型范围</h4><p>仅处理本地副本。导入支持 UTF-8，小于 2 MiB。CSV、TSV 使用首行作表头。原生表和图仅支持本原型格式。</p>');
 }
}
document.addEventListener('click',e=>{
 let z=e.target.closest('[data-xact],[data-xdoc],[data-xclose],[data-xnew],[data-xgroup],[data-xtpl]');if(!z)return;
 const v=z.dataset;
 if(v.xact)handle(v.xact);
 else if(v.xdoc)switchTo(v.xdoc);
 else if(v.xclose)close(get(v.xclose));
 else if(v.xtpl){const t=XB.templates.find(x=>x.id===v.xtpl);if(t)duplicate(t.description+'.xdiagram','diagram',t.make())}
 else if(v.xnew)newDoc(v.xnew);
 else if(v.xgroup!==undefined){let g=[...new Set(docs.map(d=>d.group))][v.xgroup];if(collapsed.has(g))collapsed.delete(g);else collapsed.add(g);renderFiles()}
});
document.addEventListener('keydown',e=>{
 if(e.isComposing||modal.open||e.defaultPrevented||document.querySelector('dialog[open]'))return;
 const text=e.target.closest('input,textarea,[contenteditable=true],select');
 if(e.key==='F2'&&!text&&!['diagram','table'].includes(get(active)?.type)){e.preventDefault();return rename(get(active))}
 if(!e.ctrlKey&&!e.metaKey)return;
 const k=e.key.toLowerCase(),cmd={s:e.shiftKey?'export':'save',o:'open',n:'new',p:'find',w:'close','\\':'tree'}[k];
 if(cmd){e.preventDefault();e.stopPropagation();if(e.target.matches('.xt-val,.xt-grid input,.xt-grid textarea,.inplace,[data-field=label]'))e.target.blur();handle(cmd)}
},true);
window.addEventListener('keydown',e=>{
 if(e.isComposing||e.defaultPrevented||!(e.ctrlKey||e.metaKey)||document.querySelector('dialog[open]')||e.target.closest('input,textarea,[contenteditable=true],select'))return;
 const k=e.key.toLowerCase();if(k==='z'||k==='y'){e.preventDefault();sessions.get(active)?.controller[k==='y'||e.shiftKey?'redo':'undo']?.()}
});
window.addEventListener('beforeunload',e=>{if(docs.some(d=>d.dirty)){e.preventDefault();e.returnValue=''}});
seeds();opened.push('flow','md','api','fields');
try{
 let bad=0;
 for(const k of Object.keys(localStorage).filter(k=>k.startsWith(storePrefix))){
  try{
   const raw=localStorage.getItem(k),d=JSON.parse(raw);
   if(!Object.hasOwn(types,d.type)||!/^(?:flow|md|api|fields|glossary|d[a-f\d]{32})$/.test(d.id)||storePrefix+d.id!==k||typeof d.name!=='string'||typeof d.group!=='string'||get(d.id)&&get(d.id).type!==d.type)throw Error();
   if(d.type==='table')validateTable(d.data);
   else if(d.type==='diagram')validateDiagram(d.data);
   else if(typeof d.data!=='string')throw Error();
   const clean={name:d.name,id:d.id,type:d.type,group:d.group,data:d.data};
   if(get(d.id))Object.assign(get(d.id),clean);else{docs.push(clean);opened.push(d.id)}
   saved.set(d.id,clone(clean));rawBase.set(d.id,raw)
  }catch{bad++}
 }
 if(bad)toast('有 '+bad+' 份缓存无法打开，原始缓存已保留。其余文档可继续编辑。');
}catch{toast('浏览器存储不可用或缓存版本不兼容，已加载示例')}
switchTo('flow');
})();
