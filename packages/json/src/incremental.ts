import { indexAt, parseJson, type JsonDocument, type JsonNode, type Token } from './index'

/**
 * Reuse the syntax tree for a single valid value edit in the same JSON mode.
 * The caret is just a hint. Prove both surrounding slices are unchanged and
 * parse the replacement as exactly one token before reusing any positions.
 * Keys, comments and structural edits always go through the normal parser.
 */
export function updateJson(previous: JsonDocument, source: string, caret: number, jsonc = false): JsonDocument {
  const { root, tokens, lines } = previous
  const delta = source.length - previous.source.length
  const index = indexAt(tokens, caret - Math.max(0, delta) - 1, t => t.start)
  const token = tokens[index]
  if (!root || !token || (token.kind !== 'string' && token.kind !== 'number') ||
      token.end + delta <= token.start || caret > token.end + delta ||
      !source.startsWith(previous.source.slice(0, token.start)) ||
      !source.endsWith(previous.source.slice(token.end))) return parseJson(source, jsonc)

  const raw = source.slice(token.start, token.end + delta)
  const value = parseJson(raw)
  if (value.root?.kind !== token.kind || value.root.start !== 0 || value.root.end !== raw.length)
    return parseJson(source, jsonc)
  if (!delta) return { ...previous, source, root: { ...root } }

  // Keep the old snapshot intact for pinned paths and in-progress renders.
  const shift = (position: number) => position < token.end ? position : position + delta
  const next = new Array<Token>(tokens.length)
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if (i < index && (t.match === undefined || t.match < token.end)) {
      next[i] = t
      continue
    }
    const moved: Token = { start: shift(t.start), end: shift(t.end), kind: t.kind }
    if (t.match !== undefined) moved.match = shift(t.match)
    next[i] = moved
  }

  // Use an explicit stack like the full parser, including for deeply nested JSON.
  const pending: JsonNode[] = []
  function move(node: JsonNode): JsonNode {
    if (node.end < token.end) return node
    const copy = { kind: node.kind, name: node.name, keyStart: shift(node.keyStart),
      start: shift(node.start), end: shift(node.end), children: node.children }
    if (copy.children.length) pending.push(copy)
    return copy
  }
  const tree = move(root)
  while (pending.length) {
    const parent = pending.pop()!
    parent.children = parent.children.map(move)
  }
  return { source, tokens: next, lines: lines.map(shift), root: tree, diagnostics: [] }
}
