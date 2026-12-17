(function(){
'use strict';
const XB = window.XB = window.XB || {};
const ink='#263752', blue='#315fea', line='#71839e';
const clone=o=>JSON.parse(JSON.stringify(o)), clamp=(x,a,b)=>Math.min(b,Math.max(a,x)), rnd=Math.round;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const rgb=c=>/^#[\da-f]{6}$/i.test(c)?c:'#ffffff';
const paths={
 left:'M14 6l-6 6 6 6M20 6l-6 6 6 6',right:'M10 6l6 6-6 6M4 6l6 6-6 6',
 down:'M6 9l6 6 6-6',next:'M9 6l6 6-6 6',minus:'M5 12h14',plus:'M5 12h14M12 5v14',
 close:'M6 6l12 12M18 6L6 18',check:'M4 13l5 5L20 6',
 preview:'M2 12q10-16 20 0-10 16-20 0M15 12a3 3 0 1 0-6 0 3 3 0 1 0 6 0',
 save:'M4 14v5h16v-5M7 10l5 5 5-5M12 15V3',find:'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0Zm-2 4.8 5 5',
 undo:'M9 5l-6 5 6 5M3 10h11q6 0 6 5t-6 5h-3',redo:'M15 5l6 5-6 5M21 10H10q-6 0-6 5t6 5h3',
 brush:'M4 4h13v6H4zM17 7h4v6h-9v3M10 16h4v5h-4z',
 bold:'M6 4h7a4 4 0 0 1 0 8H6zm0 8h9a4 4 0 0 1 0 8H6z',italic:'M10 4h8M6 20h8M14 4l-4 16',under:'M6 4v7a6 6 0 0 0 12 0V4M4 21h16',
 font:'M5 19l7-16 7 16M8 13h8',fill:'M4 4l8 8M8 5l-6 7 8 8 9-8-9-9zM2 12h17M20 15q-4 6 0 6t0-6',
 border:'M4 19l5-1L21 6l-4-4L5 14zM14 5l4 4',align:'M3 5h18M7 10h10M3 15h18M6 20h12',
 al:'M3 5h18M3 10h12M3 15h18M3 20h12',ar:'M3 5h18M9 10h12M3 15h18M9 20h12',
 width:'M3 5h18M3 11h18v1H3zM3 17h18v2H3z',dash:'M3 6h18M3 12h4m3 0h4m3 0h4M3 18h1m4 0h1m4 0h1m4 0h1',
 arrow:'M3 12h17M14 6l6 6-6 6',link:'M3 5h9v14h9M17 15l4 4-4 4M2 4h2v2H2z',
 arrange:'M4 3v18M8 5h10v5H8zM8 14h13v5H8z',more:'M4 11v2h1v-2zm7 0v2h1v-2zm7 0v2h1v-2z',
 select:'M5 3l15 9-7 1-4 7z',hand:'M8 13V5a1.5 1.5 0 0 1 3 0v6-8a1.5 1.5 0 0 1 3 0v8-6a1.5 1.5 0 0 1 3 0v7-4a1.5 1.5 0 0 1 3 0v7q0 7-7 7-4 0-6-3l-4-7q0-3 3-1l2 3',
 text:'M4 7V4h16v3M12 4v16m-4 0h8',rect:'M3 5h18v14H3z',
 fit:'M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5M8 8h8v8H8z',
 user:'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 20q0-6 8-6t8 6',
 order:'M8 5H5v16h14V5h-3M9 3h6v4H9zm0 9h6m-6 4h5',
 box:'M3 7l9-5 9 5v10l-9 5-9-5zm0 0 9 5 9-5m-9 5v10m-4-18 9 5',
 cart:'M2 4h3l3 12h10l3-9H6M9 20a1 1 0 1 1-2 0 1 1 0 1 1 2 0m10 0a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
 bell:'M10 21h4M4 17h16l-2-4V9a6 6 0 0 0-12 0v4zM12 2v1',
 pay:'M2 5h20v14H2zM2 10h20M6 15h4',lock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3',
 truck:'M2 6h12v11H9m-5 0H2V6m12 4h5l3 4v3h-2m-4 0h-2m-5 1a2 2 0 1 1-4 0 2 2 0 1 1 4 0m11 0a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
 sync:'M20 4v6h-6M4 20v-6h6M5 9a8 8 0 0 1 15 1M4 14a8 8 0 0 0 15 1',
 ok:'M21 12a9 9 0 1 0-18 0 9 9 0 1 0 18 0M8 12l3 3 5-6',
 panel:'M3 4h18v16H3zM14 4v16',image:'M3 4h18v16H3zM4 18l6-6 3 3 3-4 5 6M9 9a1 1 0 1 1-2 0 1 1 0 1 1 2 0'
};
const glyph=(name,size=17,color='currentColor')=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="${name==='bold'?2.9:1.75}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]||paths.rect}"/></svg>`;
const schemes=[
 ['#edf4ff','#719af6','#254576'],['#f2efff','#9a88e5','#514282'],['#e7f9f3','#46b89b','#176958'],
 ['#fff6df','#eab052','#80521b'],['#fff0f0','#ef9095','#973941'],['#edf8fe','#63b9e8','#1c5e82'],
 ['#ffffff','#8995aa',ink],['#f2f4f8','#a0abc0',ink],['#315fea','#2453df','#ffffff']
];
const styleFor=i=>{const [fill,stroke,color]=schemes[i];return {fill,stroke,color}};
const names={
 rect:'矩形',round:'圆角矩形',ellipse:'椭圆',diamond:'判断',parallelogram:'输入输出',triangle:'三角形',hex:'六边形',star:'五角星',note:'便签',text:'文本',line:'直线',arrow:'箭头',
 capsule:'开始 / 结束',process:'处理',sub:'子流程',data:'数据库',file:'文档',delay:'延时',manual:'人工输入',actor:'参与者',swim:'纵向泳道',hswim:'横向泳道',class:'类',use:'用例',code:'代码块',bubble:'气泡',image:'图片',
 topic:'中心主题',branch:'分支主题',child:'子主题',button:'按钮',input:'输入框',panel:'面板',person:'成员',department:'部门',chart:'柱状图'
};
const library=[
 ['常用图形','rect round ellipse diamond parallelogram triangle hex star note text line arrow'],
 ['流程图','capsule process diamond sub data file manual delay parallelogram'],
 ['思维导图','topic branch child'],['UML 类图','class rect arrow'],['用例图','actor use arrow'],['泳道图','swim hswim rect'],['UI 设计','button input panel bubble image text'],['组织结构图','person department round'],['更多图形','chart code note']
];
let serial=0;
const uid=()=>('x'+Date.now().toString(36)+(++serial).toString(36));
const blank=()=>({nodes:[],edges:[],grid:true,snap:true,bridge:true,bg:'#f7f9fc',width:1280,height:900});
function makeNode(kind,cx,cy,label,theme=0){
 const [w,h]=({triangle:[92,82],star:[88,84],diamond:[156,92],actor:[76,102],ellipse:[114,62],note:[120,104],code:[224,108],swim:[534,340],hswim:[540,312],class:[158,112],chart:[166,108],panel:[210,144],data:[128,68],text:[130,38],child:[116,38]})[kind]||[136,52];
 const special=({note:3,button:8,topic:8,class:6,actor:6,input:6,panel:6,code:7,swim:6,hswim:6})[kind];
 const def={use:'用例',diamond:'判断条件',round:'处理步骤',rect:'步骤',capsule:'开始',text:'双击编辑文本',code:'const total = 0;',class:'Order\n+ id: string\n+ close(): void',swim:'泳道一|泳道二|泳道三',hswim:'泳道一|泳道二|泳道三',chart:'12, 28, 20, 36, 18'};
 return {id:uid(),kind,x:cx-w/2,y:cy-h/2,w,h,label:label??def[kind]??names[kind],...styleFor(special??theme),size:kind==='code'?13:16,width:1.6,radius:9,...(kind==='text'?{noFill:true,width:0}:{}),...(kind==='code'?{font:'Consolas',align:'left'}:{})};
}
const makeEdge=(from,to,start,end,label='')=>({id:uid(),from,to,start,end,label,stroke:line,width:1.9,color:ink,route:'round',head:'filled',tail:'none',size:14});
function seed(){
 const d=blank();
 const pool=Object.assign(makeNode('swim',351,302,'客户|订单系统|仓储系统'),{id:'lanes',x:0,y:0,w:702,h:604,seed:true});
 d.nodes.push(pool);
 [
 ['start',0,0,'capsule','提交订单',2,'cart'],['create',1,0,'round','创建订单',0,'order'],['stock',2,0,'data','查询库存',1],
 ['revise',0,1,'round','修改订单',0,'border'],['alert',1,1,'round','通知缺货',4,'bell'],['enough',2,1,'diamond','库存充足？',3],
 ['pay',0,2,'round','确认付款',0,'pay'],['request',1,2,'round','发起支付',0,'pay'],['reserve',2,2,'round','锁定库存',1,'lock'],
 ['paid',0,3,'diamond','支付成功？',3],['update',1,3,'round','更新订单',0,'sync'],['pack',2,3,'round','拣货打包',1,'box'],
 ['finish',0,4,'capsule','订单完成',2,'ok'],['sync',1,4,'round','同步物流',0,'sync'],['ship',2,4,'round','发货出库',1,'truck']
 ].forEach(([id,col,row,kind,label,theme,icon])=>{
   const n=makeNode(kind,117+234*col,107+110*row,label,theme);
   d.nodes.push({...n,id,icon,weight:true});
 });
 const chain=(ids,start,end,labels=[])=>ids.split(' ').forEach((id,i,a)=>{
   if(!i)return;
   let label=labels[i-1]||'';
   d.edges.push({...makeEdge(a[i-1],id,start,end,label),...(label?{color:label==='是'?'#198467':'#ca6151'}:{})});
 });
 chain('start create stock','r','l');chain('stock enough reserve','b','t',['','是']);
 chain('enough alert revise','l','r',['否']);chain('revise start','t','b');
 chain('reserve request pay','l','r');chain('pay paid','b','t');
 chain('paid update pack','r','l',['是']);chain('paid pay','l','l',['否']);
 chain('pack ship','b','t');chain('ship sync finish','l','r');
 return d;
}
const css=`
.xbg{position:relative;height:100%;width:100%;min-height:0;min-width:0;flex:1;display:flex;flex-direction:column;overflow:hidden;background:white;color:#253349;font-size:13px;--bd:#e1e6ef;--mut:#6b778c;--b:#315fea;--lite:#edf3ff;container-type:inline-size;user-select:none;isolation:isolate}
.xbg *{box-sizing:border-box}
.xbg button,.xbg input,.xbg select,.xbg textarea{font:inherit;color:inherit;letter-spacing:normal}
.xbg button{display:inline-flex;align-items:center;justify-content:center;flex:none;gap:5px;border:0;padding:0;border-radius:5px;cursor:pointer;line-height:1.25;background:none}
.xbg button:hover:not(:disabled){background:#eef2f8;color:#2548a5}
.xbg button.active,.xbg button.active:hover{color:var(--b);background:var(--lite)}
.xbg button:disabled{opacity:.38;cursor:default}
.xbg svg{display:block;flex:none}
.xbg input,.xbg select,.xbg textarea{border:1px solid #dbe1eb;border-radius:5px;background:#fff;padding:5px 7px;min-width:0;outline:none}
.xbg select{cursor:pointer}
.xbg input:focus,.xbg textarea:focus,.xbg select:focus{border-color:#6e98fe;box-shadow:0 0 0 2px #315fea14}
.xbg .gm,.xbg .gt{display:flex;align-items:center;flex:none;gap:3px;height:33px;padding:0 10px;border-bottom:1px solid var(--bd)}
.xbg .gm button{padding:0 8px;height:25px;font-size:12.5px}
.xbg .gm .aux{font-size:12px;color:#526078}
.xbg .space{flex:1}
.xbg .gt{height:41px;gap:2px;overflow:auto hidden;scrollbar-width:none;color:#3e4e65}
.xbg .gt::-webkit-scrollbar,.xbg .lib::-webkit-scrollbar,.xbg .props::-webkit-scrollbar{display:none}
.xbg .gt button,.xbg .flt button,.xbg .micro{min-width:27px;height:27px;padding:0 5px;gap:3px}
.xbg .gt .combo{border:1px solid var(--bd);height:26px;justify-content:space-between;padding:0 6px;font-size:12px}
.xbg .gt .sep,.xbg .flt .sep{height:18px;width:1px;background:var(--bd);margin:0 5px;flex:none}
.xbg .pig{position:relative;display:grid;place-items:center;height:22px;padding-bottom:2px}
.xbg .pig i{position:absolute;bottom:0;left:0;right:0;height:3px;border-radius:1px}
.xbg .workspace{display:flex;flex:1;min-height:0;min-width:0}
.xbg .shelf,.xbg .inspector{flex:none;display:flex;flex-direction:column;min-height:0;overflow:hidden;background:#fff}
.xbg .shelf{width:144px;border-right:1px solid var(--bd)}
.xbg .inspector{width:208px;border-left:1px solid var(--bd)}
.xbg .shd,.xbg .tabs{display:flex;align-items:center;justify-content:space-between;min-height:38px;font-weight:600;padding:0 9px 0 13px}
.xbg .shd .micro,.xbg .tabs .micro{color:#818da0}
.xbg .lookup{margin:0 10px 10px;display:flex;align-items:center;position:relative;color:#8c99ac}
.xbg .lookup svg{position:absolute;left:7px;pointer-events:none}
.xbg .lookup input{width:100%;font-size:12px;color:#34425b;background:#f7f9fc;border-color:#e5eaf1;padding:5px 5px 5px 27px;height:28px}
.xbg input::placeholder{color:#909eb2}
.xbg .lib,.xbg .props{overflow:auto;scrollbar-width:none;min-height:0;overscroll-behavior:contain}
.xbg button.libhd{font-size:12px;font-weight:550;justify-content:flex-start;width:100%;padding:0 10px;height:33px;border-radius:0;border-top:1px solid #edf0f5;color:#334158;gap:6px}
.xbg .libhd svg{color:#7e8ba1}
.xbg .tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:3px;padding:0 9px 10px}
.xbg .tiles button{height:33px;color:#576781;cursor:grab}
.xbg .tiles button:hover{background:var(--lite);color:var(--b)}
.xbg .tiles button svg{pointer-events:none}
.xbg .tabs{padding:0 6px 0 10px;border-bottom:1px solid var(--bd);font-weight:400}
.xbg .tabs button:not(.micro){padding:0 6px;border-radius:0;height:37px;border-bottom:2px solid transparent;color:#59657a}
.xbg .tabs button.sel{color:var(--b);font-weight:600;border-bottom-color:var(--b)}
.xbg .props{font-size:12px}
.xbg .sect{padding:13px 14px;border-bottom:1px solid #e9edf3;display:flex;flex-direction:column;gap:10px}
.xbg .sect h4{margin:0;font-size:12.5px;color:#24344d;font-weight:600;display:flex;align-items:center;justify-content:space-between;gap:4px}
.xbg .sect h4 small{font-weight:400;color:var(--mut);font-size:11px}
.xbg .row{display:flex;align-items:center;gap:7px;min-height:26px;color:#4c5c74}
.xbg .row>span:first-child{min-width:42px;color:#63718a;flex:none}
.xbg .row input[type=range]{flex:1;height:14px;padding:0;accent-color:var(--b)}
.xbg .props select,.xbg .props input:not([type=checkbox]):not([type=range]),.xbg .props textarea{width:100%;height:29px;padding:3px 6px;color:#34435b}
.xbg .props textarea{height:64px;resize:vertical}
.xbg .props .pick{height:29px;border:1px solid #dbe1eb;border-radius:5px;justify-content:flex-start;padding:4px 7px;min-width:0;flex:1;background:#fff;gap:7px;font-size:12px;font-variant-numeric:tabular-nums}
.xbg .pick i{height:16px;width:17px;border-radius:3px;box-shadow:inset 0 0 0 1px #25335518}
.xbg .pick svg{margin-left:auto}
.xbg .swatches{display:grid;grid-template-columns:repeat(6,1fr);gap:6px}
.xbg .swatches button{height:25px;border:1.25px solid;border-radius:5px;font-size:13px;font-weight:600}
.xbg .swatches button.on{outline:1px solid var(--b);outline-offset:2px}
.xbg .chip{display:flex;gap:6px;flex:1}
.xbg .chip button{border:1px solid var(--bd);height:28px;flex:1;min-width:0;font-size:12px}
.xbg .duo{display:grid;grid-template-columns:1fr 1fr;gap:8px 6px}
.xbg .duo .row{gap:3px}
.xbg .duo .row>span:first-child{min-width:16px;text-align:center}
.xbg input[type=checkbox]{accent-color:var(--b);margin:0;width:14px;height:14px}
.xbg label{display:flex;align-items:center;gap:7px;cursor:pointer;color:#495974}
.xbg .surface{position:relative;flex:1;min-width:0;overflow:hidden;outline:none;touch-action:none}
.xbg .paper{position:absolute;inset:0;overflow:hidden;width:100%;height:100%;display:block;touch-action:none}
.xbg .flt{position:absolute;bottom:14px;display:flex;gap:2px;align-items:center;box-shadow:0 2px 7px #263a5a0d,0 1px 2px #263a5a08;border:1px solid #dfe4ef;background:#fff;border-radius:8px;padding:3px;font-size:12px;color:#394964}
.xbg .flt.tools{left:14px}
.xbg .flt.zoom{right:14px}
.xbg .flt button.percent{min-width:54px}
.xbg .reveal{position:absolute;top:10px;background:#fff;border:1px solid var(--bd);box-shadow:0 1px 3px #15233710;color:#67738a}
.xbg [data-node]{cursor:move}
.xbg .port{opacity:0;cursor:crosshair}
.xbg [data-node]:hover .port,.xbg .linking .port{opacity:1}
.xbg .panning *{cursor:grab!important}
.xbg .linking [data-node]{cursor:crosshair}
.xbg .popup{position:absolute;background:#fff;border:1px solid #dce2ed;box-shadow:0 6px 26px #1b324520,0 1px 4px #2236520a;border-radius:9px;padding:5px;min-width:172px;max-height:calc(100% - 16px);overflow:auto;z-index:12;font-size:12.5px}
.xbg .popup hr{border:0;border-top:1px solid #e8edf5;margin:4px}
.xbg .popup button.item{width:100%;height:29px;padding:0 10px;justify-content:flex-start;gap:9px;display:flex;white-space:nowrap}
.xbg .popup button.item:hover{background:#eef4ff;color:var(--b)}
.xbg .item small{color:#8a98ad;margin-left:auto;padding-left:18px;font-size:11px}
.xbg .popup .grid{display:grid;grid-template-columns:repeat(6,24px);gap:6px;padding:7px}
.xbg .popup .grid button{height:24px;border:1px solid #0001}
.xbg .popup .grid button:hover{outline:2px solid var(--b);outline-offset:1px}
.xbg .popup label{padding:6px 8px;justify-content:space-between}
.xbg .popup input[type=color]{height:26px;padding:2px;width:38px}
.xbg .modal{position:absolute;inset:0;z-index:15;display:grid;place-items:center;background:#1e305138}
.xbg .dialog{background:white;padding:18px;border-radius:12px;box-shadow:0 9px 34px #20325225;width:min(345px,90%);max-height:94%;overflow:auto;display:flex;flex-direction:column;gap:13px}
.xbg .dialog h3{margin:0;font-size:15px}
.xbg .dialog label{display:block}
.xbg .dialog input,.xbg .dialog textarea{width:100%;padding:8px;margin-top:5px}
.xbg .dialog textarea{min-height:103px;resize:vertical}
.xbg .foot{display:flex;gap:7px;justify-content:flex-end}
.xbg .dialog button{padding:7px 14px;border:1px solid var(--bd)}
.xbg button.primary,.xbg button.primary:hover{background:var(--b);color:white;border-color:var(--b)}
.xbg .inplace{position:absolute;resize:none;overflow:auto;z-index:9;transform:translate(-50%,-50%);border:1px solid var(--b);padding:8px;box-shadow:0 2px 12px #15294918;text-align:center;line-height:1.45;user-select:text}
.xbg .empty{padding:16px 12px;color:#7c8ca3;font-size:12px;text-align:center}
@container (max-width:1000px){.xbg .shelf{width:130px}.xbg .inspector{width:190px}.xbg .sect{padding:12px 11px}.xbg .gt .sep{margin:0 3px}.xbg .gt button{padding:0 4px}.xbg .tiles{padding-left:6px;padding-right:6px}}
@container (max-width:860px){.xbg .shelf{width:120px}.xbg .inspector{width:182px}.xbg .gm{gap:0}.xbg .gm button{padding:0 6px}.xbg .sect{padding:11px 9px}}
@container (max-width:670px){.xbg .gm button.aux{display:none}.xbg .gm{padding:0 5px}.xbg .gm button{padding:0 4px;font-size:12px}.xbg .flt button{min-width:23px;padding:0 3px}.xbg .flt{gap:0}.xbg .flt.tools{left:6px}.xbg .flt.zoom{right:6px}}
`;

function geometry(k,w,h,r=6){
 const rect=(radius=0)=>`<rect width="${w}" height="${h}" rx="${radius}"/>`;
 const p=s=>`<path d="${s}"/>`,a=w*.18,b=h*.18;
 switch(k){
  case 'ellipse':case 'use':return `<ellipse cx="${w/2}" cy="${h/2}" rx="${w/2}" ry="${h/2}"/>`;
  case 'diamond':return p(`M${w/2} 0L${w} ${h/2} ${w/2} ${h} 0 ${h/2}Z`);
  case 'triangle':return p(`M${w/2} 0L${w} ${h}H0Z`);
  case 'parallelogram':return p(`M${a} 0H${w}L${w-a} ${h}H0Z`);
  case 'hex':return p(`M${a} 0H${w-a}L${w} ${h/2} ${w-a} ${h}H${a}L0 ${h/2}Z`);
  case 'star':return p('M'+Array.from({length:10},(_,i)=>[w*(.5+Math.sin(i*Math.PI/5)*(i%2?.22:.5)),h*(.55-Math.cos(i*Math.PI/5)*(i%2?.24:.55))].join(' ')).join('L')+'Z');
  case 'manual':return p(`M0 ${b*2}L${w} 0V${h}H0Z`);
  case 'delay':return p(`M0 0H${w*.67}C${w*1.1} 0 ${w*1.1} ${h} ${w*.67} ${h}H0Z`);
  case 'sub':return rect()+p(`M${a*.65} 0V${h}M${w-a*.65} 0V${h}`);
  case 'file':return p(`M0 0H${w}V${h-b}C${w*.6} ${h-2.6*b} ${w*.4} ${h+1.9*b} 0 ${h-b*.4}Z`);
  case 'data':return p(`M0 ${b}C0 ${-b/3} ${w} ${-b/3} ${w} ${b}V${h-b}C${w} ${h+b/3} 0 ${h+b/3} 0 ${h-b}ZM0 ${b}C0 ${b*2.34} ${w} ${b*2.34} ${w} ${b}`);
  case 'note':return p(`M0 0H${w-a}L${w} ${b*1.35}V${h}H0ZM${w-a} 0V${b*1.35}H${w}`);
  case 'bubble':return p(`M0 0H${w}V${h-b}H${2*a}L${a} ${h}V${h-b}H0Z`);
  case 'class':case 'panel':return rect(2)+p(`M0 ${.32*h}H${w}`+(k==='class'?`M0 ${.66*h}H${w}`:''));
  case 'actor':return `<circle cx="${w*.5}" cy="${b}" r="${b}"/>`+p(`M${w*.5} ${b*2}V${h*.6}L${w*.25} ${h*.8}M${w*.5} ${h*.6}L${w*.75} ${h*.8}M0 ${h*.5}H${w}`);
  case 'line':case 'arrow':return p(`M0 ${h}L${w} 0`+(k==='arrow'?`M${w*.6} 0H${w}V${h*.45}`:''));
  case 'swim':case 'hswim':return rect(1)+p(k==='swim'?`M0 ${h*.28}H${w}M${w/3} 0V${h}M${w*2/3} 0V${h}`:`M${w*.26} 0V${h}M0 ${h/2}H${w}`);
  case 'capsule':case 'topic':return rect(h/2);
  case 'child':return p(`M0 ${h}H${w}`)+`<rect width="${w}" height="${h}" fill="transparent" stroke="none"/>`;
  case 'chart':return p(`M0 0V${h}H${w}M${w*.23} ${h}V${h*.54}h${w*.14}V${h}M${w*.52} ${h}V${h*.15}h${w*.14}V${h}M${w*.8} ${h}V${h*.35}h${w*.14}V${h}`);
  default:return rect(['rect','process','text','image'].includes(k)?0:r);
 }
}
function mini(k){
 if(['text','image'].includes(k))return glyph(k,22);
 if(k==='code')return '&lt;/&gt;';
 const [w,h]=['triangle','star','actor','data'].includes(k)?[20,20]:k==='diamond'?[26,20]:[25,16];
 return `<svg width="30" height="24" viewBox="-2 -2 ${w+4} ${h+4}" fill="#f6f9ff" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round">${geometry(k,w,h,4)}${k==='input'?'<path d="M4 4v8"/>':''}${k==='button'?'<path d="M7 8h11"/>':''}</svg>`;
}
const pool=n=>n.kind==='swim'||n.kind==='hswim';
function validate(d){
 if(!d||!Array.isArray(d.nodes)||!Array.isArray(d.edges))return '图形文件缺少 nodes 或 edges 数组';
 const finite=v=>Number.isFinite(v)&&Math.abs(v)<=1e7;
 const ids=new Set(),nodes=new Set();
 for(const n of d.nodes.concat(d.edges)){
   if(!n||typeof n!=='object'||typeof n.id!=='string'||!n.id.trim())return '图形和连线必须有字符串 ID';
   if(ids.has(n.id))return '图形和连线的 ID 不能重复';
   ids.add(n.id);
   if(typeof n.label!=='string')return '图形和连线的 label 必须是文字';
   for(const key of ['size','width','radius','opacity','space']){
     if(key in n&&!finite(n[key]))return key+' 必须是有限数字';
   }
   if(n.size!=null&&n.size<=0)return '字号必须大于 0';
   for(const key of ['fill','stroke','color']){
     if(key in n&&(typeof n[key]!=='string'||!/^#[0-9a-f]{6}$/i.test(n[key])))return '请使用 #RRGGBB 格式的颜色';
   }
   if(n.icon!=null&&(typeof n.icon!=='string'||!Object.hasOwn(paths,n.icon)))return '图形图标无效';
   if(n.src!=null&&(typeof n.src!=='string'||!/^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(n.src)))return '图形中的图片必须是有效的内嵌位图';
 }
 for(const n of d.nodes){
   if(typeof n.kind!=='string'||!Object.hasOwn(names,n.kind))return '图形类型 kind 无效';
   if(![n.x,n.y,n.w,n.h].every(finite)||n.w<=0||n.h<=0)return '图形坐标或宽高无效';
   nodes.add(n.id);
 }
 for(const e of d.edges){
   if(e.kind)return '连线不能使用图形类型 kind';
   for(const [id,side,p] of [[e.from,e.start,e.p],[e.to,e.end,e.q]]){
     if(id!=null&&(!nodes.has(id)||!sides.includes(side)))return '连线必须引用已有图形和有效端口（t、r、b、l）';
     if((id==null||p!=null)&&(!p||!finite(p.x)||!finite(p.y)))return '独立连线的端点坐标无效';
   }
 }
 if(d.page&&(![d.width,d.height].every(finite)||d.width<=0||d.height<=0))return '画布尺寸无效';
 if(d.bg!=null&&(typeof d.bg!=='string'||!/^#[0-9a-f]{6}$/i.test(d.bg)))return '画布背景颜色无效';
 return null;
}
const dash=n=>({dash:'8 5',dot:'1 5',mixed:'9 4 2 4'})[n.dash]||'none';
const pos=(x,y)=>({x,y}), center=n=>pos(n.x+n.w/2,n.y+n.h/2), dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const within=(n,p,pad=0)=>n.x-pad<=p.x&&p.x<=n.x+n.w+pad&&n.y-pad<=p.y&&p.y<=n.y+n.h+pad;
const dirs={t:[0,-1],r:[1,0],b:[0,1],l:[-1,0]},sides=Object.keys(dirs);
const shift=(p,s,r)=>pos(p.x+dirs[s][0]*r,p.y+dirs[s][1]*r);
const pin=(n,s)=>pos(n.x+n.w*(1+dirs[s][0])/2,n.y+n.h*(1+dirs[s][1])/2);
const nearest=(n,p)=>sides.slice().sort((a,b)=>dist(pin(n,a),p)-dist(pin(n,b),p))[0];
function bounds(nodes){
 if(!nodes.length)return {x:0,y:0,w:0,h:0};
 const x=Math.min(...nodes.map(n=>n.x)),y=Math.min(...nodes.map(n=>n.y));
 return {x,y,w:Math.max(...nodes.map(n=>n.x+(n.w||0)))-x,h:Math.max(...nodes.map(n=>n.y+(n.h||0)))-y};
}
function route(e,map,obstacles){
 const a=map.get(e.from),b=map.get(e.to);
 const p=a?pin(a,e.start):e.p,q=b?pin(b,e.end):e.q;
 if(e.route==='straight')return [p,q];
 const clearance=Math.min(18,dist(p,q)/3);
 const u=a?shift(p,e.start,clearance):p,v=b?shift(q,e.end,clearance):q;
 const viaX=x=>[pos(x,u.y),pos(x,v.y)],viaY=y=>[pos(u.x,y),pos(v.x,y)];
 const candidates=[[pos(u.x,v.y)],[pos(v.x,u.y)],viaX((u.x+v.x)/2),viaY((u.y+v.y)/2)];
 const simplify=points=>{
   const out=[];
   for(const c of points){
     const j=out.length-1,l=out[j],k=out[j-1];
     if(l&&dist(l,c)<.001)continue;
     if(k&&((k.x===l.x&&l.x===c.x&&(l.y-k.y)*(c.y-l.y)>=0)||(k.y===l.y&&l.y===c.y&&(l.x-k.x)*(c.x-l.x)>=0)))out.pop();
     out.push(c);
   }
   return out.length>1?out:[p,q];
 };
 let best,low=Infinity;
 const hit=(s,t,n)=>s.x===t.x?s.x>n.x&&s.x<n.x+n.w&&Math.min(s.y,t.y)<n.y+n.h&&Math.max(s.y,t.y)>n.y:s.y>n.y&&s.y<n.y+n.h&&Math.min(s.x,t.x)<n.x+n.w&&Math.max(s.x,t.x)>n.x;
 function test(inner){
   const arr=simplify([p,u,...inner,v,q]);
   let cost=arr.length*12;
   for(let i=1;i<arr.length;i++){
     const s=arr[i-1],t=arr[i];cost+=dist(s,t);
     if(cost>=low)return;
     for(const n of obstacles)if(hit(s,t,n))cost+=10000;
   }
   if(cost<low){best=arr;low=cost}
 }
 for(const list of candidates)test(list);
 if(low>=10000){
   for(const n of obstacles){
     test(viaX(n.x-14));test(viaX(n.x+n.w+14));test(viaY(n.y-14));test(viaY(n.y+n.h+14));
   }
 }
 return best;
}
function curve(points,rounded,bridges){
 let out=`M${points[0].x} ${points[0].y}`,last=points[0];
 const toward=(p,q,r)=>{const d=dist(p,q)||1;return pos(p.x+(q.x-p.x)*r/d,p.y+(q.y-p.y)*r/d)};
 for(let i=1;i<points.length;i++){
   const p=points[i],next=points[i+1],r=rounded&&next?Math.min(10,dist(last,p)*.5,dist(p,next)*.5):0;
   const a=r?toward(p,last,r):p;
   if(bridges&&last.y===a.y){
     const sign=Math.sign(a.x-last.x);
     const hits=bridges.filter(([u,v])=>u.x===v.x&&(u.x-last.x)*sign>6&&(a.x-u.x)*sign>6&&(u.y-a.y)*(v.y-a.y)<0).map(([u])=>u.x).sort((u,v)=>(u-v)*sign);
     let prev=last.x;
     for(const x of hits)if(Math.abs(x-prev)>8){out+=`L${x-sign*4} ${a.y}q${sign*4} -9 ${sign*8} 0`;prev=x}
   }
   out+=`L${a.x} ${a.y}`;
   last=r?toward(p,next,r):p;
   if(r)out+=`Q${p.x} ${p.y} ${last.x} ${last.y}`;
 }
 return out;
}
function tip(p,q,type,stroke,width){
 if(!type||type==='none')return '';
 let body=type==='dot'?'<circle cx="-3" r="3"/>':type==='open'?'<path d="M-8 -4L0 0-8 4" fill="none" stroke-width="1.8"/>':type==='diamond'?'<path d="M0 0L-6 -4 -12 0 -6 4Z"/>':'<path d="M0 0L-8 -4 -7 0 -8 4Z"/>';
 return `<g transform="translate(${p.x} ${p.y}) rotate(${Math.atan2(p.y-q.y,p.x-q.x)*180/Math.PI}) scale(${.7+width*.17})" fill="${stroke}" stroke="${stroke}">${body}</g>`;
}
function middle(points){
 let total=0;for(let i=1;i<points.length;i++)total+=dist(points[i-1],points[i]);
 let half=total/2;
 for(let i=1;i<points.length;i++){
   const p=points[i-1],q=points[i],d=dist(p,q)||1;
   if(half<=d)return pos(p.x+(q.x-p.x)*half/d,p.y+(q.y-p.y)*half/d);
   half-=d;
 }
 return points[0];
}
const textWidth=(s,size)=>Array.from(s).reduce((sum,c)=>sum+size*(c.charCodeAt(0)>255?1:.57),0);
function renderText(n){
 const {w,h,kind:k}=n,size=n.size||16;
 let lines=[],max=Math.max(12,(n.vertical?h:w)*(k==='diamond'?.68:.94)-6);
 for(const s of String(n.label||'').split('\n')){
   let cur='';
   for(const ch of s){if(cur&&textWidth(cur+ch,size)>max){lines.push(cur);cur=''}cur+=ch}
   lines.push(cur);
 }
 const height=size*(n.space||1.35),single=lines.length===1;
 const icon=single&&n.icon&&n.align!=='right'&&n.align!=='left'&&max>textWidth(lines[0],size)+24;
 const dx=n.align==='left'?-w/2+9:n.align==='right'?w/2-9:icon?size*.78:0;
 let dy=(k==='data'?h*.075:k==='triangle'||k==='manual'?h*.13:k==='bubble'||k==='file'?-h*.07:k==='actor'?h*.43:k==='panel'?h*.12:0);
 if(n.valign==='top')dy=-(h-lines.length*height)/2+4;
 if(n.valign==='bottom')dy=(h-lines.length*height)/2-4;
 const iconSvg=icon?`<g transform="translate(${-(textWidth(lines[0],size)+size*1.56)/2} ${dy-size*.58})">${glyph(n.icon,size*1.15,rgb(n.color))}</g>`:'';
 return `<g transform="translate(${w/2} ${h/2}) rotate(${n.vertical?-90:0})" fill="${rgb(n.color)}" font-size="${size}" font-weight="${n.weight?550:400}" font-family="${esc(n.font||'Microsoft YaHei')}, sans-serif" font-style="${n.italic?'italic':'normal'}" text-decoration="${n.under?'underline':'none'}" text-anchor="${n.align==='left'?'start':n.align==='right'?'end':'middle'}" pointer-events="none">${iconSvg}${lines.map((s,i)=>`<text x="${dx}" y="${dy+(i-(lines.length-1)/2)*(k==='class'?h/3:height)+size*.36}">${esc(s)}</text>`).join('')}</g>`;
}
function swimlane(n){
 const {w,h}=n,vertical=n.kind==='swim',labels=n.label.split('|'),len=labels.length,sw=vertical?w/len:Math.min(w*.28,106),sh=vertical?Math.min(46,h/4):h/len;
 let html=`<rect width="${w}" height="${h}" rx="8" fill="${rgb(n.fill)}" fill-opacity="${n.noFill?0:.72}" pointer-events="none"/>`;
 labels.forEach((s,i)=>{
   const x=vertical?i*sw:0,y=vertical?0:i*sh,theme=[0,1,2][i%3],size=n.size||16;
   const color=schemes[theme][2],dx=sw/2,dy=sh/2;
   html+=`<g transform="translate(${x} ${y})">
     <rect x="0.7" y="0.7" width="${sw-1.4}" height="${sh-1.4}" rx="${i===0||i===len-1?5:0}" fill="${schemes[theme][0]}"/>
     <path d="${vertical?`M0 ${sh}H${sw}`:`M${sw} 0V${sh}`}" stroke="#d3ddec"/>
     ${i?`<path d="${vertical?`M0 0V${h}`:`M0 0H${w}`}" stroke="#c7d2e3" stroke-width="1.25" stroke-dasharray="6 5"/>`:''}
     ${n.seed?`<g transform="translate(${dx-(textWidth(s,size)+26)/2} ${dy-10})">${glyph(['user','order','box'][i%3],20,['#3d6cc6','#8263cc','#189777'][i%3])}</g>`:''}
     <text x="${dx+(n.seed?13:0)}" y="${dy+size*.36}" font-size="${size}" text-anchor="middle" font-weight="600" fill="${color}">${esc(s)}</text>
   </g>`;
 });
 return html+`<rect width="${w}" height="${h}" rx="8" fill="none" stroke="${n.seed?'#cad5e5':rgb(n.stroke)}" stroke-width="${n.width}" pointer-events="stroke"/>`;
}
function shape(n){
 if(pool(n))return swimlane(n);
 let geo=geometry(n.kind,n.w,n.h,n.radius),txt=renderText(n);
 if(n.kind==='chart'){
   const nums=n.label.split(/[,，\s]+/).map(Number).filter(x=>x>0);
   const top=Math.max(1,...nums),dx=(n.w-16)/nums.length;
   txt=nums.map((x,i)=>{const h=x/top*(n.h-26);return `<rect x="${10+dx*i}" y="${n.h-8-h}" width="${dx*.7}" height="${h}" fill="${rgb(n.stroke)}" rx="2"/>`}).join('');
 }
 if(n.kind==='image'&&/^data:image\/(png|jpeg|gif|webp);base64,/i.test(n.src))txt=`<image width="${n.w}" height="${n.h}" href="${esc(n.src)}"/>`;
 return `<g fill="${n.noFill?'transparent':rgb(n.fill)}" stroke="${rgb(n.stroke)}" stroke-width="${n.width}" stroke-dasharray="${dash(n)}" stroke-linejoin="round" stroke-linecap="round" ${n.shadow?'style="filter:drop-shadow(0 3px 4px #21385f24)"':''}>${geo}</g>${txt}`;
}

const choices={
 font:{'Microsoft YaHei':'微软雅黑','SimSun':'宋体','SimHei':'黑体','KaiTi':'楷体',Arial:'Arial',Consolas:'Consolas'},
 size:Object.fromEntries([10,11,12,13,14,15,16,17,18,20,22,24,26,28,32,36,40,48,56,64].map(n=>[n,n])),
 width:{0:'无描边',1:'1 px',1.5:'1.5 px',1.6:'1.6 px',1.9:'1.9 px',2:'2 px',3:'3 px',4:'4 px',6:'6 px'},
 dash:{solid:'实线',dash:'虚线',dot:'点线',mixed:'点划线'},route:{round:'圆角折线',elbow:'直角折线',straight:'直线'},
 head:{none:'无箭头',filled:'实心箭头',open:'开放箭头',dot:'圆点',diamond:'菱形'},
 align:{left:'左对齐',center:'水平居中',right:'右对齐'},valign:{top:'顶端对齐',middle:'垂直居中',bottom:'底端对齐'},
 space:{1:'单倍',1.35:'1.35 倍',1.5:'1.5 倍',2:'2 倍'},kind:Object.fromEntries(Object.entries(names).filter(([k])=>!['line','arrow','image','swim','hswim'].includes(k)))
};
choices.tail=choices.head;
const defaults={font:'Microsoft YaHei',size:16,width:1.6,dash:'solid',align:'center',valign:'middle',space:1.35,opacity:100,radius:9,route:'round',head:'filled',tail:'none',...styleFor(0)};
const menus={
 file:['new 空白图表','templates 选择图形模板','rename 重命名','duplicate 创建副本','preview 预览','-','save 保存 Ctrl+S','export 导出源文件','svg 导出为 SVG','png 导出为 PNG','-','close 关闭'],
 edit:['undo 撤销 Ctrl+Z','redo 恢复 Ctrl+Y','-','cut 剪切 Ctrl+X','copy 拷贝 Ctrl+C','paste 粘贴 Ctrl+V','clone 复制副本 Ctrl+D','brush 格式刷','-','find 查找 Ctrl+F','replace 替换 Ctrl+H','delete 删除 Delete'],
 choose:['all 全选 Ctrl+A','nodes 所有图形','edges 所有连线','images 所有图片','tool.select 框选 V','clear 取消选择 Esc'],
 insert:['add.text 文本 T','add.image 图片','add.code 代码块','tool.link 连线 L','add.chart 图表'],
 canvas:['page 画布大小','color.bg 背景颜色','grid 显示网格','bridge 显示跨线','snap 智能吸附','mark 水印设置','-','fit 适应窗口 F','z.1 实际大小 Ctrl+0'],
 stack:['top 置于顶层','bottom 置于底层','up 上移一层','down 下移一层','-','group 组合 Ctrl+G','ungroup 取消组合 Ctrl+⇧+G','lock 锁定','unlock 解锁','-','menu.arrange 分布与匹配 ›'],
 arrange:['arr.left 左对齐','arr.cx 水平居中','arr.right 右对齐','arr.top 顶端对齐','arr.cy 垂直居中','arr.bottom 底端对齐','-','arr.hx 水平分布','arr.vy 垂直分布','-','arr.mw 匹配宽度','arr.mh 匹配高度','arr.mb 匹配宽高'],
 align:['set.align.left 左对齐','set.align.center 水平居中','set.align.right 右对齐','-','set.valign.top 顶端对齐','set.valign.middle 垂直居中','set.valign.bottom 底端对齐','-','toggle.vertical 纵向文字','menu.space 行间距 ›'],
 more:['menu.tail 开始箭头 ›','menu.head 结束箭头 ›','bridge 显示跨线','menu.route 连线类型 ›','menu.width 连线宽度 ›','menu.dash 连线样式 ›','menu.arrange 分布与匹配 ›','-','shelf 图形库','inspector 属性面板'],
 zoom:['z.0.5 50%','z.0.75 75%','z.1 100%','z.1.25 125%','z.1.5 150%','z.2 200%','fit 适应窗口 F']
};
let clipboard=null;
function mount(host,doc,api){
 if(!document.getElementById('xbg-style')){
   const tag=document.createElement('style');tag.id='xbg-style';tag.textContent=css;document.head.appendChild(tag);
 }
 const root=document.createElement('div');root.className='xbg';
 const button=(action,value,title='',cls='',disabled=false)=>`<button type="button" data-act="${action}" class="${cls}" title="${esc(title)}" aria-label="${esc(title)}" ${disabled?'disabled':''}>${value}</button>`;
 const ib=(action,icon,title,cls='',disabled)=>button(action,glyph(icon),title,cls,disabled),sep='<i class="sep"></i>',down=glyph('down',12);
 root.innerHTML=`<div class="gm">${['文件','编辑','选择','插入','画布','排列'].map((s,i)=>button('menu.'+Object.keys(menus)[i],s+down,s)).join('')}<span class="space"></span>${button('preview',glyph('preview',16)+'预览','预览','aux')}${button('svg',glyph('save',15)+'导出 SVG','导出 SVG','aux')}</div>
 <div class="gt"></div>
 <div class="workspace"><aside class="shelf"><div class="shd">图形库${ib('shelf','left','收起图形库','micro')}</div><div class="lookup">${glyph('find',15)}<input type="search" aria-label="搜索图形" placeholder="搜索图形"></div><div class="lib"></div></aside>
 <div class="surface" tabindex="0"><svg class="paper" xmlns="http://www.w3.org/2000/svg" aria-label="图形画布"></svg><div class="widgets"></div></div>
 <aside class="inspector"><div class="tabs"></div><div class="props"></div></aside></div>
 <input type="file" hidden accept="image/png,image/jpeg,image/webp,image/gif">`;
 host.replaceChildren(root);
 const $=s=>root.querySelector(s),surface=$('.surface'),paper=$('.paper'),props=$('.props'),shelf=$('.shelf'),inspector=$('.inspector');
 const data=()=>doc.data,all=()=>[...data().nodes,...data().edges],get=id=>all().find(n=>n.id===id);
 let chosen=new Set(data().nodes.some(n=>n.id==='request')?['request']:[]),tool='select',tab='style',gesture=null,popup=null,preview=false,space=false,modal=null,brush=null,editing=null,alive=true;
 const selected=()=>all().filter(n=>chosen.has(n.id)),main=()=>selected()[0],editable=()=>selected().filter(n=>!n.locked),movable=()=>editable().filter(n=>n.kind);
 const histories=[],redos=[],open=new Set([0,1]),pref={};
 let sx=0,sy=0,z=1,automatic=true,shelfOpen=true,inspectorOpen=true,prevW=0,prevH=0,small=0,lastAt=null,guides=[],edgePaths=new Map();
 const snap=()=>({d:JSON.stringify(data()),ids:[...chosen]});
 function record(before){
   if(before.d===JSON.stringify(data()))return;
   histories.push(before);if(histories.length>70)histories.shift();redos.length=0;api.changed();
 }
 function change(fn){const before=snap();fn();record(before);refresh()}
 function restore(stack,other){
   if(!stack.length||preview)return;
   other.push(snap());const rev=stack.pop();doc.data=JSON.parse(rev.d);chosen=new Set(rev.ids);refresh();api.changed();
 }
 function choose(ids,rebuild=true){
   chosen=new Set(ids);const groups=selected().map(n=>n.group).filter(Boolean);
   if(groups.length)for(const n of all())if(groups.includes(n.group))chosen.add(n.id);
   if(rebuild)refresh();
 }
 function extents(){
   const d=data();
   return bounds([...d.nodes,...d.edges.flatMap(e=>[e.p,e.q].filter(Boolean)),...(d.page?[{x:0,y:0,w:d.width,h:d.height}]:[])]);
 }
 function fit(){
   const b=extents(),w=surface.clientWidth,h=surface.clientHeight;if(!w||!h)return;
   const pad=clamp(w*.032,12,36),bottom=preview?0:50;
   z=b.w||b.h?clamp(Math.min((w-pad*2)/(b.w||1),(h-bottom-pad*1.5)/(b.h||1)),.1,1.5):1;
   sx=w/2-(b.x+b.w/2)*z;sy=(h-bottom)/2-(b.y+b.h/2)*z;automatic=true;
 }
 function zoom(value,x=surface.clientWidth/2,y=(surface.clientHeight-44)/2){
   const nz=clamp(value,.1,4);sx=x-(x-sx)*nz/z;sy=y-(y-sy)*nz/z;z=nz;automatic=false;draw();widgets();
 }
 const local=(x,y)=>pos((x-sx)/z,(y-sy)/z);
 function point(e){const b=surface.getBoundingClientRect();return local(e.clientX-b.left,e.clientY-b.top)}
 function viewCenter(){return local(surface.clientWidth/2,(surface.clientHeight-44)/2)}
 function lib(){
   const q=$('.lookup input').value.trim().toLowerCase();
   $('.lib').innerHTML=library.map(([name,kinds],i)=>{
     const list=kinds.split(' ').filter(k=>!q||name.includes(q)||names[k].includes(q)||k.includes(q));
     if(!list.length)return '';
     const expanded=open.has(i)||q;
     return button('folder.'+i,glyph(expanded?'down':'next',13)+name,name,'libhd')+(expanded?'<div class="tiles">'+list.map(k=>`<button draggable="true" data-kind="${k}" data-act="add.${k}" title="${names[k]}" aria-label="${names[k]}">${mini(k)}</button>`).join('')+'</div>':'');
   }).join('')||'<div class="empty">没有匹配的图形</div>';
 }
 function draw(exporting=false){
   const d=data(),interactive=!exporting&&!preview,map=new Map(d.nodes.map(n=>[n.id,n])),ordinary=d.nodes.filter(n=>!pool(n)),bridges=[];
   const on=n=>interactive&&chosen.has(n.id);
   const handle=(p,s,attr,cursor,circle=false)=>circle?`<circle cx="${p.x}" cy="${p.y}" r="${s/z}" fill="white" stroke="${blue}" stroke-width="${1.5/z}" ${attr} style="cursor:${cursor}"/>`:`<rect x="${p.x-s/z}" y="${p.y-s/z}" width="${2*s/z}" height="${2*s/z}" rx="${1/z}" fill="white" stroke="${blue}" stroke-width="${1.4/z}" ${attr} style="cursor:${cursor}"/>`;
   let controls='',under='',over='',lines='';
   if(d.page)under+=`<rect width="${d.width}" height="${d.height}" fill="#fff" stroke="#ccd7e8"/>`;
   for(const n of d.nodes){
     const id=esc(n.id);
     let ports='';
     if(interactive&&!pool(n)&&!n.locked&&!on(n))ports='<g class="port">'+sides.map(s=>handle(pin({...n,x:0,y:0},s),4.3,`data-port="${s}" data-id="${id}"`,'crosshair',true)).join('')+'</g>';
     const g=`<g ${interactive?`data-node="${id}"`:''} transform="translate(${n.x} ${n.y})" opacity="${(n.opacity??100)/100}">${shape(n)}${ports}</g>`;
     if(pool(n))under+=g;else over+=g;
     if(on(n)){
       const gap=3/z,box={x:n.x-gap,y:n.y-gap,w:n.w+gap*2,h:n.h+gap*2};
       controls+=`<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" fill="none" stroke="${n.locked?line:blue}" stroke-width="${1.45/z}" pointer-events="none"/>`;
       if(!n.locked&&chosen.size===1){
         for(const [v,u] of [['n','w'],['n','e'],['s','w'],['s','e']])controls+=handle(pos(box.x+(u==='e'?box.w:0),box.y+(v==='s'?box.h:0)),3.6,`data-resize="${v+u}"`,v+u+'-resize');
         if(!pool(n))for(const s of sides)controls+=handle(pin(box,s),4,`data-port="${s}" data-id="${id}"`,'crosshair',true);
       }
     }
   }
   if(interactive)edgePaths.clear();
   for(const raw of d.edges){
     const e={size:14,width:1.9,stroke:line,color:ink,...raw};
     let pts=route(e,map,ordinary),path=curve(pts,e.route==='round',d.bridge?bridges:null),p=pts[0],q=pts.at(-1);
     if(interactive)edgePaths.set(e.id,pts);
     for(let i=1;i<pts.length;i++)bridges.push([pts[i-1],pts[i]]);
     const stroke=on(e)?blue:e.width===0?'none':rgb(e.stroke||line),w=e.width||1,id=esc(e.id),pc=middle(pts),bw=textWidth(e.label||'',e.size||16)+12;
     lines+=`<g ${interactive?`data-edge="${id}" style="cursor:pointer"`:''} opacity="${(e.opacity??100)/100}">
       ${interactive?`<path d="${path}" stroke="transparent" stroke-width="${13/z}" fill="none"/>`:''}
       <path d="${path}" fill="none" stroke="${stroke}" stroke-width="${w+(on(e)?.7:0)}" stroke-dasharray="${dash(e)}" stroke-linecap="round" stroke-linejoin="round"/>
       ${tip(p,pts[1],e.tail,stroke,w)}${tip(q,pts.at(-2),e.head,stroke,w)}
       ${e.label?`<g transform="translate(${pc.x-bw/2} ${pc.y-(e.size+6)/2})"><rect width="${bw}" height="${e.size+6}" rx="4" fill="${rgb(e.fill||'#ffffff')}"/>${renderText({...e,w:bw,h:e.size+6})}</g>`:''}</g>`;
     if(on(e)&&!e.locked&&chosen.size===1)controls+=handle(p,5,'data-end="p"','crosshair',true)+handle(q,5,'data-end="q"','crosshair',true);
   }
   if(d.watermark){
     const c=center(extents());over+=`<text x="${c.x}" y="${c.y}" transform="rotate(-24 ${c.x} ${c.y})" fill="#496184" opacity=".14" pointer-events="none" text-anchor="middle" font-size="44">${esc(d.watermark)}</text>`;
   }
   if(exporting)return under+lines+over;
   if(gesture){
     const g=gesture;
     if(g.type==='box'){
       const b=bounds([g.start,g.now]);controls+=`<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="#315fea19" stroke="${blue}" stroke-width="${1/z}" stroke-dasharray="5 3"/>`;
     }
     if(g.type==='link'){
       const target=targetAt(g.now,g.id),end=target?pin(target,nearest(target,g.now)):g.now;
       controls+=`<path d="M${g.pin.x} ${g.pin.y}L${end.x} ${end.y}" fill="none" stroke="${blue}" stroke-dasharray="5 3" stroke-width="2"/>`+handle(end,4,'','crosshair',true);
     }
   }
   for(const g of guides)controls+=`<path d="${g}" fill="none" stroke="#e755aa" stroke-dasharray="5 3" stroke-width="${1/z}"/>`;
   const step=Math.max(8,18*z);
   surface.style.backgroundColor=rgb(d.bg);
   surface.style.backgroundImage=d.grid&&!preview?'radial-gradient(circle, #8396af55 .85px, transparent 1px)':'none';
   surface.style.backgroundSize=step+'px '+step+'px';surface.style.backgroundPosition=(sx-step/2)+'px '+(sy-step/2)+'px';
   paper.style.cursor=preview||space||tool==='hand'?'grab':tool==='link'?'crosshair':tool==='text'?'text':'default';
   paper.classList.toggle('linking',tool==='link'||gesture?.type==='link');
   paper.classList.toggle('panning',space||tool==='hand'||preview);
   paper.innerHTML=`<g transform="translate(${sx} ${sy}) scale(${z})" font-family="Microsoft YaHei, sans-serif">${under+lines+over+controls}</g>`;
 }
 function widgets(){
   shelf.style.display=shelfOpen&&!preview?'':'none';inspector.style.display=inspectorOpen&&!preview?'':'none';
   $('.gt').style.display=preview?'none':'';
   $('.gm').style.display=preview?'none':'';
   $('.widgets').innerHTML=(preview?`<div class="flt" style="top:12px;right:12px;bottom:auto">${button('preview','退出预览 Esc','退出预览')}</div>`:
    (shelfOpen?'':ib('shelf','right','展开图形库','reveal micro').replace('class="','style="left:10px" class="'))+
    (inspectorOpen?'':ib('inspector','panel','展开属性面板','reveal micro').replace('class="','style="right:10px" class="'))+
    `<div class="flt tools">${['select','hand','link','text'].map((k,i)=>ib('tool.'+k,k,['选择 / 框选 (V)','平移 (H)','连线 (L)','文本 (T)'][i],tool===k?'active':'')).join('')}</div>`)+
    `<div class="flt zoom">${ib('out','minus','缩小')}${button('menu.zoom',rnd(z*100)+'%'+down,'缩放比例','percent')}${ib('in','plus','放大')}${sep}${ib('fit','fit','适应窗口 (F)')}</div>`;
 }
 function toolbar(){
   const n={...defaults,...pref,...main()},toggle=(k,i,t)=>ib('toggle.'+k,i,t,n[k]?'active':'');
   const pic=(k,i,t)=>button('color.'+k,`<span class="pig">${glyph(i)}<i style="background:${rgb(n[k])}"></i></span>`+down,t);
   const combo=(k,i,t)=>button('menu.'+k,glyph(i)+down,t);
   const gt=$('.gt'),scroll=gt.scrollLeft;
   gt.innerHTML=ib('undo','undo','撤销 (Ctrl+Z)','',!histories.length)+ib('redo','redo','恢复 (Ctrl+Y)','',!redos.length)+ib('brush','brush','格式刷',brush?'active':'')+sep+
   button('menu.font',`<span style="min-width:56px;text-align:left">${esc(choices.font[n.font]||n.font)}</span>`+down,'字体','combo')+
   button('menu.size',esc(n.size)+down,'字号','combo')+toggle('weight','bold','加粗 (Ctrl+B)')+toggle('italic','italic','斜体 (Ctrl+I)')+toggle('under','under','下划线 (Ctrl+U)')+
   pic('color','font','字体颜色')+combo('align',n.align==='left'?'al':n.align==='right'?'ar':'align','文字对齐、方向和行间距')+sep+
   pic('fill','fill','填充颜色')+pic('stroke','border','描边 / 连线颜色')+combo('width','width','线条宽度')+combo('dash','dash','线条样式')+sep+
   combo('route','link','连线类型')+combo('head','arrow','结束箭头')+sep+combo('arrange','arrange','分布对齐与匹配大小')+ib('menu.more','more','更多');
   gt.scrollLeft=scroll;
 }


 function properties(){
   const item=main(),edge=item&&!item.kind,n={...defaults,...item},d=data(),scroll=props.scrollTop;
   $('.tabs').innerHTML=['style','text','position'].map((k,i)=>button('tab.'+k,['样式','文本','排列'][i],['样式','文本','排列'][i],tab===k?'sel':'')).join('')+ib('inspector','right','收起属性面板','micro');
   const sect=(t,s,sub='')=>`<div class="sect"><h4>${t}<small>${sub}</small></h4>${s}</div>`;
   const row=(label,html)=>`<div class="row">${label?'<span>'+label+'</span>':''}${html}</div>`;
   const pick=(k,t,color=n[k])=>row(t,button('color.'+k,`<i style="background:${rgb(color)}"></i>${rgb(color).toUpperCase()}${down}`,t,'pick'));
   const field=(k,t,min=-9999,max=9999)=>row(t,`<input type="number" aria-label="${t}" data-field="${k}" min="${min}" max="${max}" value="${rnd(n[k])}">`);
   const opts=(k,t)=>row(t,`<select data-field="${k}" aria-label="${t||'形状'}">${Object.entries(choices[k]).map(([key,label])=>`<option value="${key}" ${n[k]==key?'selected':''}>${label}</option>`).join('')}</select>`);
   const check=(k,t,value=n[k])=>`<label><input data-field="${k}" type="checkbox" ${value?'checked':''}>${t}</label>`;
   const slider=(k,t,m,unit)=>row(t,`<input type="range" data-field="${k}" aria-label="${t}" min="0" max="${m}" value="${n[k]}"><output style="width:35px;text-align:right">${n[k]}${unit}</output>`);
   const duo=html=>'<div class="duo">'+html+'</div>';
   const chips=items=>'<div class="chip">'+items.map(([a,t])=>button(a,t,t)).join('')+'</div>';
   const text=`<textarea data-field="label" aria-label="编辑文本">${esc(n.label)}</textarea>`;
   let html='';
   if(!item)html=sect('画布',pick('bg','背景',d.bg)+check('grid','显示网格',d.grid)+check('snap','智能吸附',d.snap)+check('bridge','显示跨线',d.bridge)+chips([['page','画布大小'],['mark','水印设置']]))+sect('图形统计',row('图形',d.nodes.length)+row('连线',d.edges.length));
   else if(tab==='text')html=sect('文字内容',text,pool(n)?'用 | 分隔泳道':'')+sect('字体',opts('font','字体')+opts('size','字号')+pick('color','颜色')+chips([['toggle.weight','加粗'],['toggle.italic','斜体'],['toggle.under','下划线']]))+sect('段落',opts('align','水平')+opts('valign','垂直')+opts('space','行间距')+check('vertical','纵向文字'));
   else if(tab==='position')html=(edge?'':sect('位置与尺寸',duo(field('x','X')+field('y','Y')+field('w','W',24)+field('h','H',20))))+
     sect('图层',chips([['top','顶层'],['bottom','底层']])+chips([['up','上移一层'],['down','下移一层']])+chips([['lock','锁定'],['unlock','解锁']]))+sect('组合与对齐',chips([['group','组合'],['ungroup','取消组合']])+chips([['menu.arrange','分布对齐与尺寸']]));
   else {
     const swatches=schemes.slice(0,6).map(([f,s,c],i)=>`<button data-act="theme.${i}" title="应用样式 ${i+1}" class="${f===n.fill?'on':''}" style="background:${f};color:${c};border-color:${s}">A</button>`).join('');
     if(!edge)html+=sect('形状',(!pool(n)&&n.kind!=='image'?opts('kind',''):'')+'<div class="swatches">'+swatches+'</div>',chosen.size>1?'已选 '+chosen.size+' 项':(pool(n)||n.kind==='image'?names[n.kind]:''));
     if(!edge)html+=sect('填充',pick('fill','颜色')+slider('opacity','不透明度',100,'%')+check('noFill','无填充'));
     html+=sect(edge?'连线':'描边',pick('stroke','颜色')+opts('width','宽度')+opts('dash','线型'));
     if(edge)html+=sect('连接样式',opts('route','类型')+opts('tail','起点')+opts('head','终点')+slider('opacity','不透明度',100,'%'))+sect('连线文字',text);
     else html+=sect('效果',(['round','input','button','person','branch','department','code'].includes(n.kind)?slider('radius','圆角',48,' px'):'')+check('shadow','投影'))+sect('位置与尺寸',duo(field('x','X')+field('y','Y')+field('w','W',24)+field('h','H',20)));
   }
   props.innerHTML=html;props.scrollTop=scroll;
 }
 function refresh(){if(!alive)return;widgets();draw();toolbar();properties()}
 function resize(){
   if(!alive||!host.offsetWidth)return;
   const w=root.clientWidth,mode=w<540?2:w<765?1:0;
   if(mode!==small){small=mode;inspectorOpen=mode===0;shelfOpen=mode!==2;widgets()}
   const width=surface.clientWidth,height=surface.clientHeight;
   if(!width||!height)return;
   if(automatic)fit();else{sx+=(width-prevW)/2;sy+=(height-prevH)/2}
   prevW=width;prevH=height;draw();widgets();
 }
 function hide(){
   if(popup){popup.remove();popup=null}
   $('.gm .active')?.classList.remove('active');
 }
 function show(html,target,x,y){
   hide();popup=document.createElement('div');popup.className='popup';popup.innerHTML=html;root.appendChild(popup);
   const b=root.getBoundingClientRect(),t=target?.getBoundingClientRect();
   if(target?.closest('.gm'))target.classList.add('active');
   const left=(t?t.left:x)-b.left,top=(t?t.bottom+4:y)-b.top;
   popup.style.left=clamp(left,5,b.width-popup.offsetWidth-5)+'px';
   popup.style.top=clamp(t&&top+popup.offsetHeight>b.height&&t.top-b.top>popup.offsetHeight?t.top-b.top-popup.offsetHeight-4:top,5,b.height-popup.offsetHeight-5)+'px';
 }
 function menu(key,target,x,y){
   const n={...defaults,...pref,...main()},d=data();
   let list=menus[key]||Object.entries(choices[key]||{}).map(([v,label])=>'set.'+key+'.'+v+' '+String(label).replaceAll(' ',''));
   if(key==='context')list=chosen.size?['cut 剪切 Ctrl+X','copy 复制 Ctrl+C','paste 粘贴 Ctrl+V','clone 创建副本 Ctrl+D','renameNode 编辑内容 Enter','-','menu.stack 排列 ›','brush 格式刷',main()?.locked?'unlock 解锁':'lock 锁定','-','delete 删除 Delete']:['paste 粘贴 Ctrl+V','add.text 插入文本','menu.insert 插入 ›','-','all 全选 Ctrl+A','grid 显示网格','fit 适应窗口 F'];
   const body=list.map(entry=>{
     if(entry==='-')return '<hr>';
     let [action,label,shortcut]=entry.split(' ');
     if(action==='set.font.Microsoft')action='set.font.Microsoft YaHei',label='微软雅黑',shortcut='';
     const [a,b,...v]=action.split('.');
     let active=a==='set'?String(n[b])===v.join('.'):a==='toggle'?n[b]:['bridge','grid','snap'].includes(a)?d[a]:a==='tool'?tool===b:false;
     const disabled=(['cut','copy','clone','brush','delete','lock','unlock','up','down','bottom','top','ungroup'].includes(a)&&!chosen.size)||(a==='paste'&&!clipboard)||(a==='undo'&&!histories.length)||(a==='redo'&&!redos.length)||(a==='group'&&chosen.size<2)||(a==='arr'&&movable().length<2);
     return button(action,(active?glyph('check',14):'<span style="width:14px"></span>')+label+(shortcut?'<small>'+shortcut+'</small>':''),label,'item'+(active?' active':''),disabled);
   }).join('');
   show(body,target,x,y);
 }
 function palette(k,target){
   const color=rgb(k==='bg'?data().bg:(main()?.[k]||pref[k]||defaults[k]));
   const colors=['#ffffff','#f2f4f8','#a0abc0','#71839e','#263752','#101828',...schemes.slice(0,6).map(a=>a[0]),...schemes.slice(0,6).map(a=>a[1]),'#315fea','#8058e0','#12a67b','#e69c20','#ed5264','#089ace',...schemes.slice(0,6).map(a=>a[2])];
   show('<div class="grid">'+colors.map(c=>`<button data-act="set.${k}.${c}" style="background:${c}" title="${c}"></button>`).join('')+'</div>'+`<label>自定义颜色<input type="color" data-field="${k}" value="${color}"></label>`+(k==='fill'?button('toggle.noFill','切换无填充','切换无填充','item'):''),target);
 }
 function dialog(title,fields,submit,ok='确定'){
   hide();modal?.remove();modal=document.createElement('div');modal.className='modal';
   modal.innerHTML=`<form class="dialog"><h3>${title}</h3>${fields.map(([label,value='',type='text'])=>`<label>${label}${type==='area'?`<textarea>${esc(value)}</textarea>`:`<input type="${type}" value="${esc(value)}">`}</label>`).join('')}<div class="foot">${button('cancel','取消','取消')}<button class="primary" type="submit">${ok}</button></div></form>`;
   root.appendChild(modal);
   modal.querySelector('form').onsubmit=e=>{e.preventDefault();const values=Array.from(modal.querySelectorAll('input,textarea'),el=>el.value);closeModal();submit(...values)};
   modal.querySelector('input,textarea')?.select();
 }
 function closeModal(){modal?.remove();modal=null}
 function apply(patch,allItems=false){
   if('fill' in patch)patch.noFill=false;
   if(!selected().length){Object.assign(pref,patch);toolbar();return}
   if(!allItems&&!editable().length){api.toast('请先解锁所选图形');properties();return}
   change(()=>{
     for(const n of allItems?selected():editable()){
       if(patch.kind&&(!n.kind||pool(n)||n.kind==='image'))continue;
       if(n.kind&&('head' in patch||'route' in patch||'tail' in patch)){Object.assign(pref,patch);continue}
       if(!n.kind&&('x' in patch||'y' in patch||'w' in patch||'h' in patch))continue;
       Object.assign(n,patch);
       if(patch.kind)delete n.icon;
     }
   });
 }
 function set(k,value){
   if(['grid','bridge','snap','bg'].includes(k)){change(()=>data()[k]=value);return}
   if(['size','width','opacity','radius','space','x','y','w','h'].includes(k))value=Number(value);
   apply({[k]:value});
 }
 function insert(n,edit=false){
   change(()=>{data().nodes.push(n);choose([n.id],false)});if(edit)renameNode(n);
 }
 function add(k,p){
   if(!p){
     p=viewCenter();
     for(let i=0;i<6&&data().nodes.some(n=>dist(p,center(n))<16);i++)p=pos(p.x+24,p.y+24);
   }
   if(k==='image'){lastAt=p;$('input[type=file]').click();return}
   if(k==='line'||k==='arrow'){
     const e={...makeEdge(null,null,'r','l'),p:pos(p.x-65,p.y+36),q:pos(p.x+65,p.y-36),route:'straight',head:k==='arrow'?'filled':'none'};
     change(()=>{data().edges.push(e);choose([e.id],false)});return;
   }
   const n=Object.assign(makeNode(k,rnd(p.x),rnd(p.y),undefined,k==='diamond'?3:k==='capsule'?2:0),pref);
   if(k==='code'||k==='chart'){
     dialog('插入'+names[k],[[k==='code'?'代码':'数据（用逗号分隔）',n.label,'area']],v=>{n.label=v;insert(n)});return;
   }
   insert(n,k==='text');
 }
 function addImage(file,p){
   if(!file||!/^image\/(png|jpeg|gif|webp)$/.test(file.type)){api.toast('请选择 PNG、JPEG、WebP 或 GIF 图片');return}
   const reader=new FileReader();
   reader.onload=()=>{
     const img=new Image();
     img.onload=()=>{if(!alive)return;const w=Math.min(img.width,330),h=w*img.height/img.width;
       insert({...makeNode('image',p.x,p.y,''),src:reader.result,w,h,x:p.x-w/2,y:p.y-h/2,noFill:true,width:0})};
     img.onerror=()=>api.toast('图片无法读取');img.src=reader.result;
   };
   reader.readAsDataURL(file);
 }
 function renameNode(n){
   if(!n||n.locked||n.kind==='image')return;
   if(pool(n)||n.kind==='code'||n.kind==='chart'){
     dialog('编辑内容',[[pool(n)?'泳道名称（用 | 分隔）':n.kind==='chart'?'数据（用逗号分隔）':'代码',n.label,'area']],v=>change(()=>n.label=v));return;
   }
   const p=n.kind?center(n):middle(edgePaths.get(n.id));
   let el=editing=document.createElement('textarea'),w=Math.max(128,(n.w||130)*z),h=Math.max(48,(n.h||44)*z);
   el.className='inplace';el.value=n.label;el.style.cssText=`left:${clamp(p.x*z+sx,w/2,surface.clientWidth-w/2)}px;top:${clamp(p.y*z+sy,h/2,surface.clientHeight-h/2)}px;width:${w}px;height:${h}px;font-size:${Math.max(12,n.size*z)}px`;
   surface.appendChild(el);el.select();
   el.onkeydown=e=>{e.stopPropagation();if(e.key==='Escape'){el.value=n.label;el.blur()}else if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();el.blur()}};
   el.onblur=()=>{editing=null;el.remove();if(alive&&el.value!==n.label)change(()=>n.label=el.value)};
 }
 function remove(){
   const ids=new Set(editable().map(n=>n.id));
   if(!ids.size)return;
   change(()=>{data().nodes=data().nodes.filter(n=>!ids.has(n.id));data().edges=data().edges.filter(e=>![e.id,e.from,e.to].some(k=>ids.has(k)));chosen.clear()});
 }
 function copy(){
   if(!chosen.size)return;
   const nodes=selected().filter(n=>n.kind),edges=data().edges.filter(e=>chosen.has(e.id)||(chosen.has(e.from)&&chosen.has(e.to))).map(e=>{
     const r={...e},pts=edgePaths.get(e.id);
     if(!chosen.has(e.from)){r.from=null;r.p=pts[0]}
     if(!chosen.has(e.to)){r.to=null;r.q=pts.at(-1)}
     return r;
   });
   clipboard=clone({nodes,edges,times:0});
 }
 function paste(at){
   if(!clipboard)return;
   const offset=24*(++clipboard.times),{nodes,edges}=clone(clipboard),m=new Map(),groups=new Map();
   const c=center(bounds([...nodes,...edges.flatMap(e=>[e.p,e.q].filter(Boolean))])),dx=at?at.x-c.x:offset,dy=at?at.y-c.y:offset;
   for(const n of [...nodes,...edges]){
     const id=uid();m.set(n.id,id);n.id=id;n.locked=false;
     if(n.group){if(!groups.has(n.group))groups.set(n.group,uid());n.group=groups.get(n.group)}
     for(const p of n.kind?[n]:[n.p,n.q].filter(Boolean)){p.x+=dx;p.y+=dy}
   }
   for(const e of edges){e.from=m.get(e.from)||null;e.to=m.get(e.to)||null}
   change(()=>{data().nodes.push(...nodes);data().edges.push(...edges);choose([...m.values()],false)});
 }
 function arrange(mode){
   const nodes=movable();if(nodes.length<2){api.toast('请先选中多个图形');return}
   const b=bounds(nodes),first=nodes[0];
   change(()=>{
     if(['hx','vy'].includes(mode)){
       const dim=mode==='hx'?'w':'h',k=dim==='w'?'x':'y';
       const gap=(b[dim]-nodes.reduce((a,n)=>a+n[dim],0))/(nodes.length-1);
       let p=b[k];for(const n of nodes.sort((a,b)=>a[k]-b[k])){n[k]=p;p+=n[dim]+gap}
     }else for(const n of nodes){
       if(mode==='left')n.x=b.x;if(mode==='right')n.x=b.x+b.w-n.w;if(mode==='cx')n.x=b.x+(b.w-n.w)/2;
       if(mode==='top')n.y=b.y;if(mode==='bottom')n.y=b.y+b.h-n.h;if(mode==='cy')n.y=b.y+(b.h-n.h)/2;
       if(['mw','mb'].includes(mode))n.w=first.w;if(['mh','mb'].includes(mode))n.h=first.h;
     }
   });
 }
 function download(png=false){
   const b=extents(),w=b.w+56,h=b.h+56,x=b.x-28,y=b.y-28;
   const source=`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${x} ${y} ${w} ${h}" font-family="Microsoft YaHei, sans-serif"><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${rgb(data().bg)}"/>${draw(true)}</svg>`;
   const base=doc.name.replace(/\.xdiagram$/i,'');
   const emit=(blob,ext)=>{
     if(!blob)return api.toast('图像生成失败，请先下载源文件');
     const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=base+ext;a.click();
     setTimeout(()=>URL.revokeObjectURL(a.href),3000);
   };
   const svg=new Blob([source],{type:'image/svg+xml;charset=utf-8'});
   if(!png)return emit(svg,'.svg');
   const scale=Math.min(2,8192/w,8192/h,Math.sqrt(16777216/(w*h)));
   if(!Number.isFinite(scale)||scale<1)return api.toast('画布过大，请导出 SVG 或缩小范围后再试');
   const url=URL.createObjectURL(svg),img=new Image();
   img.onload=()=>{
     try{
       const c=document.createElement('canvas');c.width=Math.ceil(w*scale);c.height=Math.ceil(h*scale);
       c.getContext('2d').drawImage(img,0,0,c.width,c.height);
       c.toBlob(blob=>emit(blob,'.png'),'image/png');
     }catch{api.toast('PNG 导出失败，可改用 SVG 导出')}
     finally{URL.revokeObjectURL(url)}
   };
   img.onerror=()=>{URL.revokeObjectURL(url);api.toast('图像无法解析，请尝试 SVG 导出')};
   img.src=url;
 }

 let contextAt=null,lastSearch='',lastResult=-1;
 function command(action,target){
   const [a,k,...v]=action.split('.'),n=main(),at=contextAt;contextAt=null;
   const rect=target?.getBoundingClientRect(),anchor=rect?{getBoundingClientRect:()=>rect,closest:s=>target.closest(s),classList:target.classList}:null;
   hide();
   if(a==='menu'){menu(k,anchor);return}
   if(a==='color'){palette(k,anchor);return}
   if(a==='set'){set(k,v.join('.'));return}
   if(a==='toggle'){set(k,!(n||pref)[k]);return}
   switch(a){
    case 'new':api.newDoc('diagram');break;
    case 'templates':api.newDoc();break;
    case 'rename':api.rename();break;
    case 'save':api.save();break;
    case 'export':api.exportFile();break;
    case 'close':api.close();break;
    case 'duplicate':api.duplicate(doc.name.replace(/\.xdiagram$/i,'')+' 副本.xdiagram','diagram',clone(data()));break;
    case 'svg':download();break;
    case 'png':download(true);break;
    case 'preview':preview=!preview;widgets();fit();resize();break;
    case 'cancel':closeModal();break;
    case 'shelf':shelfOpen=!shelfOpen;if(small===2&&shelfOpen)inspectorOpen=false;widgets();break;
    case 'inspector':inspectorOpen=!inspectorOpen;if(small===2&&inspectorOpen)shelfOpen=false;widgets();break;
    case 'folder':if(open.has(+k))open.delete(+k);else open.add(+k);lib();break;
    case 'tab':tab=k;props.scrollTop=0;properties();break;
    case 'add':add(k,at);break;
    case 'renameNode':renameNode(n);break;
    case 'tool':brush=null;tool=k;refresh();break;
    case 'theme':apply(styleFor(+k));break;
    case 'undo':restore(histories,redos);break;
    case 'redo':restore(redos,histories);break;
    case 'cut':copy();remove();break;
    case 'copy':copy();break;
    case 'paste':paste(at);break;
    case 'clone':if(chosen.size){copy();paste()}break;
    case 'delete':remove();break;
    case 'brush':
      if(brush)brush=null;
      else if(n){brush={};for(const key in defaults)if(n[key]!=null)brush[key]=n[key];api.toast('单击目标图形应用样式')}
      else api.toast('请先选择样式来源');
      toolbar();break;
    case 'all':choose(all().map(n=>n.id));break;
    case 'nodes':choose(data().nodes.map(n=>n.id));break;
    case 'edges':choose(data().edges.map(e=>e.id));break;
    case 'images':choose(data().nodes.filter(n=>n.kind==='image').map(n=>n.id));break;
    case 'clear':brush=null;tool='select';choose([]);break;
    case 'grid':case 'bridge':case 'snap':set(a,!data()[a]);break;
    case 'in':zoom(z*1.16);break;
    case 'out':zoom(z/1.16);break;
    case 'z':zoom(Number([k,...v].join('.')));break;
    case 'fit':fit();draw();widgets();break;
    case 'lock':case 'unlock':apply({locked:a==='lock'},true);break;
    case 'group':if(chosen.size>1)apply({group:uid()});else api.toast('请先选中多个图形');break;
    case 'ungroup':apply({group:null});break;
    case 'arr':arrange(k);break;
    case 'up':case 'down':case 'top':case 'bottom':change(()=>{
      for(let list of [data().nodes,data().edges]){
        const rev=a==='up'||a==='top';if(rev)list.reverse();
        for(let i=1;i<list.length;i++)if(chosen.has(list[i].id)&&!list[i].locked){
          let j=i;while(j>0&&!chosen.has(list[j-1].id)){[list[j-1],list[j]]=[list[j],list[j-1]];j--;if(a==='up'||a==='down')break}
        }
        if(rev)list.reverse();
      }
    });break;
    case 'page':dialog('画布大小',[['宽度 (px)',data().width,'number'],['高度 (px)',data().height,'number']],(w,h)=>{
      change(()=>Object.assign(data(),{width:clamp(+w||1280,100,30000),height:clamp(+h||900,100,30000),page:true}));command('fit');
    });break;
    case 'mark':dialog('水印设置',[['水印文字（留空可移除）',data().watermark||'']],s=>change(()=>data().watermark=s));break;
    case 'find':case 'replace':dialog(a==='find'?'查找':'查找与替换',[['查找文字',lastSearch],...(a==='find'?[]:[['替换为','']])],(q,r)=>{
      if(!q)return;
      const hits=all().filter(n=>n.label?.includes(q));
      if(!hits.length){api.toast('未找到匹配项');return}
      if(a==='find'){
        lastResult=q===lastSearch?(lastResult+1)%hits.length:0;const hit=hits[lastResult];
        const p=hit.kind?center(hit):middle(edgePaths.get(hit.id));automatic=false;sx=surface.clientWidth/2-p.x*z;sy=(surface.clientHeight-50)/2-p.y*z;
        choose([hit.id]);api.toast('第 '+(lastResult+1)+' 项，共 '+hits.length+' 项');
      }else{change(()=>hits.filter(n=>!n.locked).forEach(n=>n.label=n.label.split(q).join(r)));api.toast('已替换 '+hits.filter(n=>!n.locked).length+' 项')}
      lastSearch=q;
    },a==='find'?'查找下一项':'全部替换');break;
   }
 }
 function targetAt(p,skip){
   return data().nodes.slice().reverse().find(n=>!pool(n)&&n.id!==skip&&within(n,p,9/z));
 }
 function originals(){
   const list=movable(),pools=list.filter(pool);
   const inside=data().nodes.filter(n=>!n.locked&&!pool(n)&&!chosen.has(n.id)&&pools.some(b=>within(b,center(n))));
   return [...list,...inside].map(n=>({n,x:n.x,y:n.y,w:n.w,h:n.h}));
 }
 function moveNodes(items,dx,dy,snapTo){
   guides=[];
   if(snapTo&&items.length){
     const b=bounds(items),others=data().nodes.filter(n=>!pool(n)&&!items.some(o=>o.n===n));
     for(const axis of ['x','y']){
       const horizontal=axis==='x',size=horizontal?'w':'h',other=horizontal?'y':'x',length=horizontal?'h':'w',delta=horizontal?dx:dy;
       let best=5/z,correction=0,guide='';
       for(const n of others)for(const r of [0,.5,1]){
         const val=n[axis]+n[size]*r,d=val-(b[axis]+b[size]*r+delta);
         if(Math.abs(d)<best){
           best=Math.abs(d);correction=d;
           const low=Math.min(b[other]+(horizontal?dy:dx),n[other])-9,high=Math.max(b[other]+(horizontal?dy:dx)+b[length],n[other]+n[length])+9;
           guide=horizontal?`M${val} ${low}V${high}`:`M${low} ${val}H${high}`;
         }
       }
       if(guide)guides.push(guide);else correction=rnd((b[axis]+delta)/4)*4-b[axis]-delta;
       if(horizontal)dx+=correction;else dy+=correction;
     }
   }
   for(const o of items){o.n.x=o.x+dx;o.n.y=o.y+dy}
 }
 function begin(e){
   if(e.button>2)return;
   e.preventDefault();editing?.blur();surface.focus({preventScroll:true});
   const p=point(e),el=e.target.closest('[data-node],[data-edge],[data-port],[data-end],[data-resize]'),ds=el?.dataset||{};
   const id=ds.node||ds.edge||ds.id,n=get(id),additive=e.shiftKey||e.ctrlKey||e.metaKey;
   const g=gesture={start:p,now:p,client:pos(e.clientX,e.clientY),moved:false,before:snap(),id,additive,ids:[...chosen]};
   paper.setPointerCapture(e.pointerId);
   if(e.button===2||e.button===1||preview||space||tool==='hand'){Object.assign(g,{type:'pan',x:sx,y:sy,right:e.button===2});return}
   if(tool==='text'){gesture=null;tool='select';add('text',p);return}
   if(n&&brush){gesture=null;const patch=brush;brush=null;choose([id],false);apply(patch);return}
   if(ds.resize&&main()){Object.assign(g,{type:'resize',corner:ds.resize,n:main(),box:{...main()}});return}
   if(ds.end){
     const edge=main(),pts=edgePaths.get(edge.id),first=ds.end==='p';
     Object.assign(g,{type:'link',reconnect:edge,end:ds.end,id:first?edge.to:edge.from,pin:first?pts.at(-1):pts[0]});return;
   }
   if(ds.port||tool==='link'){
     const source=n?.kind&&!pool(n)?n:null,s=source?(ds.port||nearest(source,p)):'r';
     Object.assign(g,{type:'link',id:source?.id,side:s,pin:source?pin(source,s):p});return;
   }
   if(id){
     if(additive){
       const ids=new Set(chosen),group=all().filter(o=>o.id===id||(n.group&&n.group===o.group));
       for(const item of group)if(chosen.has(id))ids.delete(item.id);else ids.add(item.id);
       choose(ids,false);
     }else if(!chosen.has(id))choose([id],false);
     const loose=editable().filter(e=>!e.kind&&(!e.from||!e.to)).map(n=>({n,p:n.p&&{...n.p},q:n.q&&{...n.q}}));
     Object.assign(g,{type:'move',items:originals(),loose});
   }else{
     g.type='box';if(!additive)chosen.clear();
   }
   refresh();
 }
 function moving(e){
   const g=gesture;if(!g)return;
   const mx=e.clientX-g.client.x,my=e.clientY-g.client.y,dx=mx/z,dy=my/z;
   if(!g.moved&&Math.hypot(mx,my)<(g.right?5:4))return;g.moved=true;
   g.now=point(e);
   if(g.type==='pan'){sx=g.x+mx;sy=g.y+my;automatic=false}
   if(g.type==='move'){
     moveNodes(g.items,rnd(dx),rnd(dy),data().snap&&!e.altKey);
     for(const o of g.loose)for(const k of ['p','q'])if(o[k])o.n[k]=pos(o[k].x+dx,o[k].y+dy);
   }
   if(g.type==='resize'){
     const n=g.n,b=g.box,west=g.corner.includes('w'),north=g.corner.includes('n');
     n.w=Math.max(24,rnd(b.w+(west?-dx:dx)));n.h=Math.max(20,rnd(b.h+(north?-dy:dy)));
     if(e.shiftKey)n.h=rnd(n.w*b.h/b.w);
     n.x=b.x+(west?b.w-n.w:0);n.y=b.y+(north?b.h-n.h:0);
   }
   if(g.type==='box'){
     const box=bounds([g.start,g.now]),ids=all().filter(n=>n.kind?within(box,center(n))&&!pool(n):within(box,middle(edgePaths.get(n.id)))).map(n=>n.id);
     choose([...(g.additive?g.ids:[]),...ids],false);
   }
   draw();
 }
 let lastCanvasClick=null;
 function finish(e){
   const g=gesture;if(!g)return;
   gesture=null;guides=[];
   if(g.type==='pan'&&g.right&&!g.moved&&!preview){
     if(g.id&&!chosen.has(g.id))choose([g.id]);if(!g.id)choose([]);
     contextAt=g.start;menu('context',null,e.clientX,e.clientY);return;
   }
   if(g.type==='link'){
     const p=point(e),source=get(g.id);let t=targetAt(p,g.id),side=t?nearest(t,p):'l';
     if(!g.moved&&!g.reconnect){
       if(!source){refresh();return}
       const v=shift(g.pin,g.side,100);
       t=targetAt(v,g.id);
       if(!t){t=makeNode('round',v.x,v.y,'新步骤');data().nodes.push(t)}
       side=nearest(t,g.pin);
     }
     if(g.reconnect){
       const edge=g.reconnect,first=g.end==='p';edge[first?'from':'to']=t?.id||null;edge[first?'start':'end']=side;
       if(t)delete edge[g.end];else edge[g.end]=p;
     }else{
       const edge=Object.assign(makeEdge(g.id||null,t?.id||null,g.side,side),pref);
       if(!g.id)edge.p=g.pin;if(!t)edge.q=p;
       data().edges.push(edge);choose([edge.id],false);
     }
     tool='select';
   }
   if(g.type!=='pan'&&g.type!=='box')record(g.before);
   refresh();
   // The SVG children are replaced during selection, so browser dblclick can lose its target.
   const prior=lastCanvasClick;
   lastCanvasClick=null;
   if(g.type==='move'&&g.id&&!g.moved&&!g.additive&&tool==='select'&&!preview){
     if(prior&&prior.id===g.id&&e.timeStamp-prior.time<490&&Math.hypot(e.clientX-prior.x,e.clientY-prior.y)<5)renameNode(get(g.id));
     else lastCanvasClick={id:g.id,time:e.timeStamp,x:e.clientX,y:e.clientY};
   }
 }
 function cancel(){
   if(gesture){doc.data=JSON.parse(gesture.before.d);chosen=new Set(gesture.before.ids);gesture=null;guides=[];refresh()}
 }
 function keydown(e){
   if(!host.offsetWidth||e.defaultPrevented||e.isComposing||document.querySelector('#xmodal[open]'))return;
   if(e.key==='Escape'){
     if(modal)closeModal();else if(popup)hide();else if(gesture)cancel();else if(preview)command('preview');else if(!editing)command('clear');else return;
     e.preventDefault();return;
   }
   if(modal||preview||e.target.closest?.('input,select,textarea,[contenteditable=true]'))return;
   const key=e.key.toLowerCase(),mod=e.ctrlKey||e.metaKey;
   if(key===' '){e.preventDefault();if(!space){space=true;draw()}return}
   if(!mod&&key.startsWith('arrow')){
     e.preventDefault();const [x,y]=({arrowleft:[-1,0],arrowright:[1,0],arrowup:[0,-1],arrowdown:[0,1]})[key],step=e.shiftKey?10:1;
     change(()=>moveNodes(originals(),x*step,y*step,false));return;
   }
   const action=mod?({z:e.shiftKey?'redo':'undo',y:'redo',c:'copy',x:'cut',v:'paste',a:'all',d:'clone',g:e.shiftKey?'ungroup':'group',b:'toggle.weight',i:'toggle.italic',u:'toggle.under',f:'find',h:'replace','0':'z.1','=':'in','+':'in','-':'out'})[key]:
     ({delete:'delete',backspace:'delete',enter:'renameNode',f2:'renameNode',h:'tool.hand',v:'tool.select',l:'tool.link',t:'tool.text',f:'fit','+':'in','-':'out'})[key];
   if(action){e.preventDefault();command(action)}
 }
 function keyup(e){if(e.key===' '&&space){space=false;if(host.offsetWidth)draw()}}
 function outside(e){
   if(popup&&!popup.contains(e.target)){hide();contextAt=null}
   if(e.target===modal)closeModal();
 }
 root.addEventListener('click',e=>{
   const btn=e.target.closest('button[data-act]');if(!btn||btn.disabled)return;
   command(btn.dataset.act,btn);
 });
 root.addEventListener('input',e=>{
   if(e.target.type==='search')lib();
   if(e.target.type==='range'){
     const field=e.target.dataset.field;e.target.nextElementSibling.textContent=e.target.value+(field==='radius'?' px':'%');
   }
 });
 root.addEventListener('change',e=>{
   const el=e.target,k=el.dataset.field;
   if(el.type==='file'){if(el.files.length)addImage(el.files[0],lastAt||viewCenter());el.value='';return}
   if(!k)return;
   let v=el.type==='checkbox'?el.checked:el.type==='number'?clamp(+el.value,+el.min,+el.max):el.value;
   hide();set(k,v);
 });
 root.addEventListener('dragstart',e=>{
   const tile=e.target.closest('[data-kind]');if(tile)e.dataTransfer.setData('application/x-xb-shape',tile.dataset.kind);
 });
 surface.addEventListener('dragover',e=>e.preventDefault());
 surface.addEventListener('drop',e=>{
   e.preventDefault();e.stopPropagation();if(preview)return;
   const k=e.dataTransfer.getData('application/x-xb-shape');if(k&&Object.hasOwn(names,k))add(k,point(e));
   else if(e.dataTransfer.files.length)addImage(e.dataTransfer.files[0],point(e));
 });
 paper.addEventListener('pointerdown',begin);paper.addEventListener('pointermove',moving);
 paper.addEventListener('pointerup',finish);paper.addEventListener('pointercancel',cancel);
 paper.addEventListener('contextmenu',e=>e.preventDefault());
 
 paper.addEventListener('wheel',e=>{
   e.preventDefault();const b=surface.getBoundingClientRect();
   zoom(z*Math.exp(-Math.sign(e.deltaY)*.1),e.clientX-b.left,e.clientY-b.top);
 },{passive:false});
 document.addEventListener('pointerdown',outside,true);document.addEventListener('keydown',keydown,true);document.addEventListener('keyup',keyup,true);
 const observer=new ResizeObserver(resize);observer.observe(root);observer.observe(surface);
 lib();refresh();resize();
 return {command,undo:()=>command('undo'),redo:()=>command('redo'),dispose(){
   alive=false;observer.disconnect();document.removeEventListener('pointerdown',outside,true);document.removeEventListener('keydown',keydown,true);document.removeEventListener('keyup',keyup,true);root.remove();
 }};
}
XB.diagram={seed,blank,mount,validate};
})();
