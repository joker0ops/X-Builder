import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { release, tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { _electron as electron } from 'playwright-core'

const executablePath = process.env.XB_TEST_APP || [
  'win-unpacked/X-Builder.exe', 'linux-unpacked/x-builder',
  ...['mac-arm64', 'mac', 'mac-universal'].map(x => x + '/X-Builder.app/Contents/MacOS/X-Builder'),
].map(x => resolve('release', x)).find(existsSync)
assert(executablePath && existsSync(executablePath), 'Pack the desktop app before running this test')
const parent = await realpath(tmpdir())
const root = await mkdtemp(join(parent, 'xb-r3-handoff-'))
const project = join(root, '订单项目'), tree = join(root, 'implementation'), profile = join(root, 'profile')
const spec = join(project, '库存规则.md'), implementation = 'src/stock.mjs'
const stock = join(project, implementation)
const source = '# 提交订单\n\n最后一件库存只能扣减一次。\n\n支付与取消同时到达的处理顺序待定。\n'
const assertion = '库存 1，购买 1 件后剩余 0'
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  !/^(ELECTRON_RUN_AS_NODE|NODE_OPTIONS|NODE_PATH|GITHUB_TOKEN|GIT_.*|FORCE_COLOR)$/i.test(key)))
Object.assign(env, {
  GIT_CONFIG_GLOBAL: join(root, 'empty-git-config'), GIT_CONFIG_NOSYSTEM: '1',
  GIT_ALLOW_PROTOCOL: '', GIT_TERMINAL_PROMPT: '0', NO_COLOR: '1',
  GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
  GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
})
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const exec = promisify(execFile)
const when = () => new Date().toISOString()
const report = {
  date: when(), os: process.platform, release: release(), arch: process.arch, node: process.version,
  scope: 'Disposable fixture. Scripted user decisions, OS dialogs and external developer. A separate Node process runs the assertions. No human or third-party certification.',
  checks: [], screenshots: [], runs: [], errors: [],
}
const pass = message => { report.checks.push(message); console.log('PASS', message) }
const git = async (cwd, ...args) => {
  assert([tree, project].includes(cwd) && dirname(cwd) === root)
  return (await exec('git', ['-C', cwd, ...args], { env, windowsHide: true, timeout: 15000 })).stdout.trim()
}
let app, page
const form = () => page.locator('.handoff')
const field = name => form().getByLabel(name, { exact: true })
const button = name => form().getByRole('button', { name, exact: true })
const pick = files => app.evaluate((_, files) => { globalThis.nextHandoffPick = files }, files)
const state = () => page.evaluate(async () => (await window.desktop.agent('view')).value.project.handoff.current)
async function buttonAction(name) {
  await button(name).click()
  await page.locator('.handoff:not([disabled])').waitFor()
  const errors = await form().getByRole('alert').allTextContents()
  assert.deepEqual(errors, [], 'Unexpected error in ' + name + ': ' + errors.join(' '))
}
async function shot(name, target) {
  const path = 'reports/r3-handoff-' + name + '.png'
  await page.bringToFront()
  await target.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await page.screenshot({ path, scale: 'css', animations: 'disabled',
    mask: [page.locator('header .path'), page.locator('dt').filter({hasText:'独立工作树'}).locator('+ dd')], maskColor:'#e6ecf4' })
  report.screenshots.push(path)
}

async function prepare() {
  await mkdir(join(project, 'src'), { recursive: true })
  await writeFile(spec, source)
  await writeFile(stock, 'export const reserve = (stock, count) => stock\n')
  await git(project, 'init', '-b', 'main')
  await git(project, 'add', '--', implementation, basename(spec))
  await git(project, 'commit', '-m', 'Fixture baseline')
  report.base = await git(project, 'rev-parse', 'HEAD')
  await git(project, 'worktree', 'add', '-b', 'feature/reserve', tree)
  await writeFile(stock, 'unrelated staged content\n')
  await git(project, 'add', '--', implementation)
  await writeFile(stock, 'unrelated work in progress\n')
  report.before = await original()
  // This verifier is authored by the test and lives outside both repositories.
  await writeFile(join(root, 'verify.mjs'), [
    "import assert from 'node:assert/strict'",
    "import { test } from 'node:test'",
    "import { reserve } from './implementation/src/stock.mjs'",
    "test('STOCK-1', () => assert.equal(reserve(1, 1), 0))",
  ].join('\n') + '\n')
  app = await electron.launch({ executablePath, args: ['--user-data-dir=' + profile], cwd: root,
    env, chromiumSandbox: true, timeout: 30000 })
  page = await app.firstWindow({ timeout: 20000 })
  page.setDefaultTimeout(30000)
  page.on('pageerror', e => report.errors.push(e.message))
  page.on('request', r => { if (/^https?:/.test(r.url())) report.errors.push(r.url()) })
  page.on('dialog', async d => { report.errors.push(d.type()); await d.dismiss() })
  const info = await app.evaluate(({ app, dialog, powerSaveBlocker }, project) => {
    globalThis.handoffDisplay = powerSaveBlocker.start('prevent-display-sleep')
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: project })
    dialog.showMessageBox = async () => ({ response: 1 })
    dialog.showOpenDialog = async () => {
      const filePaths = globalThis.nextHandoffPick ?? []
      globalThis.nextHandoffPick = []
      return { canceled: !filePaths.length, filePaths }
    }
    return { packaged: app.isPackaged, profile: app.getPath('userData'), version: app.getVersion(),
      source: app.getAppPath(), electron: process.versions.electron }
  }, project)
  assert(info.packaged)
  assert.equal(resolve(info.profile), profile)
  Object.assign(report, { version: info.version, electron: info.electron, appAsarSHA256: sha(await readFile(info.source)) })
  await page.getByTestId('project-new').click()
  const panel = page.getByTestId('project-panel')
  await panel.waitFor()
  await pick([spec])
  assert(await panel.evaluate(el => window.desktop.project({ action: 'register',
    revision: Number(el.dataset.revision), projectId: el.dataset.projectId })))
  await panel.locator('button[title="库存规则.md"]').waitFor()
  await page.getByTestId('agent-open').click()
  await page.locator('[data-ai=handoff]').click()
  await form().waitFor()
}
async function original() {
  return { stock: sha(await readFile(stock)), index: sha(await readFile(join(project, '.git/index'))), spec: sha(await readFile(spec)) }
}

async function handoff() {
  await field('开发任务').fill('提交订单时只扣减一次库存')
  await form().getByRole('checkbox', { name: '库存规则.md' }).check()
  await field('库存规则.md 锚点').fill('最后一件')
  await field('已确认的决定').fill('用户购买最后一件时仅扣减一次，失败时恢复可售量。')
  await field('适用边界与不适用原因').fill('仅检查数量边界。本次为独立的纯函数，支付及并发事务另行验收。')
  await field('阻断本次开发的未决项').fill('支付与取消同时到达的处理顺序')
  await field('允许路径').fill('src')
  await field('禁止路径').fill('src/payment')
  await field('测试配置').fill('stock-1')
  await field('单元用例').fill('STOCK-1')
  await field('单元断言').fill(assertion)
  for (const label of ['构建', '集成', '静态分析', '安全', '人工观察']) {
    await field(label + '不适用原因').fill('范围仅含纯函数单测')
  }
  await pick([tree])
  await buttonAction('选择独立工作树')
  await buttonAction('预览交接')
  await button('仅保存计划').waitFor()
  assert.match(await form().innerText(), /待决定.*支付与取消/)
  await buttonAction('仅保存计划')
  assert.equal((await state()).blockers.length, 1)
  pass('TC-A10 related payment/cancellation conflict leaves a plan only')
  await button('按此记录重新交接').click()
  await field('阻断本次开发的未决项').fill('')
  await field('与本次无关的未决项').fill('支付与取消同时到达的处理顺序')
  await buttonAction('预览交接')
  await buttonAction('确认以上版本与决定，创建交接')
  const task = await state()
  assert.equal(task.base.head, report.base)
  assert.equal(task.documents[0].diskHash, sha(source))
  assert.equal(task.documents[0].start, source.indexOf('最后一件'))
  assert.deepEqual(task.blockers, [])
  assert.equal(task.candidate.commit, report.base)
  assert.equal(task.accepted, false)
  Object.assign(report, { handoffId: task.handoffId, specHash: task.specHash })
  pass('TC-A04 saved anchor and separate branch start at the same commit while original changes remain staged and unstaged')
}

async function checkCandidate(broken) {
  // Keep both runs separately so changing the commit invalidates the earlier evidence.
  const run = broken ? 'deviation' : 'review'
  const evidence = join(root, run + '-output.txt'), json = join(root, run + '-report.json')
  const code = 'export const reserve = (stock, count) => stock - count' + (broken ? ' - count' : '') + '\n'
  await writeFile(join(tree, implementation), code)
  await git(tree, 'add', '--', implementation)
  await git(tree, 'commit', '-m', broken ? 'Fixture: double deduction' : 'Fixture: deduct exactly once')
  const candidateCommit = await git(tree, 'rev-parse', 'HEAD')
  const startedAt = when()
  const command = ['--test', '--test-reporter=tap', 'verify.mjs']
  let output, exitCode = 0
  try {
    output = (await exec(process.execPath, command, { cwd: root, env, windowsHide: true, timeout: 15000 })).stdout
  } catch (e) {
    output = e.stdout
    exitCode = e.code
  }
  const finishedAt = when()
  assert.equal(exitCode, broken ? 1 : 0)
  assert.match(output, broken ? /not ok 1 - STOCK-1/ : /ok 1 - STOCK-1/)
  // Redact the temporary directory before hashing the exact evidence supplied to the app.
  for (const prefix of [root.replaceAll('\\','\\\\'),root.replaceAll('\\','/'),root])
    output = output.replaceAll(prefix, '<fixture>')
  report.redacted = ['temporary fixture directory in TAP diagnostics']
  const data = {
    handoffId: report.handoffId, specHash: report.specHash, candidateCommit, config: 'stock-1',
    environment: process.platform + ' ' + process.arch + ' / Node ' + process.version,
    results: [{ id: 'unit', status: broken ? 'failed' : 'passed', command: 'node ' + command.join(' '),
      startedAt, finishedAt, exitCode, cases: ['STOCK-1'], assertions: [assertion],
      failure: broken ? 'verify.mjs:4 · 预期 0，实际 -1' : '' }],
    evidence: [{ name: basename(evidence), sha256: sha(output) }],
  }
  await writeFile(evidence, output)
  await writeFile(json, JSON.stringify(data))
  report.runs.push({ implementation: code, data, output, reportHash: sha(await readFile(json)) })
  await buttonAction('刷新版本与证据')
  const current = await state()
  assert.equal(current.candidate.commit, candidateCommit)
  assert.match(current.candidate.patch, /stock - count/)
  if (!broken) {
    assert.deepEqual(current.reports[0].verified, ['deviation-output.txt'])
    assert.match(current.reports[0].stale.join(' '), /候选提交/)
    assert.equal(current.checks.find(c => c.id === 'unit').state, '缺报告')
  }
  await pick([json])
  await field('我已核实这是独立于开发者的复验报告').check()
  await buttonAction('选择 JSON 报告')
  assert.equal((await state()).accepted, false)
  await pick([evidence])
  await buttonAction('选择全部证据原件')
  const result = await state()
  assert.equal(result.accepted, false, 'Verified evidence alone must not replace the review')
  assert.equal(result.reports[0].reportHash, sha(await readFile(json)))
  assert.deepEqual(result.reports[0].verified, [basename(evidence)])
  assert.equal(result.checks.find(c => c.id === 'unit').state, broken ? '失败' : '独立复验通过')
  await form().getByRole('combobox', { name: '关联变更', exact: true }).selectOption(implementation)
  await form().getByRole('combobox', { name: '审查结论', exact: true }).selectOption(broken ? '实现偏差' : '符合')
  await field('所见事实与后续处理').fill(broken ? '重复扣减，预期余量 0，实际 -1。修复实现，保留断言。' : '核对提交差异与 STOCK-1 的原始输出，余量为 0。')
  await buttonAction('保存审查记录')
  const reviewed = await state()
  assert.equal(reviewed.accepted, !broken)
  assert.equal(reviewed.checks.find(c => c.id === 'unit').review.finding, broken ? '实现偏差' : '符合')
  await shot(run, form().getByRole('heading', { name: '逐项核验' }))
  pass(broken ? 'TC-A06 real failing assertion and implementation deviation cannot pass' :
    'TC-A05 corrected commit invalidates prior evidence and passes independent fixture rerun plus scripted review')
}

async function invalidate() {
  assert.deepEqual(await original(), report.before)
  report.after = await original()
  const changed = source.replace('扣减一次', '锁定一次')
  await writeFile(spec, changed)
  await buttonAction('刷新版本与证据')
  const task = await state()
  assert.equal(task.accepted, false)
  assert.equal(task.reports.length, 2)
  assert(task.reports.every(r => r.stale.some(s => s.includes('规格'))))
  await form().locator('summary').filter({ hasText: '库存规则.md' }).click()
  await button('定位原文件').click()
  await page.getByTestId('agent-panel').waitFor({ state: 'hidden' })
  await page.waitForFunction(({ start, path }) => {
    const active = document.querySelector('[role=tab][aria-selected=true]')
    const editor = document.querySelector('textarea[data-testid=content]')
    return active?.title === path && editor?.selectionStart === start && editor.selectionEnd === start + 4
  }, { path: spec, start: source.indexOf('最后一件') })
  pass('TC-A10 changing the saved spec makes both reports historical and source navigation returns to the original anchor')
}

await mkdir('reports', { recursive: true })
try {
  await prepare()
  await handoff()
  await checkCandidate(true)
  await checkCandidate(false)
  await invalidate()
  assert.deepEqual(report.errors, [])
  report.result = 'passed'
} catch (e) {
  report.result = 'failed'
  report.errors.push(String(e.stack || e))
  console.error(e)
  if (page && !page.isClosed()) {
    await page.screenshot({ path: 'reports/r3-handoff-failed.png', scale: 'css', timeout: 3000 }).catch(() => {})
  }
  process.exitCode = 1
} finally {
  await writeFile('reports/r3-handoff-' + process.platform + '.json', JSON.stringify(report, null, 2) + '\n')
  if (app) {
    await app.evaluate(({powerSaveBlocker})=>{
      if(globalThis.handoffDisplay!==undefined)powerSaveBlocker.stop(globalThis.handoffDisplay)
    }).catch(()=>{})
    await app.close()
  }
  if (dirname(root) === parent && /^xb-r3-handoff-\w+$/.test(basename(root))) {
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
  }
}
