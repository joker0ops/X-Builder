import {randomUUID,createHash} from 'node:crypto'
import {dirname,join,resolve} from 'node:path'
import {link,lstat,open,rename,unlink} from 'node:fs/promises'
import {readSource,type SourceFile} from './open'

export class SaveConflict extends Error {
  constructor(){super('文件已经变化或目标已存在，请比较后保存。')}
}
type Phase='written'|'beforeReplace'|'replaced'
const maxBytes=8*1024*1024

// The editor displays LF. Restore the source line endings, aligning unchanged
// prefix and suffix lines when the number of lines changes.
function restoreEndings(text:string,base:SourceFile|null){
  if(!base || base.eol==='none' || base.eol==='LF')return text
  if(base.eol==='CRLF')return text.replace(/\n/g,'\r\n')
  if(base.eol==='CR')return text.replace(/\n/g,'\r')
  const original=base.text
  const old=original.split(/\r\n|\n|\r/)
  const next=text.split('\n')
  const ends=original.match(/\r\n|\n|\r/g)??[]
  const delta=next.length-old.length
  let start=0,end=next.length
  if(delta){
    while(start<old.length && start<next.length && old[start]===next[start])start++
    while(end>start && end-delta>start && next[end-1]===old[end-1-delta])end--
  }
  for(let i=0;i<next.length-1;i++){
    const index=i<start?i:i>=end?i-delta:i<end-delta?i:-1
    next[i]+=ends[index]??ends[0]??'\n'
  }
  return next.join('')
}

export function encode(input:string,base:SourceFile|null){
  if(!input.isWellFormed() || /[\x00-\x08\x0b\x0e-\x1f\x7f]/.test(input))
    throw Error('文本包含无效字符，无法安全保存。')
  if(Buffer.byteLength(input)>maxBytes)throw Error('当前保存上限为 8 MiB。')
  const text=restoreEndings(input.replace(/\r\n?/g,'\n'),base)
  const bytes=Buffer.from((base?.bom?'\ufeff':'')+text)
  if(bytes.length>maxBytes)throw Error('编码后超过 8 MiB，未写入。')
  return bytes
}

async function verify(path:string,base:SourceFile|null){
  const info=await lstat(path).catch(e=>{if(e.code==='ENOENT')return null;throw e})
  if(!info){
    if(base)throw new SaveConflict()
    return
  }
  if(!base)throw new SaveConflict()
  if(info.isSymbolicLink()||info.nlink!==1)throw Error('原文件为链接或具有多个硬链接，请另存为独立副本。')
  if(!info.isFile())throw new SaveConflict()
  if(!(info.mode&0o222))throw Error('目标文件为只读，请另存为副本。')
  const current=await readSource(path).catch(()=>null)
  if(!current || current.key!==base.key || current.hash!==base.hash)throw new SaveConflict()
  return info
}

// The caller serializes saves and freezes the submitted revision. Publish
// new files by link, so a concurrently created target cannot be overwritten.
export async function saveSource(target:string,text:string,base:SourceFile|null,
  hook?:(phase:Phase)=>Promise<void>):Promise<SourceFile>{
  const file=resolve(target)
  const expected=base?.path===file?base:null
  const bytes=encode(text,base)
  const hash=createHash('sha256').update(bytes).digest('hex')
  const info=await verify(file,expected)
  if(expected && expected.hash===hash)return expected
  const temp=join(dirname(file),'.xb-'+randomUUID()+'.tmp')
  const handle=await open(temp,'wx',0o600)
  let staged=true
  try{
    try{
      await handle.writeFile(bytes)
      await hook?.('written')
      if(info && process.platform!=='win32')await handle.chmod(info.mode&0o777)
      await handle.sync()
    }finally{await handle.close()}
    if((await readSource(temp)).hash!==hash)throw Error('临时文件校验失败。')
    await hook?.('beforeReplace')
    await verify(file,expected)
    if(expected){
      await rename(temp,file)
      staged=false
    }else{
      await link(temp,file).catch(e=>{if(e.code==='EEXIST')throw new SaveConflict();throw e})
      await unlink(temp)
      staged=false
    }
    await hook?.('replaced')
    if(process.platform!=='win32'){
      const folder=await open(dirname(file),'r')
      try{await folder.sync()}finally{await folder.close()}
    }
    const saved=await readSource(file)
    if(saved.hash!==hash)throw new SaveConflict()
    return saved
  }finally{
    if(staged)await unlink(temp).catch(()=>{})
  }
}
