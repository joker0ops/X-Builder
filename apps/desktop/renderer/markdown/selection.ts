import type { Bounds, Field } from '../../../../packages/markdown/src'
import { sourceOffset, visibleOffset } from '../../../../packages/markdown/src'

export function visibleRange(el:HTMLElement):Bounds | undefined {
  const selection=window.getSelection()
  if (!selection?.rangeCount) return
  const r=selection.getRangeAt(0)
  if(!el.contains(r.commonAncestorContainer))return
  function count(node:Node,offset:number) {
    const prefix=document.createRange()
    prefix.selectNodeContents(el)
    prefix.setEnd(node,offset)
    return prefix.toString().length
  }
  return {start:count(r.startContainer,r.startOffset),end:count(r.endContainer,r.endOffset)}
}

export function selectedSource(el:HTMLElement, field:Field) {
  const bounds=visibleRange(el)
  if(!bounds)return
  const start=sourceOffset(field,bounds.start,bounds.start!==bounds.end)
  return {start,end:bounds.start===bounds.end ? start : sourceOffset(field,bounds.end)}
}

export function restoreSelection(el:HTMLElement,field:Field,source:Bounds) {
  function point(at:number):[Node,number] {
    let n=visibleOffset(field,at)
    const walk=document.createTreeWalker(el,NodeFilter.SHOW_TEXT)
    for(let node=walk.nextNode();node;node=walk.nextNode()) {
      const size=node.textContent!.length
      if(n<=size)return [node,n]
      n-=size
    }
    return [el,el.childNodes.length]
  }
  el.focus({preventScroll:true})
  const range=document.createRange()
  range.setStart(...point(source.start))
  range.setEnd(...point(source.end))
  const selection=window.getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
  el.scrollIntoView({block:'nearest',inline:'nearest'})
}
