import {anchors} from '../../proposal/src'
import {check,type Context} from './grants'

const line=(s:string)=>s.trim().replace(/[|\r\n]/g,' ').replace(/[<>]/g,'')
export function requirements(input:Record<string,unknown>){
  const field=(key:string)=>{
    const v=input[key]??''
    check(typeof v==='string'&&v.length<=4000)
    return String(v).trim()
  }
  const original=field('original')
  check(original,'INVALID_OPERATION','请填写需求原话。')
  const role=field('role')||'待确认角色',condition=field('condition')||'待确认前提'
  const action=field('step')||'待确认动作',result=field('result')||'待确认结果'
  const repeat=field('repeat'),failure=field('failure')
  return ['# 需求草稿','','## 用户原话','',...original.split(/\r?\n/).map(s=>'> '+s),'',
    '## 期望行为','',line(role)+'在'+line(condition)+'时'+line(action)+'，系统应呈现'+line(result)+'。','',
    '| 条件 | 预期观察 | 依据 |','| --- | --- | --- |',
    '| 正常请求 | '+line(result)+' | '+(field('result')?'本次输入':'待确认')+' |',
    '| 重复提交 | '+line(repeat||'待确认')+' | '+(repeat?'本次输入':'待确认')+' |',
    '| 中途失败 | '+line(failure||'待确认')+' | '+(failure?'本次输入':'待确认')+' |','',
    '## 验收场景（计划，尚未执行）','','~~~gherkin','场景: 正常请求','  假如 '+line(role)+'处于'+line(condition),
    '  当 '+line(action),'  那么 '+line(result),'','场景: 重复提交','  当 同一意图被重复提交',
    '  那么 '+line(repeat||'待确认是否复用结果、拒绝或再次执行'),'','场景: 中途失败','  当 操作中断',
    '  那么 '+line(failure||'待确认需恢复或保留的状态'),'~~~','','## 待决定与影响','',
    ...(!repeat?['- 重复提交策略会影响幂等、重试和副作用次数。需确认请求键与有效期。']:[]),
    ...(!failure?['- 需确认失败后的状态与补偿方式。相关恢复场景暂缓实施。']:[]),
    '- 核对边界、并发、超时、权限及隐私，补充适用的反例。','',
    '图表、实现、验证和部署均未执行。',''].join('\n')
}
// Document strings are data. Keep headings, URLs and other markup inert in the draft.
const inline=(v:unknown)=>'`'+line(String(v)).replaceAll('`','ˋ').slice(0,150)+'`'
export function observations(context:Context){
  const keys=new Map<string,Set<string>>()
  const facts=context.documents.map((d,i)=>{
    const raw=typeof d.content==='string'?d.content:JSON.stringify(d.content)
    const scope=Object.keys(d.anchor).length?inline(JSON.stringify(d.anchor)):'完整文档'
    const label='文档 '+(i+1)
    const lines=['### '+label+' · '+inline(d.kind),'','- 标识 '+inline(d.docId)+'，范围 '+scope,
      '- 磁盘 SHA-256 '+inline(d.diskHash),'- 本次可见 '+Buffer.byteLength(raw)+' 字节']
    if(typeof d.content!=='string'){
      const part=d.content as {text?:string,kind?:string,types?:Record<string,string>}
      if(part.kind)lines.push('- 节点 '+inline(part.kind)+'，文字 '+inline(part.text))
      if(part.types)lines.push('- 选中行的列类型 '+inline(JSON.stringify(part.types)))
    }else{
      const items=anchors(d.kind,raw)
      if(items.length)lines.push('- 可定位对象示例 '+items.slice(0,4).map(o=>inline(o.label)).join('、'))
      else lines.push('- 文本共 '+raw.split('\n').length+' 行，未提取到可定位对象。')
      if(d.kind==='json'&&!Object.keys(d.anchor).length){
        for(const {anchor} of items){
          const path=String(anchor.pointer)
          if(!/^\/[^/]+$/.test(path))continue
          const sources=keys.get(path)??new Set<string>()
          sources.add(label)
          keys.set(path,sources)
        }
      }
    }
    return lines.join('\n')
  })
  const shared=[...keys].filter(([,sources])=>sources.size>1).slice(0,8)
  return ['# 项目现状草稿','','## 已观察事实','',
    '仅静态核对本次选择的 '+facts.length+' 份已保存文档。未执行仓库指令。对象示例取前四项。','',facts.join('\n\n'),'',
    '## 推断与待核对的矛盾','',...(shared.length?shared.map(([name,docs])=>'- '+[...docs].join('、')+' 出现同名字段 '+inline(name)+'。请核对类型、单位与约束是否一致。'):
      ['未建立跨文档的语义对应关系。请逐项核对术语与业务规则。']),'',
    '## 未知与待验证','','未选择的文档、运行环境与实际测试结果不在本次范围内。',''].join('\n')
}
