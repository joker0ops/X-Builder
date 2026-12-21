import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { promisify } from 'node:util'
import { digest } from '../../packages/access/src/files'
import type { ProjectView } from '../../packages/project/src/types'
import { Handoffs, type Draft, type HandoffView, type Report } from '../../packages/handoff/src'
import { assess, labels, parseReport, type ReportView } from '../../packages/handoff/src/evidence'

type Task = NonNullable<HandoffView['current']>
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^GIT_/i.test(name)))
Object.assign(env, {
  GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null', GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
  GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
})
const exec = promisify(execFile)
const git = async (root: string, ...args: string[]) =>
  (await exec('git', ['-C', root, ...args], { windowsHide: true, env })).stdout.trimEnd()
const unit = { id: 'unit', cases: ['STOCK-1'], assertions: ['锁定量增加 1'], exempt: '' }
function draft(): Draft {
  return {
    title: '锁定库存', docs: [{ id: 'rule', anchor: '最后一件' }, { id: 'data', anchor: '/count' }],
    decisions: '下单时锁定，失败回滚。', coverage: '以一件库存模拟并发，超时保持原请求键。', pending: [],
    unrelated: ['取消和支付同时发生的胜者仍未决定'], allow: ['src', 'tests'], deny: ['src/payment'], config: 'order-1',
    checks: Object.keys(labels).map(id => id === 'unit' ? unit : { id, cases: [], assertions: [], exempt: '本次仅验证库存函数' }),
  }
}

async function fixture(t: TestContext, repo = true) {
  const parent = await realpath(tmpdir())
  const dir = await mkdtemp(join(parent, 'xb-handoff-'))
  t.after(async () => {
    assert.equal(dirname(dir), parent)
    assert.match(basename(dir), /^xb-handoff-\w+$/)
    await rm(dir, { recursive: true, force: true, maxRetries: 4 })
  })
  const root = join(dir, '原项目'), tree = join(dir, '开发工作树'), storage = join(dir, '本机记录')
  await mkdir(join(root, 'src'), { recursive: true })
  await mkdir(join(root, 'tests'))
  await writeFile(join(root, 'src/stock.ts'), 'let stock = 1\n')
  await writeFile(join(root, 'tests/stock.ts'), 'assert(locked === 1)\n')
  if (repo) {
    await git(root, 'init', '-b', 'main')
    await git(root, 'add', 'src', 'tests')
    await git(root, 'commit', '-m', 'base')
    await git(root, 'worktree', 'add', '-b', 'feature/stock', tree)
    await writeFile(join(root, 'src/stock.ts'), 'staged\n')
    await git(root, 'add', 'src/stock.ts')
    await writeFile(join(root, 'src/stock.ts'), '用户未保存到暂存区的内容\n')
  }
  const docs = [
    { id: 'rule', path: '规则.md', kind: 'md', hash: '' },
    { id: 'data', path: '数据.json', kind: 'json', hash: '' },
  ]
  await mkdir(join(root, '.xbuilder'))
  await writeFile(join(root, '.xbuilder/project.json'), JSON.stringify({ projectId: 'fixture', version: 1 }))
  await writeFile(join(root, '.xbuilder/registry.json'), JSON.stringify({ docs, version: 1 }))
  await writeFile(join(root, '.xbuilder/links.json'), JSON.stringify({ links: [], version: 1 }))
  await writeFile(join(root, '.xbuilder/.readignore'), '# approved\n')
  await writeFile(join(root, '规则.md'), '最后一件只允许锁定一次。[商品](数据.json#/count)\n')
  await writeFile(join(root, '数据.json'), '{"count":1}')
  const project: ProjectView = {
    name: '原项目', root, docs, projectId: 'fixture', version: 1, terms: [], edges: [], issues: [],
    folders: [], revision: 1, context: '', tracked: [], permitted: docs.map(d => d.id),
  }
  const service = new Handoffs(project, storage)
  async function create(input = draft()) {
    if (repo && !service.view().workspace) await service.run('handoff.workspace', {}, [tree])
    const preview = (await service.run('handoff.preview', { draft: input })).preview!
    const view = await service.run('handoff.create', { previewId: preview.previewId })
    return view.current!
  }
  async function candidate(path = 'src/stock.ts', body = 'let stock = 1\nstock -= 1\n') {
    await writeFile(join(tree, path), body)
    await git(tree, 'add', path)
    await git(tree, 'commit', '-m', 'candidate')
    return (await service.refresh()).current!
  }
  return { dir, root, tree, storage, service, create, candidate, project }
}

const evidence = 'STOCK-1 · 锁定量增加 1\n'
function report(t: Task): Report {
  return {
    handoffId: t.handoffId, specHash: t.specHash, candidateCommit: t.candidate!.commit,
    config: t.draft.config, environment: 'fixture', evidence: [{ name: 'result.txt', sha256: digest(evidence) }],
    results: [{
      id: 'unit', status: 'passed', command: 'test-stock', startedAt: '2024-01-01T00:00:00Z',
      finishedAt: '2024-01-01T00:01:00Z', exitCode: 0, cases: unit.cases, assertions: unit.assertions, failure: '',
    }],
  }
}
const args = (t: Task) => ({ handoffId: t.handoffId, candidateHash: t.candidate!.hash, reportId: t.reports[0]?.reportId ?? '' })
const review = (t: Task) => ({ ...args(t), id: 'unit', finding: '符合', path: 'src/stock.ts', note: '核对并发结果和锁定量。' })

test('TC-A04 无基线、未选依赖及相关未决项只保留计划，不交给客户端', async t => {
  const { service, create } = await fixture(t, false)
  const d = draft()
  d.docs.pop()
  d.pending.push('支付与取消冲突')
  const task = await create(d)
  assert.deepEqual(task.missing, ['data'])
  assert.match(task.blockers.join(' '), /待决定/)
  assert.match(task.blockers.join(' '), /基础提交/)
  await assert.rejects(service.read(task.handoffId, ['rule', 'data']))
  await assert.rejects(service.run('handoff.preview', { draft: { ...d, allow: ['../越界'] } }))
})

test('TC-A04 隔离工作树、二次确认、依赖授权及暂存区原样保留', async t => {
  const { service, create, tree, root, storage, project } = await fixture(t)
  const index = join(root, '.git/index')
  const before = await readFile(index)
  await assert.rejects(service.run('handoff.workspace', {}, [root]))
  await service.run('handoff.workspace', {}, [tree])
  const { preview } = await service.run('handoff.preview', { draft: draft() })
  await writeFile(join(root, '数据.json'), '{"count":2}')
  await assert.rejects(service.run('handoff.create', { previewId: preview!.previewId }), /已变化/)
  await writeFile(join(tree, 'untracked.md'), 'untracked')
  const blocked = await create()
  assert.match(blocked.blockers.join(' '), /未跟踪/)
  await rm(join(tree, 'untracked.md'))
  const task = await create()
  assert.deepEqual(task.blockers, [])
  await assert.rejects(service.read(task.handoffId, ['rule']))
  const shared = await service.read(task.handoffId, ['rule', 'data'])
  assert.equal(shared.documents.length, 2)
  assert.equal(shared.links[0].target, '/count')
  assert.ok(!JSON.stringify(shared).includes('取消和支付'))
  assert.ok(!JSON.stringify(shared).includes('开发工作树'))
  const reopened = await new Handoffs(project, storage).refresh()
  assert.equal(reopened.current?.handoffId, task.handoffId)
  assert.deepEqual(await readFile(index), before)
  assert.match(await readFile(join(root, 'src/stock.ts'), 'utf8'), /用户/)
  await writeFile(join(root, '.xbuilder/.readignore'), '数据.json\n')
  await assert.rejects(service.read(task.handoffId, ['rule', 'data']))
})

test('TC-A05 缺报告、零用例、断言变化、跳过、失败、超时、未执行、自报和独立复验分开', () => {
  const r = report({ handoffId: 'h', specHash: 'a'.repeat(64), draft: draft(), candidate: { commit: 'f'.repeat(40) } } as Task)
  const view: ReportView = { ...r, origin: 'independent', reportHash: digest('fixture'), receivedAt: new Date().toISOString(),
    verified: ['result.txt'], stale: [], reportId: 'id' }
  assert.equal(assess(unit), '缺报告')
  assert.equal(assess(unit, { ...view, results: [] }), '缺报告')
  for (const [status, label] of Object.entries({ failed: '失败', timeout: '超时', skipped: '跳过', cancelled: '已取消', not_run: '未执行' })) {
    const checked = parseReport({ ...r, results: [{ ...r.results[0], status }] })
    assert.equal(assess(unit, { ...view, ...checked }), label)
  }
  for (const [fields, label] of [[{ cases: [] }, '零用例'], [{ assertions: ['锁定量大于零'] }, '断言缺失或已改变'],
    [{ command: '' }, '命令或执行时间无效']] as const) {
    const checked = parseReport({ ...r, results: [{ ...r.results[0], ...fields }] })
    assert.equal(assess(unit, { ...view, ...checked }), label)
  }
  assert.equal(assess(unit, { ...view, origin: 'self' }), '仅外部自报')
  assert.equal(assess(unit, { ...view, origin: 'file' }), '报告及证据已核对')
  assert.equal(assess(unit, view), '独立复验通过')
  assert.throws(() => parseReport({ ...r, origin: 'independent' }))
  assert.throws(() => parseReport({ ...r, evidence: [{ name: '../other', sha256: digest(evidence) }] }))
})

test('TC-A05/A10 交接 → 候选 → 外部报告 → 独立复验与人工观察 → 规格依赖变化', async t => {
  const { service, dir, create, candidate, root } = await fixture(t)
  const d = draft()
  d.checks = d.checks.map(c => c.id === 'manual' ? { ...unit, id: 'manual' } : c)
  const task = await create(d)
  assert.deepEqual(task.blockers, [])
  const built = await candidate()
  assert.match(built.candidate!.patch, /stock -= 1/)
  const data = report(built)
  await assert.rejects(service.report({ ...data, config: 'other' }, ['rule', 'data']))
  await assert.rejects(service.report(data, ['rule']))
  await service.report(data, ['rule', 'data'])
  const self = service.view().current!
  assert.equal(self.checks.find(c => c.id === 'unit')?.state, '仅外部自报')
  await assert.rejects(service.run('handoff.review', review(self)))
  const json = join(dir, 'report.json'), file = join(dir, 'result.txt')
  await writeFile(json, JSON.stringify(data))
  const imported = (await service.run('handoff.import', { ...args(self), independent: true }, [json])).current!
  assert.equal(imported.accepted, false)
  await writeFile(file, '伪造')
  await assert.rejects(service.run('handoff.evidence', args(imported), [file]))
  await writeFile(file, evidence)
  const verified = (await service.run('handoff.evidence', args(imported), [file])).current!
  assert.equal(verified.checks.find(c => c.id === 'unit')?.state, '独立复验通过')
  const checked = (await service.run('handoff.review', review(verified))).current!
  assert.equal(checked.accepted, false)
  const observed = (await service.run('handoff.review', { ...review(checked), id: 'manual' })).current!
  assert.equal(observed.accepted, true)
  await writeFile(file, 'changed')
  assert.equal((await service.refresh()).current?.accepted, false)
  await writeFile(file, evidence)
  await writeFile(join(root, '数据.json'), '{"count":3}')
  const stale = (await service.refresh()).current!
  assert.equal(stale.accepted, false)
  assert.match(stale.stale.join(' '), /关联文件/)
  assert.equal(stale.reports.length, 2)
  await assert.rejects(service.report(data, ['rule', 'data']))
})

test('TC-A06 重复扣减记录为实现偏差，删除断言、越界与旧报告不能通过', async t => {
  const { service, create, candidate, tree } = await fixture(t)
  const task = await create()
  const broken = await candidate('src/stock.ts', 'let stock = 1\nstock -= 1\nstock -= 1\n')
  const data = report(broken)
  data.results[0].status = 'failed'
  data.results[0].failure = 'tests/stock.ts:1 扣减两次'
  await service.report(data, ['rule', 'data'])
  const marked = await service.run('handoff.review', { ...review(service.view().current!), finding: '实现偏差', note: '修复重复扣减' })
  assert.equal(marked.current?.reviews[0].finding, '实现偏差')
  const missing = await candidate('tests/stock.ts', '// no assertions\n')
  assert.match(missing.candidate!.risks.join(' '), /删除断言/)
  assert.match(missing.reports[0].stale.join(' '), /候选提交/)
  await assert.rejects(service.report(data, ['rule', 'data']))
  await mkdir(join(tree, 'src/payment'))
  const outside = await candidate('src/payment/unrelated.ts', 'let paid = false\n')
  assert.deepEqual(outside.candidate!.forbidden, ['src/payment/unrelated.ts'])
  assert.equal(outside.candidate!.patch, '')
  assert.equal(outside.specHash, task.specHash)
  assert.equal(outside.accepted, false)
})
