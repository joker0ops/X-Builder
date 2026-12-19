import test from 'node:test'
import assert from 'node:assert/strict'
import {
  compatibility, commitField, editField, insertBlock, insertLink, locate, parse, sourceOffset, task, toggleMark,
  visibleOffset, visibleText,
} from '../../packages/markdown/src/index.ts'

test('M01 heading and list anchors are UTF-16 source offsets, including duplicate visible labels',()=>{
  const text='# 中文🙂\r\n# 中文🙂\n  - 一\n    2. 二\n      * [X] finish'
  const blocks=parse(text)
  assert.deepEqual(blocks.map(b=>[b.kind,b.level]),[['heading',1],['heading',1],['item',2],['item',4],['task',6]])
  assert.equal(blocks[1].start,text.lastIndexOf('#'))
  assert.equal(locate(blocks,text.indexOf('finish')).block,blocks[4])
  assert.equal(task(text,blocks[4]).text,text.replace('[X]','[ ]'))
  assert.equal(blocks[0].fields[0].value,'中文🙂')
  const patch=commitField(text,blocks[1],blocks[1].fields[0],'English 中文🙂',8)
  assert.equal(patch.text,text.replace('\r\n# 中文','\r\n# English 中文'))
  assert.equal(parse(patch.text,blocks)[0].fields[0],blocks[0].fields[0])
})

test('M02 inline mark composition, partial removal and selection mapping keep other bytes intact',()=>{
  let text='A中文B'
  let range={start:1,end:3}
  for(const mark of ['strong','em','s','u'] as const){
    const patch=toggleMark(text,parse(text)[0].fields[0],range,mark)
    text=patch.text
    range=patch
  }
  assert.equal(text,'A**_~~<u>中文</u>~~_**B')
  const field=parse(text)[0].fields[0]
  assert.equal(visibleText(field),'A中文B')
  assert.deepEqual(field.runs[1].styles,['strong','em','s','u'])
  assert.equal(sourceOffset(field,1,true),range.start)
  assert.equal(sourceOffset(field,3),range.end)
  assert.equal(visibleOffset(field,range.start),1)
  assert.equal(toggleMark(text,field,range,'u').text,'A**_~~中文~~_**B')
  const bold='**ABC**'
  assert.equal(toggleMark(bold,parse(bold)[0].fields[0],{start:3,end:4},'strong').text,'**A**B**C**')
  assert.equal(commitField(bold,parse(bold)[0],parse(bold)[0].fields[0],'',0).text,'')
  assert.equal(editField(text,field,{start:range.start+1,end:text.length},'').text,'A**_~~<u>中</u>~~_**')
})

test('M02 table fields distinguish escaped pipes, code pipes, alignment and empty cells',()=>{
  const text='| a\\|b | `a|b` |\n| :-- | --: |\n| 中文 |  |'
  const [block]=parse(text)
  assert.equal(block.kind,'table')
  assert.equal(block.columns,2)
  assert.deepEqual(block.fields.map(visibleText),['a|b','a|b','中文',''])
  const patch=commitField(text,block,block.fields.at(-1)!,'x|y',3)
  assert.equal(patch.text,text.slice(0,-1)+'x\\|y|')
  assert.equal(parse(patch.text)[0].fields.length,4)
  assert.equal(parse(text+'\n| extra | another | tail |')[0].kind,'raw')
  assert.equal(insertBlock(text,block,'fence').text,text+'\n```\n代码\n```')
  assert.equal(insertBlock(text,block,'task',true).text,'- [ ] 待办事项\n'+text)
})

test('M03 protected source fragments, odd fences and malformed HTML survive a local edit',()=>{
  const original=[
    '---','a: true','---','[^f]: 中文','$$','x = 1','$$',':::plugin','do not rewrite',':::',
    '<script>','throw "should never run"','</script>','<img onerror=bad','````tsx','```','<u>code</u>','````',
    '正文','~~~js','unclosed',
  ].join('\r\n')
  const blocks=parse(original)
  assert.deepEqual(blocks.map(b=>b.kind),['raw','raw','raw','raw','raw','raw','code','paragraph','raw'])
  assert.equal(blocks[6].marker,'````')
  assert.equal(blocks[6].fields[0].runs.length,1)
  assert.equal(visibleText(blocks[6].fields[0]),'```\r\n<u>code</u>')
  const edited=commitField(original,blocks[7],blocks[7].fields[0],'新正文',1).text
  assert.equal(edited,original.replace('正文','新正文'))
  const compare=(text:string)=>parse(text).filter(b=>b.kind==='raw').map(b=>[b.original,b.checksum])
  assert.deepEqual(compare(edited),compare(original))
  assert.equal(compatibility(edited).text,edited)
})

test('M03 compatibility preview removes only parsed underlines, including nested inline styles',()=>{
  const text='\\<u>literal\\</u> `<u>code</u>` <u>**字**</u> <u>OK</u>\n~~~\n<u>skip</u>\n~~~'
  const result=compatibility(text)
  assert.deepEqual(result.labels,['**字**','OK'])
  assert.equal(result.text,text.replace('<u>**字**</u> <u>OK</u>','**字** OK'))
  assert.equal(compatibility('<u x="a">拒绝属性</u>').labels.length,0)
})

test('M04 local and remote image destinations remain inert text and are individually repairable',()=>{
  const text='段落 ![old](assets/file.png) ![remote](https://example.invalid/test.png)'
  const images=parse(text)[0].fields[0].runs.filter(r=>r.image)
  assert.equal(images.length,2)
  assert.equal(images[0].href,'assets/file.png')
  const patch=insertLink(text,images[0].link!,'复件','assets/file (2).png',true)
  assert.equal(patch.text,'段落 ![复件](assets/file%20%282%29.png) ![remote](https://example.invalid/test.png)')
  assert.equal(insertLink('',{start:0,end:0},'外部链接','https://example.invalid/').text,'[外部链接](https://example.invalid/)')
})
