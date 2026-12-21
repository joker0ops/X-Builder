import { createHash } from 'node:crypto'
import { parseRules } from '../../access/src/rules'

export type Anchor = Record<string, unknown>
export type Operation = { op: string, group: string, target: Anchor, args: Anchor, expect?: Anchor }
export type Change = { label: string, start: number, end: number, before: string, after: string, anchor: Anchor }
type Code = 'INVALID_OPERATION' | 'AMBIGUOUS_TARGET' | 'BASE_CHANGED' | 'BROKEN_REFERENCE' | 'DENIED' | 'LIMIT_EXCEEDED'

class ProposalError extends Error {
  constructor(readonly code: Code, message: string) { super(message) }
}

export function check(condition: unknown, code: Code = 'INVALID_OPERATION',
                      message = '请检查操作名、目标和参数字段。'): asserts condition {
  if (!condition) throw new ProposalError(code, message)
}
export function current(condition: unknown): asserts condition {
  check(condition, 'BASE_CHANGED', '目标或原值已变化，请重新读取并比较。')
}
export function permitted(condition: unknown): asserts condition {
  check(condition, 'DENIED', '操作超出授权范围或对象已锁定。')
}
export function parseSource<T>(parse: () => T): T {
  try { return parse() }
  catch (err) {
    if (err instanceof ProposalError) throw err
    throw new ProposalError('INVALID_OPERATION', '无法解析目标文档，请先检查格式。')
  }
}

export function record(value: unknown): asserts value is Anchor {
  check(value && typeof value === 'object' && !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null))
  check(Reflect.ownKeys(value).every(k => typeof k === 'string' && Object.prototype.propertyIsEnumerable.call(value, k)
    && Object.hasOwn(Object.getOwnPropertyDescriptor(value, k)!, 'value')))
}
export function fields(value: unknown, ...keys: string[]): asserts value is Anchor {
  record(value)
  check(Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k)),
    'INVALID_OPERATION', '请核对字段（' + (keys.join('、') || '空对象') + '）。')
}
export function string(value: unknown) {
  check(typeof value === 'string' && value.isWellFormed() && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value))
  return value
}
export function id(value: unknown) {
  const key = string(value)
  check(key.trim() && key.length <= 256 && !/[\r\n\t]/.test(key))
  return key
}
const allowed = parseRules('')
export function documentPath(value: unknown) {
  const path = string(value).replace(/^\.\//, '')
  check(allowed(path) && !/[%#]/.test(path) && /\.(?:md|markdown|mdown|jsonc?|xdiagram|xtable|csv|tsv)$/i.test(path),
    'BROKEN_REFERENCE', '需要项目内文档的相对路径。')
  return path
}
export const hash = (s: string) => createHash('sha256').update(s).digest('hex')

// Preview and commit must assign identical IDs, even if a different group is omitted.
export function allocate(source: string) {
  const base = hash(source)
  const counts = new Map<string, number>()
  return (op: Operation) => {
    const key = JSON.stringify([op.group, op.op, op.target, op.args])
    const n = counts.get(key) ?? 0
    counts.set(key, n + 1)
    return 'xb-' + hash(base + ':' + n + ':' + key).slice(0, 32)
  }
}

export class Edits {
  private readonly changes: Change[] = []
  constructor(readonly source: string) {}
  edit(label: string, start: number, end: number, after: string, anchor: Anchor) {
    const before = this.source.slice(start, end)
    check(before !== after, 'INVALID_OPERATION', '操作没有改变目标值。')
    this.changes.push({ label, start, end, before, after, anchor: { ...anchor } })
  }
  finish() {
    const changes = this.changes.sort((a, b) => a.start - b.start || a.end - b.end)
    let offset = 0, text = ''
    for (const { start, end, after } of changes) {
      check(start >= offset, 'AMBIGUOUS_TARGET', '多个操作覆盖同一范围，请拆分提案。')
      text += this.source.slice(offset, start) + after
      offset = end
    }
    text += this.source.slice(offset)
    check(text !== this.source, 'INVALID_OPERATION', '提案没有有效变化。')
    check(Buffer.byteLength(text) <= 8 * 1024 * 1024, 'LIMIT_EXCEEDED', '结果超过 8 MiB，请缩小范围。')
    return { text, changes }
  }
}
