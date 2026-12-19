export type Span = { start: number, end: number }
type Scalar = 'string' | 'number' | 'boolean' | 'null'
type Kind = Scalar | '{' | '}' | '[' | ']' | ':' | ',' | 'key' | 'line' | 'block' | 'invalid'
export type Token = Span & { kind: Kind, match?: number }
export type JsonNode = Span & {
  kind: Scalar | 'object' | 'array'
  name: string
  keyStart: number
  children: JsonNode[]
}
export type Diagnostic = Span & { message: string, line: number, column: number }
export type JsonDocument = {
  source: string
  tokens: Token[]
  lines: number[]
  diagnostics: Diagnostic[]
  root?: JsonNode
}

/** Last entry starting at or before the UTF-16 textarea offset. */
export function indexAt<T>(items: T[], offset: number, start: (item: T) => number) {
  let lo = 0, hi = items.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (start(items[mid]) <= offset) lo = mid + 1
    else hi = mid
  }
  return lo - 1
}

type Report = (where: Span, message: string) => undefined
function scan(text: string, jsonc: boolean, report: Report) {
  const tokens: Token[] = []
  const lexeme = /[ \t\r\n]+|[{}\[\],:]|true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|\/\/[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:[^"\\\r\n]|\\[^\r\n])*(?:"|\\?)|[^\s{}\[\],:"/]+|./sy
  const badEscape = /\\(?:["\\/bfnrt]|u[\da-fA-F]{4})|[\\\x00-\x1F]/g
  while (lexeme.lastIndex < text.length) {
    const start = lexeme.lastIndex
    if (tokens.length >= 500_000) {
      report({ start, end: start }, '内容过多，已暂停结构分析。可继续编辑或按原文保存')
      break
    }
    const raw = lexeme.exec(text)![0]
    const end = lexeme.lastIndex
    const c = raw[0]
    if (' \n\r\t'.includes(c)) continue
    const token: Token = { start, end, kind: 'invalid' }
    tokens.push(token)
    if ('{}[],:'.includes(c)) token.kind = c as Kind
    else if (c === '"') {
      token.kind = 'string'
      for (const m of raw.matchAll(badEscape)) {
        if (m[0].length > 1) continue
        const pos = start + m.index
        report({ start: pos, end: pos + 1 }, m[0] === '\\' ? '无效的字符串转义' : '字符串中的控制字符需要转义')
        break
      }
      let pos = raw.length - 2
      while (raw[pos] === '\\') pos--
      if (raw.length < 2 || !raw.endsWith('"') || (raw.length - 2 - pos) % 2)
        report({ start: end, end }, '字符串缺少结束双引号')
    } else if (raw.startsWith('//') || raw.startsWith('/*')) {
      token.kind = raw[1] === '/' ? 'line' : 'block'
      if (!jsonc) report(token, '严格 JSON 不允许注释，请移除注释或另存为 JSONC')
      if (token.kind === 'block' && (raw.length < 4 || !raw.endsWith('*/'))) report(token, '块注释缺少 */')
    } else if (raw === 'true' || raw === 'false') token.kind = 'boolean'
    else if (raw === 'null') token.kind = 'null'
    else if (/^-?\d/.test(raw)) token.kind = 'number'
    else report(token, '无法识别，请检查双引号、数字或关键字')
  }
  return tokens
}

type Frame = {
  node: JsonNode
  comma?: Token
  keys?: Map<string, Token>
  reported?: Set<string>
  state: 'first' | 'more' | 'separator'
}

// Retain every member in source order. Decoding is confined to object keys.
// An explicit stack keeps deeply nested untrusted input off the JS call stack.
function build(text: string, tokens: Token[], report: Report): JsonNode | undefined {
  const stack: Frame[] = []
  let root: JsonNode | undefined
  const eof = { start: text.length, end: text.length }
  let i = 0
  function next(): Token | undefined {
    while (tokens[i]?.kind === 'line' || tokens[i]?.kind === 'block') i++
    return tokens[i++]
  }
  for (;;) {
    const frame = stack.at(-1)
    let token = next()
    let name = '', keyStart = token?.start ?? text.length
    if (frame) {
      const close = frame.keys ? '}' : ']'
      if (!token) return report(eof, '缺少结束括号 ' + close)
      if (token.kind === close) {
        if (frame.comma) report(frame.comma, '请移除末尾逗号')
        frame.node.end = token.end
        stack.pop()
        continue
      }
      if (frame.state === 'separator') {
        if (token.kind !== ',') return report(token, '需要逗号或结束括号 ' + close)
        frame.state = 'more'
        frame.comma = token
        continue
      }
      frame.state = 'separator'
      frame.comma = undefined
      if (frame.keys) {
        if (token.kind !== 'string') return report(token, '请用双引号包围属性名')
        token.kind = 'key'
        try { name = JSON.parse(text.slice(token.start, token.end)) }
        catch { return undefined } // Scanner has already located the malformed string.
        const first = frame.keys.get(name)
        if (first) {
          const message = '重复键 ' + JSON.stringify(name)
          if (!frame.reported!.has(name)) report(first, message)
          frame.reported!.add(name)
          report(token, message)
        } else frame.keys.set(name, token)
        const colon = next()
        if (colon?.kind !== ':') return report(colon ?? eof, '属性名后缺少冒号')
        token = next()
      } else name = String(frame.node.children.length)
    } else if (root) {
      if (token) return report(token, '根值之后有多余内容')
      return root
    }
    if (!token) return report(eof, '请输入 JSON 值')
    const kind = token.kind === '{' ? 'object' : token.kind === '[' ? 'array' : token.kind
    if (kind !== 'object' && kind !== 'array' && kind !== 'string' && kind !== 'number' &&
        kind !== 'boolean' && kind !== 'null') return report(token, '此处需要 JSON 值')
    const node: JsonNode = { kind, name, keyStart, start: token.start, end: token.end, children: [] }
    if (frame) frame.node.children.push(node)
    else root = node
    if (kind === 'object' || kind === 'array') {
      const child: Frame = { node, state: 'first' }
      if (kind === 'object') { child.keys = new Map(); child.reported = new Set() }
      stack.push(child)
    }
  }
}

export function parseJson(source: string, jsonc = false): JsonDocument {
  const lines = [0]
  for (const m of source.matchAll(/\r\n?|\n/g)) lines.push(m.index + m[0].length)
  const diagnostics: Diagnostic[] = []
  const report: Report = ({ start, end }, message) => {
    const index = indexAt(lines, start, n => n)
    diagnostics.push({ start, end, line: index + 1, column: start - lines[index] + 1, message })
  }
  const tokens = scan(source, jsonc, report)
  // Match delimiters even while a property name or value is incomplete.
  const brackets: Token[] = []
  for (const token of tokens) {
    if (token.kind === '{' || token.kind === '[') brackets.push(token)
    if (token.kind === '}' || token.kind === ']') {
      const pair = brackets.pop()
      if (pair?.kind === (token.kind === '}' ? '{' : '[')) {
        token.match = pair.start
        pair.match = token.start
      }
    }
  }
  const root = build(source, tokens, report)
  diagnostics.sort((a, b) => a.start - b.start)
  return { source, tokens, lines, diagnostics, root: diagnostics.length ? undefined : root }
}

export function pathAt(root: JsonNode | undefined, offset: number) {
  const path: JsonNode[] = []
  let node = root
  while (node) {
    path.push(node)
    const child: JsonNode | undefined = node.children[indexAt(node.children, offset, n => n.keyStart)]
    node = child && offset < child.end ? child : undefined
  }
  return path
}

export function pointer(path: JsonNode[]) {
  return path.slice(1).map(node => '/' + node.name.replaceAll('~', '~0').replaceAll('/', '~1')).join('')
}

/** Resolve a previous location only if every enclosing array member has a
 * unique, unchanged token sequence. Ambiguity requires manual review. */
export function revalidatePath(before: JsonDocument, offset: number, after: JsonDocument) {
  const oldPath = pathAt(before.root, offset)
  if (!after.root || !oldPath.length) return undefined
  let node: JsonNode = after.root
  function fingerprint(doc: JsonDocument, item: JsonNode) {
    let result = ''
    for (let i = indexAt(doc.tokens, item.start, t => t.start); doc.tokens[i]?.start < item.end; i++) {
      const token = doc.tokens[i]
      result += doc.source.slice(token.start, token.end)
    }
    return result
  }
  for (let i = 1; i < oldPath.length; i++) {
    if (node.kind !== oldPath[i - 1].kind) return undefined
    const old = oldPath[i]
    if (node.kind === 'array') {
      const expected = fingerprint(before, old)
      const original = oldPath[i - 1].children.filter(item => fingerprint(before, item) === expected)
      if (original.length !== 1) return undefined
      const matches: JsonNode[] = node.children.filter(item => fingerprint(after, item) === expected)
      if (matches.length !== 1) return undefined
      node = matches[0]
    } else {
      const found: JsonNode | undefined = node.children.find(item => item.name === old.name)
      if (!found) return undefined
      node = found
    }
  }
  return node
}

export function formatJson(doc: JsonDocument, compact: boolean) {
  if (!doc.root || doc.diagnostics.length) return undefined
  const newline = doc.source.match(/\r\n?|\n/)?.[0] ?? '\n'
  let depth = 0, result = ''
  let previous: Token | undefined
  for (const token of doc.tokens) {
    if (result.length > 8 * 1024 * 1024) return undefined
    const kind = token.kind
    const close = kind === ']' || kind === '}'
    if (close) depth--
    if (previous) {
      const prev = previous.kind
      const opened = prev === '[' || prev === '{'
      const comment = kind === 'line' || kind === 'block'
      const separate = comment && /[\r\n]/.test(doc.source.slice(previous.end, token.start))
      if (prev === 'line' || !compact && (separate || close && !opened || !close && (opened || prev === ',')))
        result += newline + (compact ? '' : '  '.repeat(depth))
      else if (!compact && (prev === ':' || comment || prev === 'block' && kind !== ',' && kind !== ':'))
        result += ' '
    }
    result += doc.source.slice(token.start, token.end)
    if (kind === '[' || kind === '{') depth++
    previous = token
  }
  return result.length > 8 * 1024 * 1024 ? undefined : result
}
