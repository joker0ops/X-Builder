import { basename, dirname } from 'node:path'
import { containsSecret, digest, secureRead } from '../../access/src/files'
import { parseRules, validName } from '../../access/src/rules'
import { parseJson } from '../../json/src'

export type Check = { id: string, cases: string[], assertions: string[], exempt: string }
export type Draft = {
  title: string, docs: { id: string, anchor: string }[], decisions: string, coverage: string,
  pending: string[], unrelated: string[], allow: string[], deny: string[], config: string, checks: Check[],
}
export type Result = {
  id: string, status: 'passed' | 'failed' | 'timeout' | 'skipped' | 'cancelled' | 'not_run',
  command: string, startedAt: string, finishedAt: string, exitCode: number | null,
  cases: string[], assertions: string[], failure: string,
}
export type Report = {
  handoffId: string, candidateCommit: string, specHash: string, config: string, environment: string,
  results: Result[], evidence: { name: string, sha256: string }[],
}
export type Entry = Report & {
  reportId: string, receivedAt: string, reportHash: string, origin: 'self' | 'file' | 'independent',
}
export type Receipt = Entry & { paths: string[] }
export type ReportView = Entry & { verified: string[], stale: string[] }
export const labels = {
  build: '构建', unit: '单元', integration: '集成', static: '静态分析', security: '安全', manual: '人工观察',
}

function requireValid(condition: unknown): asserts condition {
  if (!condition) throw Error('字段、长度或格式无效，请核对交接和报告格式。')
}
function strict(value: object, keys: string[], optional: string[] = []) {
  requireValid(value && typeof value === 'object' && !Array.isArray(value) &&
    keys.every(k => Object.hasOwn(value, k)) && Object.keys(value).every(k => keys.includes(k) || optional.includes(k)))
}
export function text(v: unknown, empty = false): string {
  requireValid(typeof v === 'string' && (empty || v.trim()) && v.length <= 4096 && !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(v))
  return v
}
function strings(items: string[]) {
  requireValid(Array.isArray(items) && items.length <= 128 && new Set(items).size === items.length)
  items.forEach(item => text(item))
}
function safe(value: unknown) {
  const json = JSON.stringify(value)
  if (!json || Buffer.byteLength(json) > 256 * 1024 || containsSecret(json)) throw Error('内容可能包含凭据或超过 256 KiB，请脱敏或拆分。')
}

export function parseDraft(value: unknown): Draft {
  safe(value)
  const d = structuredClone(value as Draft)
  strict(d, ['title', 'docs', 'decisions', 'coverage', 'pending', 'unrelated', 'allow', 'deny', 'config', 'checks'])
  text(d.title)
  for (const s of [d.decisions, d.coverage, d.config]) text(s, true)
  for (const list of [d.pending, d.unrelated, d.allow, d.deny]) strings(list)
  requireValid(Array.isArray(d.docs) && d.docs.length > 0 && d.docs.length <= 64)
  strings(d.docs.map(doc => doc.id))
  for (const doc of d.docs) {
    strict(doc, ['id', 'anchor'])
    text(doc.anchor, true)
  }
  const permitted = parseRules('')
  if (d.allow.some(p => !permitted(p) || p.startsWith('.xbuilder/')) || d.deny.some(p => !validName(p))) {
    throw Error('请使用相对路径，不能包含通配符、绝对路径或上跳。敏感路径不能加入允许范围。')
  }
  requireValid(Array.isArray(d.checks) && d.checks.length === Object.keys(labels).length)
  strings(d.checks.map(c => c.id))
  for (const check of d.checks) {
    strict(check, ['id', 'cases', 'assertions', 'exempt'])
    requireValid(Object.hasOwn(labels, check.id))
    strings(check.cases)
    strings(check.assertions)
    text(check.exempt, true)
    requireValid(!check.exempt || !!check.exempt.trim() && !check.cases.length && !check.assertions.length)
  }
  return d
}

const sha = /^[a-f0-9]{64}$/
export function parseReport(value: unknown): Report {
  safe(value)
  const r = structuredClone(value as Report)
  strict(r, ['handoffId', 'candidateCommit', 'specHash', 'config', 'environment', 'results', 'evidence'],
    ['contractVersion', 'projectId', 'contextEpoch', 'requestId'])
  if ('contractVersion' in r) requireValid(r.contractVersion === 1)
  text(r.handoffId)
  text(r.config)
  text(r.environment)
  requireValid(sha.test(text(r.specHash)) && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(text(r.candidateCommit)))
  requireValid(Array.isArray(r.results) && r.results.length <= 5 && Array.isArray(r.evidence) && r.evidence.length <= 32)
  strings(r.results.map(x => x.id))
  for (const result of r.results) {
    strict(result, ['id', 'status', 'command', 'startedAt', 'finishedAt', 'exitCode', 'cases', 'assertions', 'failure'])
    requireValid(Object.hasOwn(labels, result.id) && result.id !== 'manual' &&
      ['passed', 'failed', 'timeout', 'skipped', 'cancelled', 'not_run'].includes(result.status))
    requireValid(result.exitCode === null || Number.isSafeInteger(result.exitCode))
    for (const s of [result.command, result.startedAt, result.finishedAt, result.failure]) text(s, true)
    strings(result.cases)
    strings(result.assertions)
  }
  strings(r.evidence.map(e => e.name))
  for (const e of r.evidence) {
    strict(e, ['name', 'sha256'])
    requireValid(validName(e.name) && !e.name.includes('/') && sha.test(text(e.sha256)))
  }
  const { handoffId, candidateCommit, specHash, config, environment, results, evidence } = r
  return { handoffId, candidateCommit, specHash, config, environment, results, evidence }
}

export async function readReport(path: string) {
  const { content, diskHash } = await secureRead(dirname(path), basename(path), undefined, 256 * 1024)
  if (parseJson(content).diagnostics.length) throw Error('请提供无重复字段的严格 JSON 报告。')
  return { report: parseReport(JSON.parse(content)), diskHash }
}

export async function verify(receipt: Receipt, reasons: string[]): Promise<ReportView> {
  const { paths, ...entry } = receipt
  const verified: string[] = []
  for (const path of paths) {
    const name = basename(path)
    const file = entry.evidence.find(e => e.name === name)
    if (!file || !file.sha256 || verified.includes(name)) continue
    const data = await secureRead(dirname(path), name).catch(() => null)
    if (data?.diskHash === file.sha256 && data.content.trim() && !containsSecret(data.content)) verified.push(name)
  }
  return { ...entry, verified, stale: [...new Set(reasons)] }
}

export const verdict = { passed: '自报通过', failed: '失败', timeout: '超时', skipped: '跳过', cancelled: '已取消', not_run: '未执行' }
const timestamp = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/

export function assess(check: Check, report?: ReportView) {
  if (check.exempt) return '不适用 · ' + check.exempt
  if (!report) return '缺报告'
  if (report.stale.length) return '已失效'
  const item = report.results.find(r => r.id === check.id)
  if (!item) return '缺报告'
  if (item.status !== 'passed') return verdict[item.status]
  if (item.exitCode !== 0 || item.failure.trim()) return '退出状态或失败摘要与通过声明不符'
  if (!item.cases.length) return '零用例'
  if (!check.cases.every(c => item.cases.includes(c))) return '缺少必检用例'
  if (!check.assertions.length || !check.assertions.every(a => item.assertions.includes(a))) return '断言缺失或已改变'
  if (!item.command.trim() || ![item.startedAt, item.finishedAt].every(t => timestamp.test(t) && Number.isFinite(Date.parse(t))) ||
      Date.parse(item.startedAt) > Date.parse(item.finishedAt) || Date.parse(item.finishedAt) > Date.parse(report.receivedAt)) {
    return '命令或执行时间无效'
  }
  if (report.origin === 'self') return '仅外部自报'
  if (!report.evidence.length || report.verified.length !== report.evidence.length) return '证据缺失或摘要不符'
  return report.origin === 'independent' ? '独立复验通过' : '报告及证据已核对'
}

export const hash = (value: unknown) => digest(JSON.stringify(value))
