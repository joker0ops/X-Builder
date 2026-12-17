import type {Hit} from '../../packages/documents/src/find'
export const kinds = ['diagram', 'markdown', 'json', 'table', 'any'] as const
export type View = {start:number,end:number,top:number,left:number}
export type FileKind = typeof kinds[number]
export type TabInfo = {
  id: string
  name: string
  path: string
  kind: FileKind
  size: number
  bom: boolean
  eol: string
  revision: number
  savedRevision: number
  generation: number
  dirty: boolean
  untitled: boolean
  initialView?:View
}

export type DeskState = {
  tabs: TabInfo[]
  activeId: string | null
  text: string
  error: string | null
  busy: boolean
  conflict: { base:string, disk:string|null } | null
  recoveries: { id:string, name:string, path:string|null, updated:number }[]
}

export interface Desktop {
  subscribe(listener: (state: DeskState) => void): () => void
  open(kind: FileKind): void
  activate(id: string): void
  close(id: string): void
  tabMenu(id: string): void
  dismiss(): void
  newText(): void
  edit(id:string,text:string,generation:number): void
  save(as:boolean): void
  exportCopy(): void
  resolve(choice:'disk'|'mine'|'copy'|'dismiss'): void
  recover(id:string,mode:'restore'|'discard'): void
  find(query:string):Promise<Hit[]>
  locate(id:string,start:number,end:number):void
  reorder(from:string,to:string):void
  reopen():void
  view(id:string,view:View):void
}

declare global {
  interface Window { desktop: Desktop }
}

export const events = {
  ready: 'desk:ready', snapshot: 'desk:snapshot', open: 'desk:open',
  drop: 'desk:drop', activate: 'desk:activate', close: 'desk:close', dismiss: 'desk:dismiss',
  fresh: 'desk:new', edit:'desk:edit', save:'desk:save', exportCopy:'desk:export',
  history:'desk:history',tabMenu:'desk:tab-menu',
  command:'desk:command',find:'desk:find',reorder:'desk:reorder',reopen:'desk:reopen',view:'desk:view',
  resolve:'desk:resolve', recover:'desk:recover',
} as const

