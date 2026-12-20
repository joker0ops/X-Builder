import {create,id,locked,container,visible,type Diagram,type Page,type Shape,type Edge,type Port,type Item} from './index'

export const templates={mind:'思维导图',org:'组织结构图',flow:'流程图',swimlane:'泳道图',usecase:'UML 用例图',class:'UML 类图',sequence:'UML 时序图',state:'UML 状态图',ui:'UI 设计'}
export type Kind=keyof typeof templates
export const kinds=Object.keys(templates) as Kind[]
export const treeNode=(n:Shape)=>n.kind==='topic'||n.kind==='position'
export const messages=['sync','async','return']
export const relationships:Record<string,string>={association:'关联',include:'包含',extend:'扩展',inherit:'继承',composition:'组合',
  sync:'同步消息',async:'异步消息',return:'返回消息',transition:'状态迁移',branch:'条件分支',tree:'父子关系'}
export function relation(edge:Edge,kind:string):Edge{
  const style={...edge.style,end:true,start:false,dash:'solid',startShape:'triangle',endShape:'triangle'}
  if(['include','extend','return'].includes(kind))style.dash='dash'
  if(['include','extend','async','return'].includes(kind))style.endShape='open'
  if(kind==='inherit')style.endShape='hollow'
  if(kind==='composition'){style.start=true;style.startShape='diamond';style.end=false}
  if(kind==='tree')style.end=false
  return {...edge,relation:kind,style,route:messages.includes(kind)||['inherit','composition','include','extend'].includes(kind)?'straight':edge.route}
}
export function link(from:Shape,to:Shape,kind='association',text='',a:Port='right',b:Port='left'):Edge{
  return relation({id:id(),from:{node:from.id,port:a},to:{node:to.id,port:b},text,route:'orthogonal'},kind)
}
export function newTemplate(type:Kind):Diagram{
  const p:Page={id:id(),name:templates[type],type,nodes:[],edges:[]}
  const doc:Diagram={format:'x-builder.diagram',version:1,pages:[p]}
  function node(kind:string,x:number,y:number,text:string,extra:Partial<Shape>={}){
    const n={...create(kind,x,y),text,...extra}
    p.nodes.push(n);return n
  }
  function edge(a:Shape,b:Shape,kind='association',text='',from:Port='right',to:Port='left'){
    const e=link(a,b,kind,text,from,to)
    p.edges.push(e);return e
  }
  if(type==='mind'||type==='org'){
    const mind=type==='mind',kind=mind?'topic':'position'
    const root=node(kind,mind?0:204,mind?108:0,mind?'产品发布':'产品负责人',{style:{fill:'#294eae',color:'#ffffff',bold:true}})
    const labels=mind?['目标用户','核心体验','反馈渠道']:['产品经理','技术负责人','设计师']
    labels.forEach((label,i)=>{
      const child=node(kind,mind?230:i*204,mind?i*108:142,label,{style:{fill:['#dbf6ee','#fff0ce','#e9e4ff'][i]}})
      edge(root,child,'tree','',mind?'right':'bottom',mind?'left':'top')
    })
  }else if(type==='flow'||type==='swimlane'){
    const swim=type==='swimlane'
    const a=swim?node('lane',0,0,'申请人',{w:832}):undefined,b=swim?node('lane',0,176,'审核人',{w:832}):undefined
    const start=node('terminator',40,66,'开始',{lane:a?.id})
    const request=node('process',238,66,'提交申请',{lane:a?.id,owner:'申请人'})
    const decision=node('decision',swim?238:446,swim?224:52,'资料齐全？',{lane:b?.id,owner:'审核人'})
    const fix=node('process',swim?448:446,swim?66:206,'补充资料',{lane:a?.id,owner:'申请人'})
    const finish=node('terminator',660,swim?238:66,'完成',{lane:b?.id})
    edge(start,request)
    edge(request,decision,'association','',swim?'bottom':'right',swim?'top':'left')
    edge(decision,finish,'branch','是')
    edge(decision,fix,'branch','否',swim?'right':'bottom',swim?'bottom':'top')
    edge(fix,request,'association','',swim?'top':'left',swim?'top':'bottom')
  }else if(type==='usecase'){
    node('boundary',184,0,'借阅系统',{w:450,h:310})
    const user=node('actor',0,110,'读者')
    const borrow=node('usecase',216,136,'借阅图书')
    const identity=node('usecase',464,61,'验证身份')
    const hold=node('usecase',464,215,'预约取书')
    edge(user,borrow).style={end:false}
    edge(borrow,identity,'include')
    edge(hold,borrow,'extend','','left','right')
  }else if(type==='class'){
    const account=node('class',0,0,'账户',{attributes:'- name: String',methods:'+ login(): void'})
    const user=node('class',0,226,'读者',{attributes:'- card: String',methods:'+ borrow(book): Loan'})
    const loan=node('class',342,226,'借阅记录',{attributes:'- due: Date',methods:'+ renew(): void'})
    edge(user,account,'inherit','','top','bottom')
    Object.assign(edge(user,loan,'composition'),{multiplicityFrom:'1',multiplicityTo:'0..*'})
  }else if(type==='sequence'){
    const a=node('lifeline',0,0,'读者'),b=node('lifeline',246,0,'借阅服务'),c=node('lifeline',492,0,'通知服务')
    edge(a,b,'sync','借阅请求').level=100
    edge(b,c,'async','借阅成功').level=188
    edge(b,a,'return','返回凭证','left','right').level=276
  }else if(type==='state'){
    const start=node('initial',0,58,''),draft=node('state',118,44,'草稿'),done=node('state',402,44,'已发布'),finish=node('final',638,58,'')
    edge(start,draft,'transition')
    Object.assign(edge(draft,done,'transition'),{event:'提交',guard:'审核通过'})
    edge(done,finish,'transition').event='归档'
  }else{
    const detail:Page={id:id(),name:'图书详情',type:'ui',nodes:[],edges:[]}
    doc.pages.push(detail)
    node('frame',0,0,'图书搜索',{w:332,h:364})
    node('input',44,62,'输入书名')
    node('list',44,130,'设计系统\n交互设计\n信息架构',{states:{empty:'未找到图书',loading:'正在加载',error:'加载失败',normal:'显示搜索结果'}})
    node('button',44,276,'查看详情',{w:244,target:detail.id,component:id()})
    detail.nodes.push({...create('frame',0,0),text:'图书详情',w:332,h:364},{...create('text',44,80),text:'设计系统',w:244},
      {...create('button',44,276),text:'返回搜索',target:p.id,w:244})
  }
  return doc
}

export function hasCycle(edges:Edge[],kind:string){
  const degree=new Map<string,number>(),next=new Map<string,string[]>()
  for(const e of edges)if(e.relation===kind&&e.from.node&&e.to.node){
    const a=e.from.node,b=e.to.node
    if(!next.has(a))next.set(a,[])
    next.get(a)!.push(b)
    if(!degree.has(a))degree.set(a,0)
    degree.set(b,(degree.get(b)??0)+1)
  }
  const queue=[...degree.keys()].filter(k=>!degree.get(k))
  for(const key of queue)for(const k of next.get(key)??[]){
    degree.set(k,degree.get(k)!-1)
    if(!degree.get(k))queue.push(k)
  }
  return queue.length!==degree.size
}
export function parentOf(page:Page,n:Shape){return page.edges.find(e=>e.relation==='tree'&&e.to.node===n.id)}
export function reparent(page:Page,n:Shape,parent?:Shape):Page{
  const old=parentOf(page,n)
  if(locked(page,n)||old&&locked(page,old))throw Error('分支已锁定')
  const edges=page.edges.filter(e=>e!==old)
  if(parent){
    const next=link(parent,n,'tree','',n.kind==='topic'?'right':'bottom',n.kind==='topic'?'left':'top')
    edges.push(old?{...old,from:next.from,to:next.to}:next)
    if(hasCycle(edges,'tree'))throw Error('无法把祖先挂到后代，会形成循环')
  }
  return {...page,edges,nodes:page.nodes.map(o=>o===parent&&o.collapsed?{...o,collapsed:false}:o)}
}
export function addBranch(page:Page,n:Shape,sibling=false){
  const parent=sibling?page.nodes.find(o=>o.id===parentOf(page,n)?.from.node):n
  const topic=n.kind==='topic'
  const child={...create(n.kind,n.x,n.y),layer:n.layer}
  if(!sibling){if(topic)child.x+=220;else child.y+=120}
  while(page.nodes.some(o=>Math.abs(o.x-child.x)<child.w+16&&Math.abs(o.y-child.y)<child.h+16)){
    if(topic)child.y+=102;else child.x+=190
  }
  return {page:reparent({...page,nodes:[...page.nodes,child]},child,parent),child}
}
export function layoutTree(page:Page,restore=false):Page{
  if(restore)return {...page,nodes:page.nodes.map(n=>n.manual&&!locked(page,n)?{...n,...n.manual,manual:undefined}:n)}
  if(hasCycle(page.edges,'tree'))throw Error('树中存在循环，无法排布')
  const tree=visible(page).nodes.filter(treeNode)
  const ids=new Set(tree.map(n=>n.id))
  const children=new Map<string,string[]>(),parents=new Set<string>()
  for(const e of page.edges)if(e.relation==='tree'&&ids.has(e.to.node)&&ids.has(e.from.node)){
    const a=e.from.node,b=e.to.node
    if(!children.has(a))children.set(a,[])
    if(parents.has(b))throw Error('同一分支存在多个上级')
    children.get(a)!.push(b);parents.add(b)
  }
  const positions=new Map<string,{x:number,y:number}>()
  const w=Math.max(130,...tree.map(n=>n.w))+66,h=Math.max(50,...tree.map(n=>n.h))+52
  let leaf=0
  const stack=tree.filter(n=>!parents.has(n.id)).reverse().map(n=>({key:n.id,mind:n.kind==='topic',depth:0,exit:false}))
  while(stack.length){
    const job=stack.pop()!,{key,mind,depth}=job,sub=children.get(key)??[]
    if(!job.exit&&sub.length){
      stack.push({...job,exit:true})
      for(const child of sub.slice().reverse())stack.push({key:child,mind,depth:depth+1,exit:false})
    }else{
      const k=mind?'y':'x'
      const pos=sub.length?(positions.get(sub[0])![k]+positions.get(sub.at(-1)!)![k])/2:leaf++*(mind?h:w)
      positions.set(key,mind?{x:depth*w,y:pos}:{x:pos,y:depth*h})
    }
  }
  return {...page,nodes:page.nodes.map(n=>!positions.has(n.id)||locked(page,n)?n:
    {...n,manual:n.manual??{x:n.x,y:n.y},...positions.get(n.id)})}
}

export function updateLanes(page:Page,moving:string[]){
  const lanes=page.nodes.filter(n=>n.kind==='lane')
  return {...page,nodes:page.nodes.map(n=>{
    if(!moving.includes(n.id)||container(n)||locked(page,n))return n
    const x=n.x+n.w/2,y=n.y+n.h/2
    const lane=lanes.findLast(l=>x>=l.x&&x<=l.x+l.w&&y>=l.y&&y<=l.y+l.h)?.id
    return n.lane===lane?n:{...n,lane}
  })}
}
export function moveNodes(page:Page,selection:string[],x:number,y:number){
  const moving=new Set(selection)
  for(const n of page.nodes)if(n.lane&&moving.has(n.lane))moving.add(n.id)
  const nodes=page.nodes.map(n=>moving.has(n.id)&&!locked(page,n)?{...n,x:n.x+x,y:n.y+y}:n)
  return updateLanes({...page,nodes},[...moving])
}
export function swapLine(page:Page,node:Shape,offset:number):Page{
  const lines=page.nodes.filter(n=>n.kind==='lifeline').sort((a,b)=>a.x-b.x)
  const other=lines[lines.indexOf(node)+offset]
  if(!other||locked(page,node)||locked(page,other))return page
  return {...page,nodes:page.nodes.map(n=>n===node?{...n,x:other.x}:n===other?{...n,x:node.x}:n)}
}

export type Issue={id:string,message:string}
export function inspect(doc:Diagram,page:Page):Issue[]{
  const issues:Issue[]=[]
  const flag=(o:Item,message:string)=>issues.push({id:o.id,message:(o.text||o.id.slice(0,6))+' · '+message})
  for(const e of page.edges){
    if(!e.from.node||!e.to.node)flag(e,'存在自由端点')
    if(messages.includes(e.relation??'')&&![e.from,e.to].every(p=>page.nodes.some(n=>n.id===p.node&&n.kind==='lifeline')))flag(e,'消息需要两条生命线')
  }
  for(const n of page.nodes)if(n.target&&!doc.pages.some(p=>p.id===n.target))flag(n,'跳转页面已丢失')
  if(hasCycle(page.edges,'inherit'))flag(page,'存在继承环')
  if(hasCycle(page.edges,'tree'))flag(page,'存在上级循环')
  if(['flow','swimlane'].includes(page.type??'')){
    const nodes=page.nodes.filter(n=>!container(n)&&!['text','note','image','code'].includes(n.kind))
    const starts=nodes.filter(n=>n.kind==='terminator'&&!page.edges.some(e=>e.to.node===n.id))
    if(!starts.length)flag(page,'缺少入口')
    if(!nodes.some(n=>n.kind==='terminator'&&!page.edges.some(e=>e.from.node===n.id)))flag(page,'缺少停止条件')
    const queue=starts.map(n=>n.id),seen=new Set(queue)
    for(const key of queue)for(const e of page.edges)if(e.from.node===key&&!seen.has(e.to.node)){seen.add(e.to.node);queue.push(e.to.node)}
    for(const n of nodes){
      if(!seen.has(n.id))flag(n,'入口不可达')
      if(page.type==='swimlane'&&!n.lane)flag(n,'未分配泳道')
      if(n.kind==='decision'){
        const exits=page.edges.filter(e=>e.from.node===n.id)
        if(exits.length<2||exits.some(e=>!e.text?.trim()))flag(n,'判断分支缺失或未说明')
      }
    }
  }
  return issues
}
