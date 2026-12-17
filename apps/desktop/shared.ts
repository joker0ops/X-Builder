export const kinds = ['diagram', 'markdown', 'json', 'table', 'any'] as const
export type FileKind = typeof kinds[number]
export type TabInfo = {
  id: string
  name: string
  path: string
  kind: FileKind
  size: number
  bom: boolean
  eol: string
}

export type DeskState = {
  tabs: TabInfo[]
  activeId: string | null
  text: string
  error: string | null
}

export interface Desktop {
  subscribe(listener: (state: DeskState) => void): () => void
  open(kind: FileKind): void
  activate(id: string): void
  close(id: string): void
  dismiss(): void
}

declare global {
  interface Window { desktop: Desktop }
}

export const events = {
  ready: 'desk:ready', snapshot: 'desk:snapshot', open: 'desk:open',
  drop: 'desk:drop', activate: 'desk:activate', close: 'desk:close', dismiss: 'desk:dismiss',
} as const

