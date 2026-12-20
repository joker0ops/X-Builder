import test from 'node:test'
import assert from 'node:assert/strict'
import { formatJson,parseJson } from '../../packages/json/src'
import { localSchema,validateSchema } from '../../packages/json/src/schema'

test('TC-J05 diagnostics retain field spans and point to the containing object on a missing key',()=>{
  const source='// 🌐\n{"订单":[{"数量":"三","状态":"未知","金额":9007199254740993}]}'
  const doc=parseJson(source,true)
  const schema=localSchema('{"properties":{"订单":{"items":{"required":["编号"],"properties":'+
    '{"数量":{"type":"integer"},"状态":{"enum":["已付","发货"]},"金额":{"maximum":9007199254740992}}}}}}')
  const {diagnostics,notice}=validateSchema(doc,schema)
  assert.equal(notice,'')
  assert.deepEqual(diagnostics.map(d=>source.slice(d.start,d.end)),[
    '{"数量":"三","状态":"未知","金额":9007199254740993}','"三"','"未知"','9007199254740993'])
  assert.deepEqual(diagnostics.map(d=>d.line),[2,2,2,2])
  assert.match(diagnostics[0].message,/必填.*编号/)
  assert.match(diagnostics[1].message,/类型/)
  assert.match(diagnostics[2].message,/枚举/)
  assert.match(diagnostics[3].message,/最大值/)
  assert.ok(formatJson(doc,false)?.includes('9007199254740993'))
  assert.match(validateSchema(parseJson('{"a":'),schema).notice,/语法问题/)
})

test('TC-J05 disable invalid, unsupported and external schemas without masking syntax or doing I/O',()=>{
  for (const raw of ['{','null','{"type":"money"}','{"type":"number","type":"string"}','{"type":[]}',
    '{"required":"a"}','{"enum":[]}','{"enum":[10,1e1]}','{"minimum":"x"}','{"minItems":1.2}',
    '{"$schema":"https://example.invalid/schema"}','{"anyOf":[{}]}','{"properties":{"a":{"$ref":"file:///private"}}}',
    '{"items":{"$ref":"https://example.invalid/schema"}}']) {
    const schema=localSchema(raw)
    assert.ok(schema.error,raw)
    assert.ok(validateSchema(parseJson('{}'),schema).notice)
  }
})

test('TC-J05 exact comparisons, integer exponents, Unicode length, structured enum, JSONC and prototype keys',()=>{
  const check=(value:string,schema:string)=>validateSchema(parseJson(value,true),localSchema(schema)).diagnostics.length
  assert.equal(check('1.00e10','{"type":"integer","minimum":10000000000}'),0)
  assert.equal(check('-1.2e-3000','{"type":"integer","minimum":-1.1e-3000}'),2)
  assert.equal(check('0.000','{"type":"integer","exclusiveMaximum":0}'),1)
  assert.equal(check('{"b":[10],"a":"🍎"}','{"enum":[{"a":"🍎","b":[1.0e1]}]}'),0)
  assert.equal(check('["🍎",null]','{"items":{"type":["null","string"],"maxLength":1},"minItems":3}'),1)
  assert.equal(check('{"__proto__":1,"other":2}','{"properties":{"__proto__":{"type":"integer"}},"additionalProperties":false}'),1)
  assert.equal(check('false','false'),1)
})
