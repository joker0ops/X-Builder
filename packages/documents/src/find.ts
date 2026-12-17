export type Hit = { id: string, start: number, end: number, line: number, preview: string }

const MAX_HITS = 200
const MAX_QUERY = 1024
const CONTEXT = 24

function preview(text: string, lineStart: number, start: number, end: number) {
  let left = Math.max(lineStart, start - CONTEXT)
  let right = Math.min(text.length, end + CONTEXT, start + 64)
  // Keep both halves of a surrogate pair together at the snippet edges.
  if (/[\uDC00-\uDFFF]/.test(text.charAt(left))) left++
  if (/[\uD800-\uDBFF]/.test(text.charAt(right - 1))) right--
  const snippet = text.slice(left, right).split(/[\r\n]/, 1)[0]
  const cut = left + snippet.length
  return (left > lineStart ? '…' : '') + snippet + (cut < text.length && !/[\r\n]/.test(text[cut]) ? '…' : '')
}

export function findInDocuments(documents: { id: string, text: string }[], query: string): Hit[] {
  if (!query || query.length > MAX_QUERY) return []
  // Match on the original string. Lowercasing can change UTF-16 lengths (e.g. İ).
  const literal = new RegExp(query.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&'), 'giu')
  const hits: Hit[] = []
  for (const { id, text } of documents) {
    let line = 1
    let lineStart = 0
    let cursor = 0
    for (const match of text.matchAll(literal)) {
      const start = match.index
      const end = start + match[0].length
      while (cursor < start) {
        const c = text[cursor++]
        if (c === '\n' || (c === '\r' && text[cursor] !== '\n')) {
          line++
          lineStart = cursor
        }
      }
      hits.push({ id, start, end, line, preview: preview(text, lineStart, start, end) })
      if (hits.length === MAX_HITS) return hits
    }
  }
  return hits
}
