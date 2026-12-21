// Local companion for docs/r3-guide.md. Generate one reviewable proposal
// for the delivery fixture. No application connection or project access.
import { createHash, randomUUID } from 'node:crypto'
import { lstat, readFile, writeFile } from 'node:fs/promises'

async function generate(input, output) {
  if (process.argv.length !== 4 || !input?.endsWith('.xbcontext.json') || !output?.endsWith('.xbproposal.json'))
    throw Error('用法　node scripts/example-proposal.mjs 示例.xbcontext.json 建议.xbproposal.json')
  const file = await lstat(input)
  if (!file.isFile() || file.size > 8 * 1024 * 1024) throw Error('请选择不超过 8 MiB 的普通交换文件。')
  const bytes = await readFile(input)
  let ctx
  try { ctx = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)) }
  catch { throw Error('请使用应用导出的 UTF-8 JSON 文件。') }
  const { contractVersion, exchangeId, projectId, contextEpoch, documents, allowedOps } = ctx ?? {}
  if (contractVersion !== 1 || !exchangeId || !projectId || !Number.isSafeInteger(contextEpoch) ||
      !(Date.parse(ctx.expiresAt) > Date.now())) throw Error('交换文件不完整或已过期，请重新导出。')
  const d = Array.isArray(documents) && documents.length === 1 && documents[0]
  if (!d?.docId || !/^[a-f0-9]{64}$/.test(d.diskHash) || d.anchor?.pageId !== 'delivery' ||
      d.anchor.nodeId !== 'stock' || d.content?.text !== '库存充足？' ||
      !Array.isArray(allowedOps) || allowedOps.length !== 1 || allowedOps[0] !== 'diagram.setText')
    throw Error('请只选择交付流程中的“库存充足？”节点，并且仅允许“改文字”。')
  const operation = {
    group: '库存判断', op: 'diagram.setText', target: { pageId: 'delivery', nodeId: 'stock' },
    expect: { text: d.content.text }, args: { text: '可售库存 ≥ 本次购买数量？' }
  }
  const proposal = {
    contractVersion, requestId: randomUUID(), projectId, contextEpoch, reason: '写明库存比较的两个操作数',
    documents: [{ docId: d.docId, diskHash: d.diskHash, operations: [operation] }]
  }
  const contextHash = createHash('sha256').update(bytes).digest('hex')
  await writeFile(output, JSON.stringify({contractVersion,exchangeId,contextHash,proposal},null,2)+'\n',
    { flag:'wx', mode:0o600 })
  console.log('已生成待审提案。在“智能体协作”中选择“导入提案”。')
}

generate(process.argv[2],process.argv[3]).catch(error => {
  console.error(error.code === 'EEXIST' ? '目标文件已存在，请换用新文件名。' : error.message)
  process.exitCode = 1
})
