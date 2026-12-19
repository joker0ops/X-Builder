import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {create,parseDiagram,duplicate,remove,route,bounds,inBox,hex,type Page,type Shape} from '../../packages/diagram/src'

const shapes=['process','decision','terminator'].map((kind,i)=>({...create(kind,170*i,50),id:'n'+i,group:'g'}))
const edges=[0,1].map(i=>({id:'e'+i,from:{node:'n'+i,port:'right' as const},to:{node:'n'+(i+1),port:'left' as const},points:[],text:'是'}))
const page:Page={id:'p',name:'页',nodes:shapes,edges}
const raw=(p:Page)=>JSON.stringify({format:'x-builder.diagram',version:1,pages:[p],extension:{ok:true}})
test('TC-G01 format, page identity, bounded coordinates and ports',()=>{
  assert.equal(JSON.stringify(parseDiagram(raw(page))),raw(page))
  assert.throws(()=>parseDiagram(raw(page).replace('version":1','version":2')))
  assert.throws(()=>parseDiagram(raw({...page,nodes:shapes.slice(1)})))
  assert.throws(()=>parseDiagram(raw({...page,nodes:[...shapes,shapes[0]]})))
  assert.throws(()=>parseDiagram(raw({...page,nodes:shapes.map(n=>({...n,h:0}))})))
  assert.throws(()=>parseDiagram(raw({...page,nodes:shapes.map(n=>({...n,image:'https://example.test/file'}))})))
  assert.equal(hex('url(https://example.test/paint)','black'),'black')
})
test('TC-G02 deletion is atomic and routes follow changed geometry',()=>{
  assert.deepEqual(remove(page,['n1']).edges,[])
  assert.equal(remove({...page,nodes:shapes.map(n=>({...n,locked:true}))},['n1']).nodes.length,3)
  const map=new Map<string,Shape>(shapes.map(n=>[n.id,n]))
  map.set('n0',{...shapes[0],x:24,w:88})
  assert.deepEqual(route(edges[0],map)[0],{x:112,y:79})
  assert.deepEqual(route({...edges[0],points:[{x:80,y:21}]},map)[1],{x:80,y:21})
})
test('TC-G04 directional selection and copied IDs, groups and internal edges',()=>{
  const a={x:40,y:60},b={x:200,y:120}
  assert(!inBox(shapes[0],a,b))
  assert(inBox(shapes[0],b,a))
  const copy=duplicate(page,['n0','n1','e1'])
  assert.equal(copy.edges.length,1)
  assert.equal(copy.edges[0].from.node,copy.nodes[0].id)
  assert.notEqual(copy.edges[0].id,'e0')
  assert.notEqual(copy.nodes[0].group,'g')
  assert.equal(copy.nodes[0].group,copy.nodes[1].group)
  assert.equal(page.edges.length,2)
})
test('TC-G06 bounds include free bends and allow edge-only export',()=>{
  const view=bounds({...page,edges:[{...edges[0],points:[{x:-800,y:60}]}]},['e0'])
  assert.equal(view.x,-832)
  assert(view.w>800)
  assert(bounds(page,['n0']).w<bounds(page).w)
})

test('TC-G02 approach from outside the target and avoid a centered obstacle',()=>{
  const from={...shapes[0],x:0,y:0},to={...shapes[1],x:480,y:0,h:58}
  const obstacle={...shapes[2],x:240,y:0,w:100}
  const map=new Map([from,to,obstacle].map(n=>[n.id,n]))
  const path=route(edges[0],map)
  const a=path.at(-1)!,p=path.at(-2)!
  assert(a.x>p.x&&a.y===p.y)
  assert(path.some(q=>q.y<=-8||q.y>=66))
  const top=route({...edges[0],to:{node:to.id,port:'top'}},map)
  assert(top.at(-2)!.y<top.at(-1)!.y)
  assert.equal(top.at(-2)!.x,top.at(-1)!.x)
})
