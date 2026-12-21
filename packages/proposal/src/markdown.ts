import { insertLink, parse, type Block } from '../../markdown/src'
import { check, current, documentPath, Edits, fields, hash, permitted, string, type Anchor, type Operation } from './common'

export function selectedBlock(text: string, scope: Anchor) {
  const block = parse(text).find(b => b.start === scope.start && b.end === scope.end)
  current(block)
  return text.slice(block.start, block.end)
}

function destinations(blocks: Block[]) {
  const links = new Map<number, string>()
  for (const block of blocks) for (const field of block.fields) for (const run of field.runs) {
    if (run.link) links.set(run.link.start, (run.image ? '!' : '') + run.href)
  }
  return [...links.values()]
}

export function editMarkdown(text: string, ops: Operation[], scope: Anchor) {
  const edits = new Edits(text)
  const blocks = parse(text)
  const byStart = new Map(blocks.map(b => [b.start, b]))
  const changed = new Set<Block>()
  const scoped = scope.start !== undefined
  const newline = text.match(/\r\n?|\n/)?.[0] ?? '\n'
  for (const { target, expect, op, args } of ops) {
    fields(target, 'start', 'end')
    fields(expect, 'hash', 'before', 'after')
    const { start, end } = target
    check(typeof start === 'number' && typeof end === 'number' && Number.isSafeInteger(start) &&
      Number.isSafeInteger(end) && start >= 0 && end >= start)
    if (scoped) permitted(scope.start === start && scope.end === end)
    const block = byStart.get(start)
    current(block && block.end === end)
    check(!changed.has(block), 'AMBIGUOUS_TARGET', '同一块只能指定一次。')
    changed.add(block)
    // Never ask for text beyond a selected block. Whole-document clients use
    // up to 16 Unicode code points on either side, including line endings.
    const before = scoped ? '' : Array.from(text.slice(Math.max(0, start - 32), start)).slice(-16).join('')
    const after = scoped ? '' : Array.from(text.slice(end, end + 32)).slice(0, 16).join('')
    current(string(expect.hash) === hash(text.slice(start, end)) &&
      string(expect.before) === before && string(expect.after) === after)
    const label = op + ' · ' + start + '–' + end
    const replace = op === 'markdown.replaceBlock'
    let value: string
    if (op === 'markdown.linkDocument') {
      fields(args, 'path', 'label')
      const name = string(args.label)
      check(name.trim() && !/[\r\n\[\]<>\\]/.test(name))
      value = insertLink('', { start: 0, end: 0 }, name, './' + documentPath(args.path)).text
      check(destinations(parse(value)).length === 1)
    } else {
      fields(args, 'text')
      value = string(args.text)
      check(replace || value.trim())
      const allowed = replace ? destinations([block]) : []
      for (const link of destinations(parse(value))) {
        const i = allowed.indexOf(link)
        check(i !== -1, 'BROKEN_REFERENCE', '新增链接请单独使用 markdown.linkDocument。')
        allowed.splice(i, 1)
      }
    }
    if (replace) edits.edit(label, start, end, value, target)
    else edits.edit(label, end, end, (start < end ? newline : '') + value, target)
  }
  const result = edits.finish()
  // A new fence or table divider must not absorb a neighbouring block.
  const reparsed = new Map(parse(result.text).map(b => [b.start, b]))
  let delta = 0, i = 0
  for (const block of blocks) {
    if (changed.has(block)) continue
    while (result.changes[i]?.end <= block.start) {
      const change = result.changes[i++]
      delta += change.after.length - change.before.length
    }
    const next = reparsed.get(block.start + delta)
    check(next && next.kind === block.kind && next.end === block.end + delta,
      'AMBIGUOUS_TARGET', '修改会改变相邻块的结构，请检查分隔符。')
  }
  return result
}
