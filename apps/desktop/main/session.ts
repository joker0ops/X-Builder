import { dirname, isAbsolute } from 'node:path'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import type {View} from '../shared'
export type Session={files:{path:string,hash:string,view?:View}[],active:string|null}
export function validView(value:unknown): value is View {
  const v=value as View
  return !!v && [v.start,v.end,v.top,v.left].every(n=>Number.isFinite(n)&&n>=0)
    && Number.isSafeInteger(v.start) && Number.isSafeInteger(v.end) && v.start<=v.end
}
export async function remember(path:string,session:Session) {
  await mkdir(dirname(path),{recursive:true,mode:0o700})
  await writeFile(path+'.next',JSON.stringify({version:1,...session}),{mode:0o600,flush:true})
  await rename(path+'.next',path)
}
export async function loadSession(path:string):Promise<Session>{
  try{
    const data=JSON.parse(await readFile(path,'utf8'))
    if(data.version===1 && Array.isArray(data.files) && data.files.every((f:Session['files'][number])=>
      typeof f.path==='string' && isAbsolute(f.path) && /^[a-f0-9]{64}$/.test(f.hash)
      && (!f.view||validView(f.view))))return data
  }catch(err){
    if((err as NodeJS.ErrnoException).code==='ENOENT')return {files:[],active:null}
  }
  throw Error('上次窗口状态无法读取。可以手动打开文件。')
}

