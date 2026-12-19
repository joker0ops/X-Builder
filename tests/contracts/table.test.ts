import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  encodeNative, exportDelimited, letters, matches, newRow, newTable, parseNative,
  planEdits, planPaste, readDelimited, records, removeColumn, validation, visibleRows, writeDelimited,
  type Column,
} from '../../packages/table/src'

test('T01 native schema, defaults, stable IDs and reference disclosure',()=>{
  const t=newTable()
  assert.deepEqual(t.columns.map(c=>c.name),['A','B','C'])
  assert.equal(t.rows.length,5)
  assert.equal(letters(702),'AAA')
  t.columns[0]={id:'c1',type:'reference',name:'链接',required:true,default:'./docs/a.md'}
  const first=newRow(t.columns), second=newRow(t.columns)
  assert.notEqual(first.id,second.id)
  t.rows.push(first,second)
  const saved=encodeNative(t)
  const parsed=parseNative(saved)
  assert.equal(encodeNative(parsed),saved)
  const removal=removeColumn(parsed,parsed.columns[0])
  assert.equal(removal.affected,2)
  assert.equal(removal.references.length,2)
  assert.equal(removal.next.rows[5].cells.c1,undefined)
  assert.equal(parsed.rows[5].cells.c1,'./docs/a.md')
  assert.throws(()=>parseNative(encodeNative({...t,rows:[first,first]})),/重复/)
  assert.throws(()=>parseNative(encodeNative({...t,columns:[]})),/不存在/)
})

test('T02 matrix extension, quoted clipboard, locked and invalid coordinates are atomic',()=>{
  const t=newTable()
  const matrix=records('a\t"b\tc"\t\r\n1\t2\t3\r\n','\t').result.map(r=>r.values)
  assert.deepEqual(matrix,[['a','b\tc',''],['1','2','3']])
  t.columns[2].locked=true
  t.columns[1].type='integer'
  const blocked=planPaste(t,t.rows,t.columns,4,1,matrix,false)
  assert.deepEqual(blocked.locks,['C5','C6'])
  assert.equal(blocked.next,undefined)
  assert.deepEqual(blocked.errors,['B5 需要整数'])
  assert.equal(t.rows.length,5)
  t.columns[2].locked=false
  const ok=planPaste(t,t.rows,t.columns,4,1,matrix,false)
  assert.equal(ok.addRows,1)
  assert.equal(ok.addCols,1)
  assert.equal(ok.next!.rows[4].cells[ok.next!.columns[3].id],'')
  assert.equal(ok.next!.rows[5].cells.c3,'2')
  assert.deepEqual(t.rows[4].cells,{})
})

test('T03 exact stable decimal sort, visible paste and literal replacement preserve source rows',()=>{
  const t=newTable()
  t.columns[0].type='decimal'
  const numbers=['9007199254740993','','-1.20','-1.2','9007199254740992']
  t.rows.forEach((r,i)=>r.cells={c1:numbers[i],c2:i===3?'hide':'show'})
  assert.deepEqual(visibleRows(t,{id:'c1',direction:-1}).map(r=>r.id),['r1','r5','r3','r4','r2'])
  const rows=visibleRows(t,{id:'c1',direction:1},{id:'c2',query:'show'})
  assert.deepEqual(rows.map(r=>r.id),['r3','r5','r1','r2'])
  assert.throws(()=>planPaste(t,rows,t.columns,3,1,[['a'],['b']],true),/清除筛选/)
  const plan=planPaste(t,rows,t.columns,0,1,[['a'],['b']],true)
  assert.deepEqual(plan.hidden,[4])
  assert.deepEqual(plan.next!.rows.map(r=>r.cells.c2),['show','show','a','hide','b'])
  const replaced=planEdits(t,matches(rows,t.columns,'h','$&'))
  assert.deepEqual(replaced.next!.rows.map(r=>r.cells.c2),['s$&ow','s$&ow','s$&ow','hide','s$&ow'])
})

test('T04 typed errors retain lexical strings and distinguish absent, empty, and zero',()=>{
  const cases:[Column['type'],string,string][]=[
    ['text','01','0123'],['integer','-001','9.5'],['decimal','.93','1e2'],['boolean','false','1'],
    ['date','2024-02-29','2023-02-29'],['enum','北京','未知'],['reference','doc:abc','http://foo'],
  ]
  for(const [type,valid,bad] of cases) {
    const c:Column={id:'c',name:'列',type,required:true,enum:['北京'],length:type==='text'?2:undefined}
    assert.equal(validation(c,valid),undefined)
    assert.ok(validation(c,bad))
    assert.equal(validation(c,undefined),'必填')
    assert.equal(validation(c,''),'必填')
  }
  const t=newTable()
  t.columns[0].type='integer'
  const p=planPaste(t,t.rows,t.columns,0,0,[['bad'],['0001'],['0'],['']],false)
  assert.deepEqual(p.errors,['A1 需要整数'])
  assert.deepEqual(parseNative(encodeNative(p.next!)).rows.map(r=>r.cells.c1),['bad','0001','0','',undefined])
})

test('T05 BOM, quoted newlines, escaped quotes, short and wide records, raw lexical round trip',()=>{
  const source='\uFEFF"id",note,\r\n"001","a,\r\n""b""",\r\n2,x\r\n3,y,z,w'
  const parsed=readDelimited(source,',')
  assert.deepEqual(parsed.warnings.map(w=>w.line),[4,5])
  assert.equal(parsed.table.rows[0].cells.c2,'a,\r\n"b"')
  assert.equal(parsed.table.rows[1].cells.c3,undefined)
  assert.equal(parsed.table.rows[2].cells.c4,'w')
  assert.equal(writeDelimited(parsed.table,parsed),source)
  parsed.table.rows[0].cells.c1='0004'
  assert.equal(writeDelimited(parsed.table,parsed),source.replace('001','0004'))
  assert.throws(()=>readDelimited('id,name\n1,"open',','),/第 2 行/)
  const tsv=readDelimited('001\t"a\tb"\t\n','\t',false)
  assert.equal(tsv.table.rows[0].cells.c1,'001')
  assert.equal(tsv.table.rows[0].cells.c3,'')
  assert.equal(writeDelimited(tsv.table,tsv),'001\t"a\tb"\t\n')
})

test('T05 safe export includes headings, previews differences and never alters source',()=>{
  const csv='=x,标题\n  @link,0002\n-9,+7\n'
  const {table}=readDelimited(csv,',')
  const safe=exportDelimited(table,'\t',true)
  assert.equal(safe.differences.length,4)
  assert.equal(safe.text,"'=x\t标题\n'  @link\t0002\n'-9\t'+7\n")
  assert.equal(exportDelimited(table,',',false).text,csv)
})
