import { randomUUID } from 'node:crypto'
import { basename, extname } from 'node:path'
import { readSource, type SourceFile } from '../../../packages/documents/src/open'
import type { DeskState, FileKind } from '../shared'

export const filters: Record<FileKind, { name: string, extensions: string[] }> = {
  diagram: { name: '图形', extensions: ['xdiagram'] },
  markdown: { name: 'Markdown', extensions: ['md', 'markdown'] },
  json: { name: 'JSON', extensions: ['json', 'jsonc'] },
  table: { name: '表格', extensions: ['xtable', 'csv', 'tsv'] },
  any: { name: '所有文件', extensions: ['*'] },
}

function kindOf(name: string): FileKind {
  const ext = extname(name).slice(1).toLowerCase()
  return (Object.keys(filters) as FileKind[]).find(kind => filters[kind].extensions.includes(ext)) ?? 'any'
}

// W01 owns read-only snapshots. A renderer receives only the active text and
// tab metadata. It never supplies a path to activate or close an open file.
type Entry = { id: string, source: SourceFile }
export class Desk {
  private entries: Entry[] = []
  private active: Entry | undefined
  private message: string | null = null
  private tail: Promise<void> = Promise.resolve()

  constructor(private changed: () => void,
              private read: (filePath: string) => Promise<SourceFile> = readSource) {}

  state(): DeskState {
    return {
      tabs: this.entries.map(({ id, source }) => {
        const { name, path, size, bom, eol } = source
        return { id, name, path, size, bom, eol, kind: kindOf(name) }
      }),
      activeId: this.active?.id ?? null,
      text: this.active?.source.text ?? '',
      error: this.message,
    }
  }

  // Preserve the order in which Finder, Explorer, the picker and drops arrive.
  // A failed path must not prevent other files or future requests from opening.
  open(paths: readonly string[]): Promise<void> {
    if (!paths.length) return this.tail
    const run = this.tail.then(async () => {
      const failures: string[] = []
      for (const path of paths) {
        try {
          const source = await this.read(path)
          const found = this.entries.find(e => e.source.key === source.key || e.source.path === source.path)
          if (found) {
            if (found.source.path === source.path || found.source.hash !== source.hash) found.source = source
            this.active = found
          } else {
            this.active = { id: randomUUID(), source }
            this.entries.push(this.active)
          }
        } catch (error) {
          failures.push(basename(path) + ' · ' + (error instanceof Error ? error.message : '打开失败。'))
        }
      }
      this.notify(failures.length > 1 ? failures[0] + '（共 ' + failures.length + ' 项未打开）' : failures[0])
    })
    this.tail = run.catch(() => {})
    return run
  }

  activate(id: string) {
    const next = this.entries.find(e => e.id === id)
    if (!next) return
    this.active = next
    this.notify()
  }

  close(id = this.active?.id) {
    const i = this.entries.findIndex(e => e.id === id)
    if (i < 0) return
    const [closed] = this.entries.splice(i, 1)
    if (this.active === closed) this.active = this.entries[i] ?? this.entries[i - 1]
    this.notify()
  }

  notify(message: string | null = null) {
    this.message = message
    this.changed()
  }
}

