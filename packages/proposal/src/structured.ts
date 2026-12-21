import { indexAt, parseJson, type JsonNode } from '../../json/src'
import { check, current, Edits, fields, hash, permitted, string, type Anchor, type Operation } from './common'

export function document(text: string, jsonc = false) {
  const doc = parseJson(text, jsonc)
  if (!doc.root) {
    check(!doc.diagnostics.some(d => d.message.startsWith('重复键')), 'AMBIGUOUS_TARGET',
      '文档存在重复键，不能执行结构操作。')
    check(false, 'INVALID_OPERATION', '请先修复 JSON 语法错误或缩小分析范围。')
  }
  return { ...doc, root: doc.root }
}

export function member(node: JsonNode, name: string) {
  const found = node.children.find(c => c.name === name)
  current(found)
  return found
}
function parts(pointer: string) {
  if (pointer === '') return []
  check(pointer.startsWith('/') && !/~(?![01])/.test(pointer), 'INVALID_OPERATION', '请使用 JSON Pointer。')
  return pointer.slice(1).split('/').map(k => k.replaceAll('~1', '/').replaceAll('~0', '~'))
}
export function resolve(root: JsonNode, pointer: string) {
  return parts(pointer).reduce(member, root)
}

type Location = { label: string, anchor: Anchor }
type Insert = Location & { index: number, raw: string }
type Pending = { added: Insert[], removed: Map<JsonNode, Location> }

// Native diagram/table documents also use this editor. Never re-serialize the
// parsed JS object, which could round a number or drop unrecognized properties.
export class Structured extends Edits {
  private readonly doc
  private readonly pending = new Map<JsonNode, Pending>()
  constructor(text: string, private readonly jsonc = false) {
    super(text)
    this.doc = document(text, jsonc)
  }
  get root() { return this.doc.root }
  raw(node: JsonNode) { return this.source.slice(node.start, node.end) }
  private plan(node: JsonNode) {
    if (!this.pending.has(node)) this.pending.set(node, { added: [], removed: new Map() })
    return this.pending.get(node)!
  }
  add(parent: JsonNode, raw: string, label: string, anchor: Anchor, index = parent.children.length) {
    this.plan(parent).added.push({ index, label, raw, anchor })
  }
  remove(parent: JsonNode, node: JsonNode, label: string, anchor: Anchor) {
    const { removed } = this.plan(parent)
    check(!removed.has(node), 'AMBIGUOUS_TARGET', '同一对象被重复删除。')
    removed.set(node, { label, anchor })
  }
  set(parent: JsonNode, key: string, value: string | number | null, label: string, anchor: Anchor) {
    const child = parent.children.find(c => c.name === key)
    if (value === null) {
      current(child)
      this.remove(parent, child, label, anchor)
    } else if (child) this.edit(label, child.start, child.end, JSON.stringify(value), anchor)
    else this.add(parent, JSON.stringify(key) + ':' + JSON.stringify(value), label, anchor)
  }
  override finish() {
    for (const [parent, { added, removed }] of this.pending) {
      const children = parent.children
      const last = children.findLastIndex(n => !removed.has(n))
      // Delete one separator per removed element, keeping intervening comments.
      for (const [i, node] of children.entries()) {
        const location = removed.get(node)
        if (!location) continue
        const { label, anchor } = location
        const prev = last < 0 || i < last ? node : children[i - 1]
        let start = node.keyStart, end = node.end
        if (prev !== children.at(-1)) {
          const { tokens } = this.doc
          let j = indexAt(tokens, prev.end - 1, t => t.start) + 1
          while (tokens[j]?.kind === 'line' || tokens[j]?.kind === 'block') j++
          const comma = tokens[j]
          check(comma?.kind === ',')
          if (comma.end === start) start--
          else if (comma.start === end) end++
          else this.edit(label, comma.start, comma.end, '', anchor)
        }
        this.edit(label, start, end, '', anchor)
      }
      let tail = last !== -1
      for (const { index, label, raw, anchor } of added.sort((a, b) => a.index - b.index)) {
        let i = index
        while (i <= last && removed.has(children[i])) i++
        if (i <= last) {
          const at = children[i].keyStart
          this.edit(label, at, at, raw + ',', anchor)
        } else {
          const at = parent.end - 1
          this.edit(label, at, at, (tail ? ',' : '') + raw, anchor)
          tail = true
        }
      }
    }
    const result = super.finish()
    document(result.text, this.jsonc)
    return result
  }
}

export function editJson(text: string, jsonc: boolean, ops: Operation[], scope?: string) {
  const edits = new Structured(text, jsonc)
  const hashes = new Map<JsonNode, string>()
  for (const { op, target, expect, args } of ops) {
    fields(target, 'pointer')
    const pointer = string(target.pointer)
    if (scope !== undefined) permitted(scope === pointer)
    const path = parts(pointer)
    const key = path.pop()
    const parent = path.reduce(member, edits.root)
    const node = key === undefined ? parent : parent.children.find(c => c.name === key)
    const adding = op === 'json.add', removing = op === 'json.remove'
    fields(expect, ...(adding ? [] : ['raw']), 'parentHash')
    fields(args, ...(removing ? [] : ['raw']))
    if (!adding) {
      current(node)
      current(string(expect.raw) === edits.raw(node))
    }
    const base = scope === undefined ? parent : node!
    if (!hashes.has(base)) hashes.set(base, hash(edits.raw(base)))
    current(string(expect.parentHash) === hashes.get(base))
    const label = op + ' ' + (pointer || '根值')
    if (removing) {
      check(key !== undefined)
      edits.remove(parent, node!, label, target)
      continue
    }
    const raw = string(args.raw)
    const value = document(raw, jsonc).root
    check(value.start === 0 && value.end === raw.length, 'INVALID_OPERATION', 'raw 只能包含单个完整值。')
    if (!adding) edits.edit(label, node!.start, node!.end, raw, target)
    else if (parent.kind === 'object') {
      check(key !== undefined && !node, 'AMBIGUOUS_TARGET', '新增键已存在或缺少键名。')
      edits.add(parent, JSON.stringify(key) + ':' + raw, label, target)
    } else {
      check(parent.kind === 'array' && key !== undefined && (key === '-' || /^(?:0|[1-9]\d*)$/.test(key)))
      const index = key === '-' ? parent.children.length : Number(key)
      check(index <= parent.children.length)
      edits.add(parent, raw, label, target, index)
    }
  }
  return edits.finish()
}
