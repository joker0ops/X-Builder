import test from 'node:test'
import assert from 'node:assert/strict'
import {
  checkDecision, decisionTable, dictionaryTable, encodeNative, isDecisionTable, parseNative,
} from '../../packages/table/src'
import { parse } from '../../packages/markdown/src'
import { markdownTable, nativeTable } from '../../packages/markdown/src/table'

test('TC-T06 templates are ordinary native tables and the dictionary starts empty',()=>{
  const table=parseNative(encodeNative(dictionaryTable()))
  assert.equal(table.rows.length,0)
  assert.equal(isDecisionTable(table),false)
  assert.deepEqual(table.columns.map(c=>c.id),['domain','name','aliases','type','unit','definition','example','field','source'])
  assert.equal(isDecisionTable(parseNative(encodeNative(decisionTable()))),true)
})

test('TC-T06 integer partitions give exact witnesses, with manual review for uncertain coverage',()=>{
  const table=decisionTable()
  assert.deepEqual(checkDecision(table),[])
  table.rows[0].cells.condition='<=60'
  const [issue]=checkDecision(table)
  assert.equal(issue.kind,'conflict')
  assert.equal(issue.witness,'60')
  assert.deepEqual(issue.rows,[1,2])
  table.rows[1].cells.condition='62..100'
  assert.equal(checkDecision(table)[0].kind,'gap')
  assert.equal(checkDecision(table)[0].witness,'61')
  table.rows[1].cells.condition='外部信用服务通过'
  assert.deepEqual(checkDecision(table).map(f=>f.kind),['review','review'])
  table.rows[0].cells.domain='-2..999999999999999999999'
  table.rows[0].cells.condition='<9007199254740993'
  table.rows[1].cells.condition='>9007199254740993'
  assert.equal(checkDecision(table)[0].witness,'9007199254740993')
})

test('TC-T06 finite enums, wildcard, conflicting domains and missing outputs',()=>{
  const table=decisionTable()
  table.rows[0].cells.domain='红,黄,绿'
  table.rows[0].cells.condition='红，黄'
  table.rows[1].cells.condition='黄'
  assert.deepEqual(checkDecision(table).map(f=>[f.kind,f.witness]),[['conflict','黄'],['gap','绿']])
  table.rows[1].cells.condition='*'
  assert.deepEqual(checkDecision(table).map(f=>f.witness),['红','黄'])
  table.rows[1].cells.domain='绿'
  assert.equal(checkDecision(table)[0].kind,'review')
  table.rows[1].cells.domain=''
  table.rows[1].cells.output=''
  assert.match(checkDecision(table)[0].detail,/输出/)
})

test('E02 Markdown table exchange preserves literal values, disables links and never infers numbers',()=>{
  const table=decisionTable()
  const values=['00001','| a\\|b `*x*','  ![a](https://example.invalid)  ','<img onerror=alert(1)>','x\r\ny\n&\t&#10;','$x$']
  table.rows=table.rows.slice(0,1)
  table.columns.forEach((c,i)=>{table.rows[0].cells[c.id]=values[i]})
  const md=markdownTable(table)
  const block=parse(md)[0]
  assert.equal(block.kind,'table')
  assert.ok(block.fields.every(f=>f.runs.every(r=>!r.image && !r.link && !r.styles.length)))
  const converted=parseNative(encodeNative(nativeTable(block)))
  assert.deepEqual(converted.columns.map(c=>converted.rows[0].cells[c.id]),values)
  assert.ok(converted.columns.every(c=>c.type==='text'))
  assert.throws(()=>nativeTable(parse('plain')[0]))
  assert.throws(()=>markdownTable({...table,columns:[]}))
})
