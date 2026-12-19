import type { RefObject, ReactNode } from 'react'
import type { TabInfo } from '../shared'

export interface EditorProps {
  tab: TabInfo
  text: string
  active: boolean
  source: ReactNode
  input: RefObject<HTMLTextAreaElement|null>
  // Replace the current document as a single undoable operation.
  change(text:string, start?:number, end?:number):void
  select(start:number, end:number):void
  exportFile(extension:'svg'|'png'|'xtable'|'tsv'|'csv'|'json'|'md'|'jsonc', data:string|Uint8Array):Promise<boolean>
  image(mode:'copy'|'relative'|'embed'): Promise<{src:string,alt:string,preview:string}|null>
  previewImage(src:string): Promise<string|null>
}
