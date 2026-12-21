import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {create,duplicate,visible,parseDiagram,remove,routeInfo,pageRouter,linePath,type Page,type Shape} from '../../packages/diagram/src'
import {arrange,arrangementKeys,reorder,snapMove,units} from '../../packages/diagram/src/layout'
import {addBranch,layoutTree,newTemplate,kinds,inspect,swapLine,hasCycle,reparent,link,moveNodes} from '../../packages/diagram/src/specialties'

test('TC-G07 layers and collapsed descendants hide incident edges without deleting them',()=>{
  const page=newTemplate('mind').pages[0]
  const [root,child]=page.nodes
  root.collapsed=true
  assert.deepEqual(visible(page).nodes,[root])
  assert.equal(visible(page).edges.length,0)
  root.collapsed=false
  page.layers=[{id:'base',name:'主题'},{id:'private',name:'内部',hidden:true,locked:true}]
  child.layer='private'
  assert.equal(visible(page).nodes.length,3)
  assert.equal(visible(page).edges.length,2)
  assert.equal(remove(page,[child.id]).nodes.length,4)
  page.layers[1].hidden=false
  assert.equal(visible(page).nodes[1].locked,true)
  assert.equal(child.locked,undefined)
  const diagram={format:'x-builder.diagram',version:1,pages:[{...page,watermark:'R&D',size:{w:600,h:400}}]}
  assert.equal(parseDiagram(JSON.stringify(diagram)).pages[0].watermark,'R&D')
  assert.throws(()=>parseDiagram(JSON.stringify({...diagram,pages:[{...page,layers:[]}]})))
})

const nodes=[0,120,360,420].map((x,i)=>({...create('process',x,x+12),w:60+i*10,h:36+i*8,locked:i===3}))
const page:Page={id:'arrange',name:'排列',nodes,edges:[]}
const ids=nodes.map(n=>n.id)
test('TC-G08 six alignments, two distributions and three matches keep anchor and locked shapes',()=>{
  for(const key of arrangementKeys){
    const out=arrange(page,ids,key).page.nodes
    const [a,b,c]=out
    assert.deepEqual(out.slice(2),nodes.slice(2))
    assert.equal(arrange(page,[ids[0]],key).page,page)
    if(key==='across'||key==='down'){
      const k=key==='across'?'x':'y',l=k==='x'?'w':'h'
      assert.equal(b[k]-a[k]-a[l],c[k]-b[k]-b[l])
      assert.equal(arrange(page,ids.slice(0,2),key).page,page)
      assert(arrange(page,ids,key,500).warning)
    }else for(const n of [a,b]){
      if(key==='left')assert.equal(n.x,c.x)
      if(key==='right')assert.equal(n.x+n.w,c.x+c.w)
      if(key==='center')assert.equal(n.x+n.w/2,c.x+c.w/2)
      if(key==='top')assert.equal(n.y,c.y)
      if(key==='bottom')assert.equal(n.y+n.h,c.y+c.h)
      if(key==='middle')assert.equal(n.y+n.h/2,c.y+c.h/2)
      if(key==='width'||key==='both')assert.equal(n.w,c.w)
      if(key==='height'||key==='both')assert.equal(n.h,c.h)
    }
  }
  const grouped={...page,nodes:nodes.map((n,i)=>i<2?{...n,group:'g'}:n)}
  assert.equal(units(grouped,ids).length,2)
  const after=arrange(grouped,ids,'left').page
  assert.equal(after.nodes[1].x-after.nodes[0].x,120)
  assert.equal(arrange(page,[ids[2],ids[0]],'right').page.nodes[2].x,-20)
  for(const dir of ['up','down','top','bottom'] as const){
    const selected=[ids[0],ids[2]]
    assert.deepEqual(reorder(page,selected,dir).nodes.map(n=>n.id).filter(id=>selected.includes(id)),selected)
  }
})

test('TC-G09 routes solve detours, flag trapped ports, and keep manual bends and free anchors',()=>{
  const a=create('process',0,0),b=create('process',530,0),obstacle=create('process',210,0)
  const edge=link(a,b)
  const map=(...extra:Shape[])=>new Map([a,b,...extra].map(n=>[n.id,n]))
  const normal=routeInfo(edge,map(obstacle))
  assert(!normal.blocked&&normal.path.some(p=>p.y<0||p.y>58))
  const closed=create('process',130,0)
  assert(routeInfo(edge,map(closed)).blocked)
  const points=[{x:316,y:12}]
  assert.deepEqual(routeInfo({...edge,points},map(obstacle)).path[1],points[0])
  assert.equal(routeInfo({...edge,points},map(obstacle)).blocked,true)
  const free={...edge,to:{node:'',port:'left' as const,point:{x:430,y:380}}}
  assert.deepEqual(routeInfo(free,map()).path.at(-1),free.to.point)
  assert(inspect(newTemplate('flow'),{...page,edges:[free]}).some(i=>i.message.includes('自由端点')))
  const path=[{x:0,y:0},{x:100,y:0},{x:100,y:50}]
  const prior=[[{x:50,y:-50},{x:50,y:50}]]
  assert.match(linePath(path,prior,true,'arc'),/a5 5.*Q/)
  assert.doesNotMatch(linePath(path,prior,false,'none'),/a5 5/)
  const delta={x:5,y:1}
  assert.equal(snapMove(a,[obstacle],delta,1,false).move.y,0)
  assert.equal(snapMove(a,[obstacle],delta,10,false).move.y,1)
})

test('TC-C05, TC-G09 shared routing rechecks unrelated edges when an obstacle enters or leaves a leg',()=>{
  const a=create('process',0,0),b=create('process',530,0),c=create('process',0,500)
  const horizontal=link(a,b),vertical=link(a,c,'association','','bottom','top')
  const obstacle=create('process',250,37)
  const solve=(x:number,y:number)=>pageRouter(new Map([a,b,c,{...obstacle,x,y}].map(n=>[n.id,n])))
  const clear=solve(250,37) // The horizontal line lies exactly at the open 8 px margin.
  assert.deepEqual(clear(horizontal),{path:[{x:136,y:29},{x:530,y:29}],blocked:false})
  assert.deepEqual(clear(vertical),{path:[{x:68,y:58},{x:68,y:500}],blocked:false})
  const detour=solve(250,36)
  assert(detour(horizontal).path.length>2)
  assert.deepEqual(detour(vertical),clear(vertical))
  const moved=solve(0,240)
  assert.deepEqual(moved(horizontal),clear(horizontal))
  assert(moved(vertical).path.length>2)
  assert(solve(148,0)(horizontal).blocked)
  assert(solve(0,70)(vertical).blocked)
  assert(clear(link(b,a)).path.length>2) // Ports facing away must not cut through either endpoint.
})

test('TC-G10 all nine professionally typed templates round trip with stable IDs',()=>{
  assert.equal(kinds.length,9)
  for(const kind of kinds){
    const doc=newTemplate(kind),raw=JSON.stringify(doc)
    assert.equal(JSON.stringify(parseDiagram(raw)),raw)
    for(const p of doc.pages)assert.deepEqual(inspect(doc,p),[])
  }
})
test('TC-G10 mind and org preserve manual positions, block cycles, support siblings and new parents',()=>{
  for(const kind of ['mind','org'] as const){
    const p=newTemplate(kind).pages[0]
    const [root,n,other]=p.nodes
    const added=addBranch(p,n)
    const sibling=addBranch(added.page,added.child,true)
    assert.equal(sibling.page.edges.at(-1)?.from.node,n.id)
    assert.throws(()=>reparent(added.page,root,added.child),/循环/)
    const reparented=reparent(added.page,added.child,other)
    assert.equal(reparented.edges.at(-1)?.from.node,other.id)
    const reset=layoutTree(layoutTree(p),true)
    assert.equal(JSON.stringify(reset.nodes),JSON.stringify(p.nodes))
  }
})
test('TC-G10 responsibility follows lanes and reassignment, checks are explicit',()=>{
  const p=newTemplate('swimlane').pages[0]
  const [upper,lower,member]=p.nodes
  const moved=moveNodes(p,[upper.id],15,12)
  assert.equal(moved.nodes[2].x,member.x+15)
  assert.equal(moveNodes(p,[member.id],0,176).nodes[2].lane,lower.id)
  assert.equal(moveNodes(p,[member.id],0,900).nodes[2].lane,undefined)
  const copy=duplicate(p,[upper.id,member.id])
  assert.equal(copy.nodes[1].lane,copy.nodes[0].id)
  const flow=newTemplate('flow')
  flow.pages[0].edges.find(e=>e.relation==='branch')!.text=''
  assert(inspect(flow,flow.pages[0]).some(i=>i.message.includes('分支')))
})
test('TC-G10 inheritance rejects cycles independently of associations, lifeline swaps preserve participants, UI target diagnostics',()=>{
  const p=newTemplate('class').pages[0],[a,b]=p.nodes
  assert(!hasCycle([...p.edges,link(a,b)],'inherit'))
  assert(hasCycle([...p.edges,link(a,b,'inherit')],'inherit'))
  const seq=newTemplate('sequence').pages[0],swapped=swapLine(seq,seq.nodes[0],1)
  assert.equal(swapped.nodes[0].x,seq.nodes[1].x)
  assert.deepEqual(swapped.edges,seq.edges)
  const ui=newTemplate('ui')
  ui.pages.pop()
  assert(inspect(ui,ui.pages[0]).some(i=>i.message.includes('跳转')))
})
