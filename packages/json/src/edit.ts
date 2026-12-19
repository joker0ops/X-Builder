import { indexAt, type JsonDocument, type Span } from './index'

type Edit = Span & { text: string }

export function editLines(text: string, start: number, end: number, action: 'comment' | 'indent' | 'outdent'): Edit {
  const from = start ? text.lastIndexOf('\n', start - 1) + 1 : 0
  const next = text.indexOf('\n', Math.max(start, end - 1))
  const to = next < 0 ? text.length : next
  const lines = text.slice(from, to).split('\n')
  const remove = lines.every(line => /^[ \t]*(?:\/\/|\r?$)/.test(line))
  let pos = from, a = start, b = end
  const block = lines.map(line => {
    const indent = line.match(/^[ \t]*/)![0]
    const offset = action === 'comment' ? indent.length : 0
    const rest = line.slice(offset)
    let cut = 0, insert = ''
    if (action === 'indent') insert = '  '
    else if (action === 'outdent') cut = line.match(/^(?:\t| {1,2})/)?.[0].length ?? 0
    else if (remove) cut = rest.match(/^\/\/ ?/)?.[0].length ?? 0
    else if (rest.trim() && !rest.startsWith('//')) insert = '// '
    const shift = (n: number) => n >= pos + offset ? insert.length - Math.min(n - pos - offset, cut) : 0
    a += shift(start)
    b += shift(end)
    pos += line.length + 1
    return line.slice(0, offset) + insert + rest.slice(cut)
  }).join('\n')
  return { text: text.slice(0, from) + block + text.slice(to), start: a, end: b }
}

const pairs: Record<string, string> = { '{': '}', '[': ']', '"': '"' }

/** Returning undefined leaves native editing, clipboard and IME handling intact. */
export function keyEdit(doc: JsonDocument, start: number, end: number, key: string, shift = false): Edit | undefined {
  const text = doc.source
  const left = text[start - 1], right = text[end]
  function insert(s: string, position = start + s.length) {
    return { text: text.slice(0, start) + s + text.slice(end), start: position, end: position }
  }
  const token = doc.tokens[indexAt(doc.tokens, start - 1, t => t.start)]
  const quoted = token && (token.kind === 'key' || token.kind === 'string')
  function escapedAt(at: number) {
    let pos = at
    while (text[pos - 1] === '\\') pos--
    return (at - pos) % 2 === 1
  }
  const escaped = escapedAt(start)
  const inside = quoted && (start < token.end || start === token.end &&
    (left !== '"' || start === token.start + 1 || escapedAt(start - 1)))
  const comment = token && (token.kind === 'line' && start <= token.end || token.kind === 'block' && start < token.end)
  const closing = start === end && (right === '"' ? inside && !escaped : !inside && !comment && (right === '}' || right === ']'))
  if (key === 'Tab') {
    if (shift || start !== end) return editLines(text, start, end, shift ? 'outdent' : 'indent')
    return closing ? insert('', start + 1) : insert('  ')
  }
  if (comment || escaped) return undefined
  if (key === right && closing) return insert('', start + 1)
  if (key === 'Backspace' && start === end && left && pairs[left] && pairs[left] === right && (!inside || left === '"'))
    return { text: text.slice(0, start - 1) + text.slice(start + 1), start: start - 1, end: start - 1 }
  if (inside) return undefined
  if (key === 'Enter') {
    const indent = text.slice(start ? text.lastIndexOf('\n', start - 1) + 1 : 0, start).match(/^[ \t]*/)![0]
    const open = left === '[' || left === '{'
    const prefix = '\n' + indent + (open ? '  ' : '')
    return insert(prefix + (open && pairs[left] === right ? '\n' + indent : ''), start + prefix.length)
  }
  if (Object.hasOwn(pairs, key)) {
    const selected = text.slice(start, end)
    const edit = insert(key + selected + pairs[key], start + 1)
    edit.end += selected.length
    return edit
  }
}
