(function(){
'use strict';
const XB=window.XB=window.XB||{};
const navy=['#253e68','#253e68','#ffffff'], blue=['#eaf2ff','#739cf0','#234f9d'];
const green=['#e4f7f0','#4eb89c','#136750'], violet=['#f2eeff','#a18adb','#5b419c'];
const amber=['#fff4dd','#eab35f','#865116'], red=['#fff0ee','#e59087','#993e38'];
const paper=['#ffffff','#b0bed2','#243550'];

// Each factory owns its document. Store only plain diagram data in the file.
function graph(){
 const d=XB.diagram.blank();
 function node(kind,label,cx,cy,w,h,[fill,stroke,color]=paper,style={}){
   const n={id:'n'+(d.nodes.length+1),kind,label,x:cx-w/2,y:cy-h/2,w,h,
     fill,stroke,color,size:16,width:1.5,radius:9,...style};
   d.nodes.push(n);
   return n;
 }
 function edge(from,to,[start,end]='rl',label='',style={}){
   d.edges.push({id:'e'+(d.edges.length+1),from:from.id,to:to.id,start,end,label,
     stroke:'#7488a7',width:1.9,color:'#425574',route:'round',head:'none',tail:'none',size:14,...style});
 }
 return {d,node,edge};
}

function mind(){
 const {d,node,edge}=graph();
 d.grid=false;
 const root=node('topic','街区音乐节',420,214,164,68,navy,{weight:true,size:22,shadow:true});
 const branches=[
   [-1,106,blue,'演出策划','确定乐队名单','编排演出时段'],
   [-1,322,violet,'场地布置','搭建主舞台','划分市集摊位'],
   [1,106,green,'观众服务','开放线上预约','无障碍指引'],
   [1,322,amber,'宣传推广','发布演出海报','推送出行指南']
 ];
 for(const [dir,y,palette,title,...tasks] of branches){
   const ports=dir<0?'lr':'rl',stroke=palette[1];
   const branch=node('branch',title,420+dir*194,y,116,54,palette,{weight:true,size:18,radius:14});
   edge(root,branch,ports,'',{stroke,width:3});
   tasks.forEach((label,i)=>{
     const leaf=node('child',label,420+dir*358,y+(i?44:-44),124,40,palette,{noFill:true});
     edge(branch,leaf,ports,'',{stroke});
   });
 }
 return d;
}

function flowchart(){
 const {d,node,edge}=graph();
 const step=(kind,label,x,y,tone,icon)=>node(kind,label,x,y,kind==='diamond'?162:146,
   kind==='diamond'?94:56,tone,{weight:true,...(icon?{icon}:{})});
 const start=step('capsule','填写报销单',100,70,green,'order');
 const send=step('process','提交申请',320,70,blue);
 const valid=step('diamond','票据有效？',540,70,amber);
 const review=step('sub','主管审批',760,70,violet);
 const pass=step('diamond','审批通过？',760,216,amber);
 const back=step('round','退回申请',540,216,red,'undo');
 const patch=step('process','修改报销单',320,216,blue);
 const pay=step('process','财务付款',760,362,blue,'pay');
 const book=step('process','登记凭证',540,362,blue);
 const notify=step('round','通知申请人',320,362,blue,'bell');
 const end=step('capsule','报销完成',100,362,green,'ok');
 function link(a,b,sides,label){
   edge(a,b,sides,label,{head:'filled',...(label?{color:(label==='是'?green:red)[2]}:{})});
 }
 link(start,send);link(send,valid);link(valid,review,'rl','是');link(review,pass,'bt');
 link(valid,back,'bt','否');link(pass,back,'lr','否');link(back,patch,'lr');link(patch,send,'tb');
 link(pass,pay,'bt','是');link(pay,book,'lr');link(book,notify,'lr');link(notify,end,'lr');
 return d;
}

function org(){
 const {d,node,edge}=graph();
 const lead=node('person','总经理  罗茜',396,54,188,60,navy,{size:18,icon:'user',weight:true});
 const groups=[
   [blue,'产品部','产品主管  蒋宁','产品策划\n陈诺','交互设计\n林汐'],
   [green,'研发部','技术主管  沈舟','前端开发\n王凯','后端开发\n何晨'],
   [violet,'市场部','市场主管  高悦','品牌推广\n黄琳','渠道运营\n张帆']
 ];
 groups.forEach(([palette,dept,manager,...staff],i)=>{
   const x=396+(i-1)*264,stroke=palette[1];
   const team=node('department',dept,x,164,176,52,palette,{size:18,weight:true});
   const head=node('person',manager,x,270,176,52,paper,{stroke,icon:'user'});
   edge(lead,team,'bt');edge(team,head,'bt','',{stroke});
   staff.forEach((name,j)=>{
     const member=node('person',name,x+(j?61:-61),388,106,72,paper,{stroke,space:1.5});
     edge(head,member,'bt','',{stroke});
   });
 });
 return d;
}

function classDiagram(){
 const {d,node,edge}=graph();
 const entity=(col,row,tone,label)=>node('class',label,112+col*294,72+row*174,202,108,tone,{size:15});
 const reader=entity(0,0,blue,'读者\n- 编号: String\n+ 注销(): void');
 const loan=entity(1,0,violet,'借阅单\n- 到期日: Date\n+ 续借(): void');
 const copy=entity(2,0,green,'馆藏副本\n- 馆藏码: String\n+ 借出(): void');
 const card=entity(0,1,blue,'借阅证\n- 证号: String\n+ 挂失(): void');
 const bill=entity(1,1,violet,'逾期账单\n- 金额: Decimal\n+ 结清(): void');
 const book=entity(2,1,green,'图书\n- 书名: String\n+ 查询库存(): int');
 const wallet=entity(0,2,blue,'电子钱包\n- 余额: Decimal\n+ 扣款(): void');
 const payment=entity(1,2,violet,'付款记录\n- 交易号: String\n+ 退款(): void');
 const publisher=entity(2,2,green,'出版社\n- 名称: String\n+ 出版(): void');
 const ref=(a,b,ports,label)=>edge(a,b,ports,label,{head:'open',route:'elbow',width:1.5});
 ref(reader,loan,'rl','创建');ref(loan,copy,'rl','借用');ref(reader,card,'bt','持有');
 ref(loan,bill,'bt','逾期产生');ref(copy,book,'bt','对应');ref(card,wallet,'bt','绑定');
 ref(wallet,payment,'rl','生成');ref(payment,bill,'tb','结算');ref(publisher,book,'tb','出版');
 return d;
}

function usecase(){
 const {d,node,edge}=graph();
 d.grid=false;
 const actor=(label,x)=>node('actor',label,x,198,70,132,paper,{stroke:'#405a80',width:2,weight:true});
 const buyer=actor('顾客',42),clerk=actor('店员',918);
 const rows=[['线上下单','校验库存','柜台开单'],['取消订单','查询订单','核销订单'],['积分兑换','核验会员','调整积分']];
 rows.forEach(([left,shared,right],i)=>{
   const y=62+136*i;
   const common=node('use',shared,480,y,144,68,green,{weight:true});
   for(const [person,label,x,palette,ports] of [[buyer,left,208,blue,'rl'],[clerk,right,752,violet,'lr']]){
     const action=node('use',label,x,y,144,68,palette);
     edge(person,action,ports,'',{route:'straight',width:1.5});
     edge(action,common,ports,'«include»',{head:'open',dash:'dash',width:1.5});
   }
 });
 return d;
}

function wireframe(){
 const {d,node}=graph();
 d.grid=false;d.bg='#ffffff';
 const text=(label,x,y,w,size,weight=false)=>node('text',label,x,y,w,38,paper,{noFill:true,width:0,align:'left',size,weight});
 const button=(label,y,tone,icon)=>node('button',label,652,y,128,44,tone,{radius:6,icon,weight:true});
 text('会议室预约',158,36,264,24,true);button('我的预约',36,paper,'order');
 node('input','6月18日 周四',120,114,172,46,paper,{icon:'down'});
 node('input','14:00 – 15:00',317,114,190,46,paper,{icon:'down'});
 node('input','4 人',500,114,144,46,paper,{icon:'user'});
 button('查找空房',114,navy,'find');
 text('可选会议室（3）',158,186,264,18,true);
 [['松林','4 人 · 白板'],['竹影','6 人 · 无线投屏'],['听雨','8 人 · 视频会议']].forEach(([room,info],i)=>{
   const y=244+i*72;
   node('round',room,120,y,172,52,['#f0f3f8','#d8dfe9','#243550'],{icon:'panel',weight:true,radius:6});
   text((i+2)+' 层　 /　 '+info,386,y,344,16);
   button('预约',y,paper,'plus');
 });
 return d;
}

XB.templates=[
 {id:'mind',name:'思维导图',description:'街区音乐节筹备',make:mind},
 {id:'flowchart',name:'流程图',description:'费用报销与审批',make:flowchart},
 {id:'org',name:'组织结构图',description:'产品、研发与市场团队',make:org},
 {id:'class',name:'UML 类图',description:'图书馆借阅系统',make:classDiagram},
 {id:'usecase',name:'用例图',description:'门店顾客与店员操作',make:usecase},
 {id:'wireframe',name:'UI 线框图',description:'会议室预约页面',make:wireframe}
];
})();
