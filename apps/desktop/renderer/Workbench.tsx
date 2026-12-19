import { Files, Search, ListFilter, Sun, Moon, Terminal, ArrowUp, ArrowDown, X } from 'lucide-react'
import { useRef, useState } from 'react'
export {default as Workbench} from './Workspace'

const editor=()=>document.querySelector<HTMLTextAreaElement>('textarea[data-testid=content]')
export function focusEditor(){editor()?.focus({preventScroll:true})}
function select(input:HTMLTextAreaElement,start:number,end:number){
  input.setSelectionRange(start,end)
  const lines=input.value.slice(0,start).split('\n').length-1
  input.scrollTop=Math.max(0,lines*parseFloat(getComputedStyle(input).lineHeight)-input.clientHeight/3)
}
export function gotoHit(hit:{id:string,start:number,end:number}){
  let attempts=0
  const apply=()=>{
    const input=editor()
    if(input?.closest('main')?.id==='document-'+hit.id){
      window.dispatchEvent(new Event('xb-source'))
      requestAnimationFrame(()=>{
        if(input!==editor())return
        input.focus()
        select(input,hit.start,hit.end)
      })
    }else if(++attempts<30)requestAnimationFrame(apply)
  }
  requestAnimationFrame(apply)
}

type Command=(id:string)=>void
export function SideButtons({panel,command,dark}:{panel:string|null,command:Command,dark:boolean}){
  const buttons=[
    ['tree','文件树',Files],['search','搜索打开的文档',Search],
    ['quick','快速打开',ListFilter],['commands','命令面板',Terminal],
    ['theme',dark?'切换浅色主题':'切换深色主题',dark?Sun:Moon],
  ] as const
  return <nav className="rail" aria-label="工作区">
    {buttons.map(([id,label,Icon])=><button key={id} data-action={id} title={label} aria-label={label}
      aria-pressed={id==='theme'?dark:panel===id} onClick={()=>command(id)}>
      <Icon size={18} strokeWidth={1.7}/>
    </button>)}
  </nav>
}

export function LocalFind({replace,close}:{replace:boolean,close:()=>void}){
  const query=useRef<HTMLInputElement>(null), replacement=useRef<HTMLInputElement>(null)
  const [message,status]=useState('')
  function search(direction:number){
    const input=editor(),needle=query.current?.value
    if(!input||!needle)return
    const from=direction>0?input.selectionEnd:input.selectionStart-1
    const at=direction>0?input.value.indexOf(needle,from):from<0?-1:input.value.lastIndexOf(needle,from)
    const index=at>=0?at:direction>0?input.value.indexOf(needle):input.value.lastIndexOf(needle)
    if(index<0){status('没有匹配');return}
    select(input,index,index+needle.length)
    status('第 '+(input.value.slice(0,index).split('\n').length)+' 行')
  }
  function change(){
    const input=editor(),needle=query.current?.value
    if(!input||!needle||input.readOnly)return
    if(input.value.slice(input.selectionStart,input.selectionEnd)!==needle){search(1);return}
    const before=new InputEvent('beforeinput',{inputType:'insertReplacementText',bubbles:true,cancelable:true})
    if(!input.dispatchEvent(before))return
    input.setRangeText(replacement.current?.value??'',input.selectionStart,input.selectionEnd,'end')
    input.dispatchEvent(new InputEvent('input',{inputType:'insertReplacementText',bubbles:true}))
    search(1)
  }
  return <div className="local-find" role="search" aria-label="在文档中查找" onKeyDown={e=>{
    if(e.nativeEvent.isComposing||e.key!=='Enter')return
    e.preventDefault()
    if(e.target===replacement.current)change()
    else search(e.shiftKey?-1:1)
  }}>
    <input aria-label="查找文本" placeholder="查找文本" autoFocus ref={query} onChange={()=>status('')}/>
    {replace && <><input aria-label="替换为" placeholder="替换为" ref={replacement}/><button onClick={change}>替换</button></>}
    <span role="status">{message}</span>
    <button title="上一个" aria-label="上一个" onClick={()=>search(-1)}><ArrowUp size={15}/></button>
    <button title="下一个" aria-label="下一个" onClick={()=>search(1)}><ArrowDown size={15}/></button>
    <button aria-label="关闭查找" onClick={close}><X size={15}/></button>
  </div>
}
