import test from 'node:test'
import assert from 'node:assert/strict'
import { link, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { reference } from '../../apps/desktop/main/references'
import { parseDiagram } from '../../packages/diagram/src'
import { diagramLink, diagramPath, paintMarks, parse, sampleMarks, visibleText } from '../../packages/markdown/src'
import { parseMermaid } from '../../packages/markdown/src/mermaid'

test('TC-M05 convert only the supported flowchart subset, preserving shapes, direction and labels',()=>{
  const source='%% comment\nflowchart LR; A([开始]) --> B{通过?}; B -->|是| C[下单]; B -.-> D((退回)); D -- 重试 --> A'
  const flow=parseMermaid(source)
  const page=parseDiagram(JSON.stringify(flow.diagram)).pages[0]
  assert.equal(flow.direction,'LR')
  assert.ok(flow.losses.length)
  assert.equal(page.nodes.length,4)
  assert.equal(page.edges.length,4)
  assert.deepEqual(page.nodes.map(n=>n.kind),['terminator','decision','process','ellipse'])
  assert.equal(page.edges[1].text,'是')
  assert.equal(page.edges[1].from.port,'right')
  assert.equal(page.edges[2].style?.dash,'dash')
  assert.equal(page.edges[3].text,'重试')
  for (const direction of ['TD','TB','BT','RL','LR']) {
    const {nodes,edges}=parseMermaid('graph '+direction+'\nA-->B---C').diagram.pages[0]
    const axis=['RL','LR'].includes(direction)?'x':'y'
    assert.equal(nodes[0][axis]<nodes[1][axis],!['RL','BT'].includes(direction))
    assert.equal(edges[1].style?.end,false)
  }
})

test('TC-M05 invalid, unsafe, unsupported and oversized diagrams stay source-only',()=>{
  for (const value of ['sequenceDiagram\nA->B: hi','graph LR\nA -->','graph LR\nA[x',
    'graph LR\nclick A "https://example.invalid"','graph LR\nA[<img src=x>]','%%{init:{}}%%\ngraph LR\nA',
    'graph LR\n'+Array.from({length:81},(_,i)=>'a'+i).join('-->')]) {
    const source='~~~mermaid\n'+value+'\n~~~\n正文'
    const blocks=parse(source)
    assert.throws(()=>parseMermaid(blocks[0].fields[0].value),/Mermaid/)
    assert.equal(blocks[0].fields[0].value,value)
    assert.equal(blocks[1].fields[0].value,'正文')
  }
  assert.throws(()=>parseMermaid('graph TD\nA-->B',0),/超时/)
})

test('TC-M05 brush replaces styles while preserving the target text, link and surrounding source',()=>{
  const text='**_[样式](./secret.xdiagram)_**\n[~~保留~~](./another.xdiagram)\n~~~\n代码\n~~~'
  const blocks=parse(text)
  const range=(s:string)=>({start:text.indexOf(s),end:text.indexOf(s)+s.length})
  const marks=sampleMarks(blocks,range('样式'))
  assert.deepEqual(marks,['strong','em'])
  const patch=paintMarks(text,blocks,range('保留'),marks)
  assert.equal(patch.text,text.replace('~~保留~~','**_保留_**'))
  assert.equal(visibleText(parse(patch.text)[1].fields[0]),'保留')
  assert.throws(()=>sampleMarks(blocks,range('代码')))
  assert.throws(()=>sampleMarks(blocks,range('样式](./secret')))
})

test('TC-M05 local links round-trip Unicode and reserved characters, with inert external targets',()=>{
  const target='./子目录/下单 #12(50%).xdiagram'
  const source=diagramLink('',{start:0,end:0},target,true).text
  const run=parse(source)[0].fields[0].runs[0]
  assert.equal(run.image,true)
  assert.equal(diagramPath(run.href!),target)
  assert.equal(diagramLink('',{start:0,end:0},'下单.xdiagram',false).text,'[下单](./下单.xdiagram)')
  assert.equal(diagramPath('../图纸/a.xdiagram'),'../图纸/a.xdiagram')
  for (const value of ['%2e%2e/a.xdiagram','https://example.invalid/a.xdiagram',
    'C:/a.xdiagram','%ZZ.xdiagram','%2f%2fserver/a.xdiagram','file:///a.xdiagram'])
    assert.equal(diagramPath(value),undefined)
})

test('TC-M05 main process confines references, detects cycles and enforces depth even on reused branches',async t=>{
  const base=await realpath(tmpdir())
  const root=await mkdtemp(join(base,'xb-md-reference-'))
  t.after(async()=>{
    if(dirname(root)===base && /^xb-md-reference-[a-z0-9]+$/i.test(basename(root)))
      await rm(root,{recursive:true,force:true,maxRetries:5})
  })
  await mkdir(join(root,'docs'))
  const path=join(root,'docs','说明.md')
  await writeFile(path,'说明')
  const desk={
    state:()=>({activeId:'active',tabs:[{id:'active',path,generation:1}]}),
    ownerOf:()=>undefined,
  } as unknown as Parameters<typeof reference>[1]
  const read=(src:string,project=true)=>reference(
    null as unknown as Parameters<typeof reference>[0],desk,
    project?{root} as Parameters<typeof reference>[2]:undefined,'active',src)
  const write=(name:string,links:string[]=[])=>writeFile(join(root,name),JSON.stringify({
    format:'x-builder.diagram',version:1,pages:[{id:'p',name:'page',edges:[],
      nodes:links.map((src,i)=>({id:'n'+i,kind:'subdiagram',src,x:0,y:0,w:50,h:50}))}],
  }))
  await write('a.xdiagram',['b.XDIAGRAM'])
  await write('b.XDIAGRAM',['a.xdiagram'])
  await assert.rejects(read('../a.xdiagram'),/嵌入环/)
  await assert.rejects(read('../a.xdiagram',false),/超出/)
  await assert.rejects(read('https://example.invalid/a.xdiagram'),/相对图形路径/)
  await write('b.XDIAGRAM',['../other.xdiagram'])
  await assert.rejects(read('../a.xdiagram'),/超出/)
  await write('b.XDIAGRAM')
  await write('c.xdiagram',['a.xdiagram'])
  await write('d.xdiagram',['c.xdiagram'])
  await write('e.xdiagram',['a.xdiagram','d.xdiagram'])
  assert.equal((await read('../e.xdiagram'))?.src,'../e.xdiagram')
  await write('f.xdiagram',['a.xdiagram','e.xdiagram'])
  await assert.rejects(read('../f.xdiagram'),/5 层/)
  await link(join(root,'a.xdiagram'),join(root,'alias.xdiagram'))
  await assert.rejects(read('../alias.xdiagram'),/普通文件/)
})
