import { dialog, type BrowserWindow } from 'electron'
import { lstat, mkdir, open, rename, link, unlink, realpath } from 'node:fs/promises'
import { isAbsolute, dirname, basename, extname, join, relative, sep, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { DeskState, ImageChoice } from '../shared'

const ext = ['png', 'jpg', 'jpeg', 'gif', 'webp']
const limit=4*1024*1024
const active=(state:DeskState)=>state.tabs.find(t=>t.id===state.activeId)
function child(root:string,path:string) {
  const rel=relative(root,path)
  return !!rel && !isAbsolute(rel) && rel!=='..' && !rel.startsWith('..'+sep)
}
async function status(path:string){
  return lstat(path,{bigint:true}).catch(e=>{if(e.code==='ENOENT')return null;throw e})
}
async function readImage(path:string){
  const i=await status(path)
  if(!i?.isFile() || i.size>limit || i.nlink!==1n || !ext.includes(extname(path).slice(1).toLowerCase()))
    throw Error('请选择 4 MiB 以内的普通本地图片。')
  const fh=await open(path,'r')
  try {
    const info=await fh.stat({bigint:true})
    if(info.dev!==i.dev||info.ino!==i.ino||info.size!==i.size)throw Error('图片已经改变。')
    const bytes=Buffer.alloc(Number(info.size))
    const result=await fh.read(bytes,0,bytes.length,0)
    if(result.bytesRead!==bytes.length)throw Error('图片读取不完整。')
    const header=bytes.toString('hex',0,8)
    const kind=header==='89504e470d0a1a0a'?'png':header.startsWith('ffd8ff')?'jpeg':
      /^474946383[79]61/.test(header)?'gif':header.startsWith('52494646')&&bytes.toString('ascii',8,12)==='WEBP'?'webp':''
    if(!kind)throw Error('图片格式不支持。')
    return {bytes,preview:'data:image/'+kind+';base64,'+bytes.toString('base64')}
  } finally {await fh.close()}
}

export async function previewImage(state:DeskState,id:string,src:string) {
  const tab=active(state)
  if(!tab?.path||tab.id!==id||tab.kind!=='markdown'||typeof src!=='string'||src.length>2048)return null
  const ref=decodeURIComponent(src)
  if(/[:\0\\]/.test(ref)||isAbsolute(ref)||ref.split('/').includes('..'))return null
  const root=await realpath(dirname(tab.path))
  const target=resolve(root,ref)
  if(!child(root,target)||!child(root,await realpath(target)))return null
  return (await readImage(target)).preview
}

async function write(path:string,bytes:Buffer,overwrite=false) {
  const tmp=join(dirname(path),'.xb-'+randomUUID()+'.part')
  const fh=await open(tmp,'wx',0o600)
  try {
    try {await fh.writeFile(bytes);await fh.sync()}finally{await fh.close()}
    if(overwrite)await rename(tmp,path)
    else await link(tmp,path)
  } finally {await unlink(tmp).catch(()=>{})}
}

export async function pickImage(owner:BrowserWindow,state:DeskState,id:string,mode:string):Promise<ImageChoice|null>{
  const tab=active(state)
  if(!tab||tab.id!==id||!['embed','copy','relative'].includes(mode))return null
  if(mode!=='embed'&&!tab.path)throw Error('请先保存文档，再插入相对路径图片。')
  const r=await dialog.showOpenDialog(owner,{title:'选择本地图片',properties:['openFile'],filters:[{name:'图片',extensions:ext}]})
  if(r.canceled||!r.filePaths.length)return null
  const path=r.filePaths[0]
  const {bytes,preview}=await readImage(path)
  const alt=basename(path,extname(path))
  if(mode==='embed')return {src:preview,alt,preview}
  const root=await realpath(dirname(tab.path))
  let dest=await realpath(path)
  if(mode==='copy'){
    const folder=join(root,'assets')
    const dir=await status(folder)
    if(dir&&!dir.isDirectory())throw Error('assets 必须是普通目录。')
    for(let i=1;i<=1000;i++){
      dest=join(folder,alt+(i===1?'':'-'+i)+extname(path))
      if(!await status(dest))break
      if(i===1000)throw Error('重名文件过多，请修改名称。')
    }
  }
  if(!child(root,dest))throw Error('相对引用仅允许文档所在目录及其子目录，请选择复制图片。')
  const src=relative(root,dest).split(sep).map(s=>encodeURIComponent(s).replaceAll('(','%28').replaceAll(')','%29')).join('/')
  const choice=await dialog.showMessageBox(owner,{message:mode==='copy'?'复制图片到文档资源目录？':'引用本地图片？',
    detail:path+'\n→ '+src,buttons:['取消','确认'],defaultId:0,cancelId:0})
  if(choice.response!==1)return null
  if(mode==='copy'){
    const folder=dirname(dest)
    await mkdir(folder,{recursive:true})
    if(!(await lstat(folder)).isDirectory()||!child(root,await realpath(folder)))throw Error('资源目录已变化。')
    await write(dest,bytes)
  }
  return {src,alt,preview}
}

export async function exportFile(owner:BrowserWindow,get:()=>DeskState,id:string,ext:string,data:string|Uint8Array){
  const tab=active(get())
  if(!tab||tab.id!==id||!['png','svg','csv','tsv','xtable','md','json','jsonc'].includes(ext))return false
  if(ext==='png'?!(data instanceof Uint8Array):typeof data!=='string')return false
  const bytes=typeof data==='string'?Buffer.from(data):Buffer.from(data)
  if(bytes.length>64*1024*1024)throw Error('导出内容超过 64 MiB，请缩小范围或尺寸。')
  if(ext==='png'&&bytes.toString('hex',0,8)!=='89504e470d0a1a0a')throw Error('无法生成 PNG。')
  const r=await dialog.showSaveDialog(owner,{title:'导出 '+ext.toUpperCase(),defaultPath:basename(tab.name,extname(tab.name))+'.'+ext,
    filters:[{name:ext.toUpperCase(),extensions:[ext]}],properties:['showOverwriteConfirmation','createDirectory']})
  if(r.canceled||!r.filePath)return false
  const path=r.filePath
  if(extname(path).toLowerCase()!=='.'+ext)throw Error('导出扩展名必须为 .'+ext)
  const old=await status(path)
  if(old){
    if(!old.isFile()||old.nlink!==1n)throw Error('请选择普通文件。')
    for(const file of get().tabs){
      if(!file.path)continue
      const t=await status(file.path)
      if(t?.dev===old.dev&&t.ino===old.ino)throw Error('请勿覆盖已打开的文件。')
    }
    const answer=await dialog.showMessageBox(owner,{message:'替换现有导出文件？',detail:path,buttons:['取消','确认'],defaultId:0,cancelId:0})
    if(answer.response!==1)return false
    const now=await status(path)
    if(!now||now.ino!==old.ino||now.dev!==old.dev||now.ctimeNs!==old.ctimeNs)throw Error('目标已更改，取消导出。')
  }
  await write(path,bytes,!!old)
  return true
}
