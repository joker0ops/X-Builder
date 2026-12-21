import type {Request,ProjectView} from '../../packages/project/src/types'
import type {Hit} from '../../packages/documents/src/find'
export const kinds = ['diagram', 'markdown', 'json', 'table', 'any'] as const
export type View = {start:number,end:number,top:number,left:number,source?:boolean}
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
  readOnly?: boolean
  initialView?:View
}

export type DeskState = {
  agent?:{pending:number,enabled:boolean,revision:number}
  project?:ProjectView
  recent?:{name:string,id:string,root:string}[]
  tabs: TabInfo[]
  activeId: string | null
  text: string
  error: string | null
  busy: boolean
  conflict: { base:string, disk:string|null } | null
  recoveries: { id:string, name:string, path:string|null, updated:number }[]
}

export type ImageChoice={src:string,alt:string,preview:string}
export interface Desktop {
  agent(action:string,data?:Record<string,unknown>):Promise<{ok:boolean,value?:unknown,error?:string}>
  createDocument(kind:FileKind,text:string):void
  renameDocument(id:string):void
  schema():Promise<{name:string,text:string}|null>
  reference(id:string,src?:string,open?:boolean):Promise<{src:string,text:string}|null>
  project(request:Request):Promise<boolean>
  image(id:string,mode:'copy'|'relative'|'embed'):Promise<ImageChoice|null>
  previewImage(id:string,src:string):Promise<string|null>
  exportFile(id:string,ext:string,data:string|Uint8Array):Promise<boolean>
  copyText(text:string):Promise<boolean>
  subscribe(listener: (state: DeskState) => void): () => void
  open(kind: FileKind): void
  activate(id: string): void
  close(id: string): void
  tabMenu(id: string): void
  dismiss(): void
  newText(kind?:FileKind): void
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
  agent:'desk:agent',createDocument:'desk:create',renameDocument:'desk:rename',schema:'desk:schema',reference:'desk:reference',project:'desk:project',
  image:'desk:image',previewImage:'desk:preview-image',exportFile:'desk:output',copyText:'desk:copy-text',
  ready: 'desk:ready', snapshot: 'desk:snapshot', open: 'desk:open',
  drop: 'desk:drop', activate: 'desk:activate', close: 'desk:close', dismiss: 'desk:dismiss',
  fresh: 'desk:new', edit:'desk:edit', save:'desk:save', exportCopy:'desk:export',
  history:'desk:history',finish:'desk:finish',tabMenu:'desk:tab-menu',
  command:'desk:command',find:'desk:find',reorder:'desk:reorder',reopen:'desk:reopen',view:'desk:view',
  resolve:'desk:resolve', recover:'desk:recover',
} as const
