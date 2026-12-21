import {app,dialog,type BrowserWindow} from 'electron'
import {readFile,mkdir,realpath,unlink,link} from 'node:fs/promises'
import {basename,join,extname} from 'node:path'
import {restoreMetadata} from '../../../packages/project/src/backup'
import {Project,initialize} from '../../../packages/project/src'
import {fileAt,relativeName,checked,exists,textAt,writeExact,json} from '../../../packages/project/src/paths'
import {locate} from '../../../packages/project/src/graph'
import {specs,glossary,rules,type Request,type ProjectView} from '../../../packages/project/src/types'
import {readSource,type SourceFile} from '../../../packages/documents/src/open'
import {saveSource} from '../../../packages/documents/src/save'
import {newTable} from '../../../packages/table/src'
import type {Desk} from './desk'
import type {DeskState} from '../shared'

const cache=()=>join(app.getPath('userData'),'projects')
const recentFile=()=>join(cache(),'recent.json')
const activeProjects=new Map<string,ProjectController>()
const reason=(e:unknown)=>e instanceof Error?e.message:'操作失败'
function initial(name:string){
  switch(extname(name).toLowerCase()){
    case '.json':case '.jsonc':return '{}'
    case '.xtable':return json(newTable())
    case '.xdiagram':return json({format:'x-builder.diagram',version:1,pages:[{id:'page1',name:'页面 1',nodes:[],edges:[]}]})
    default:return ''
  }
}
export class ProjectController{
  current?:Project
  recent:NonNullable<DeskState['recent']>=[]
  private diagnostic?:ProjectView
  private epoch=0
  private serial=Promise.resolve()
  private running=false
  private checking=false
  get view(){return this.current?.view??this.diagnostic}
  constructor(private desk:Desk,private window:()=>BrowserWindow|null,
    private others:()=>Desk[],private refresh:()=>void,private confirmLeave:()=>Promise<boolean>){}
  async init(){
    try{
      const rows=JSON.parse(await readFile(recentFile(),'utf8'))
      if(Array.isArray(rows))this.recent=rows.filter(row=>typeof row?.name==='string'&&typeof row.root==='string'&&typeof row.id==='string').slice(0,8)
    }catch{/* No saved history. */}
  }
  private confirm=async(message:string,detail:string)=>{
    const win=this.window()
    if(!win)return false
    const r=await dialog.showMessageBox(win,{type:'question',message,detail,buttons:['取消','确认'],cancelId:0,defaultId:0})
    return r.response===1
  }
  private checkTabs=(paths:string[])=>{
    for(const d of this.others()){
      const s=d.state()
      if(s.tabs.some(t=>paths.includes(t.path)&&(d!==this.desk||t.dirty||s.busy)))throw Error('受影响的文件已修改或在另一窗口打开，请先保存并关闭。')
    }
  }
  scope(file:SourceFile){
    const p=this.current
    return p&&relativeName(p.root,file.path)?p.context.key:undefined
  }
  async check(file?:SourceFile){
    const p=this.current
    if(!p||file&&!relativeName(p.root,file.path))return true
    if(p.view.frozen)return false
    try{await p.guard();return true}catch{
      p.view.frozen='项目路径或分支已变化。旧写入已冻结，请将草稿另存至项目外，再重开项目。'
      p.view.permitted=[]
      this.refresh()
      return false
    }
  }
  async poll(){
    if(!this.current||this.running||this.checking||this.current.view.frozen)return
    this.checking=true
    try{await this.check()}finally{this.checking=false}
  }
  private async writable(p:Project){
    if(this.current!==p||!await this.check())throw Error('当前上下文已失效，请重新打开项目。')
    if(p.view.pending)throw Error('项目有未完成的操作。请先恢复或回滚。')
  }
  async save(path:string,text:string,original:SourceFile|null){
    const p=this.current
    if(this.diagnostic&&relativeName(this.diagnostic.root,path))throw Error('该项目处于只读诊断状态，请另存到项目之外。')
    const rel=p&&relativeName(p.root,path)
    if(!p||!rel)return saveSource(path,text,original)
    if(this.running)throw Error('项目操作正在进行，请稍后保存。')
    await this.writable(p)
    if(rel!==rules)checked(rel)
    await fileAt(p.root,rel,rel===rules)
    if(rel===glossary)await p.protectGlossary(text)
    return saveSource(path,text,original,async phase=>{if(phase==='beforeReplace')await this.writable(p)})
  }
  async afterSave(file:SourceFile){
    const p=this.current
    if(!p)return
    const name=relativeName(p.root,file.path)
    if(!name)return
    await this.writable(p)
    if(name===rules)await p.reload()
    else if(!p.match(name))await p.register([name])
    else await p.rebuild()
    this.refresh()
  }
  dispose(){
    if(this.current)activeProjects.delete(this.current.root)
    this.current=undefined;this.diagnostic=undefined
  }
  private async switchTo(req:Request,owner:BrowserWindow){
    const recent=req.action==='recent'?this.recent.find(r=>r.id===req.id&&(!req.dest||req.dest===r.root)):undefined
    let root=req.action==='repairMetadata'?this.diagnostic?.root:recent?.root
    if(req.action==='new'){
      const r=await dialog.showSaveDialog(owner,{title:'新建项目目录',defaultPath:'未命名项目',properties:['createDirectory']})
      if(r.canceled||!r.filePath)return false
      root=r.filePath
    }else if(req.action!=='close'&&!root){
      const r=await dialog.showOpenDialog(owner,{title:req.action==='initialize'?'在已有目录中建项':'打开项目',properties:['openDirectory']})
      if(r.canceled||!r.filePaths[0])return false
      root=r.filePaths[0]
    }
    let next:Project|undefined,diagnostic:ProjectView|undefined
    if(root){
      if(req.action==='new'||req.action==='initialize'){
        if(!await initialize(root,this.confirm))return false
      }
      root=await realpath(root)
      const other=activeProjects.get(root)
      if(other&&other!==this){other.window()?.focus();return false}
      try{
        next=await Project.open(root,cache(),{confirm:this.confirm,checkTabs:this.checkTabs})
        if(recent&&next.info.projectId!==recent.id)throw Error('原路径的项目身份已经变化，请重新选择。')
      }catch(e){
        const message='无法打开项目。'+reason(e)
        if(!await this.confirm('查看只读诊断？',root+'\n'+message))return false
        diagnostic={readOnly:message,root,projectId:'',version:1,name:basename(root),docs:[],folders:[],edges:[],terms:[],issues:[message],
          revision:0,context:'只读诊断',tracked:[],permitted:[]}
      }
    }
    if(!await this.confirmLeave())return false
    if(this.desk.state().tabs.length){
      await this.desk.closeAll()
      if(this.desk.state().tabs.length)return false
    }
    this.desk.resetClosed()
    this.epoch=Math.max(this.epoch,this.view?.revision??0)+1
    if(next)next.view.revision=this.epoch
    this.dispose()
    this.current=next
    this.diagnostic=diagnostic
    if(next){
      const {projectId:id,name}=next.info
      activeProjects.set(next.root,this)
      this.recent=[{id,name,root:next.root},...this.recent.filter(i=>i.root!==next.root)].slice(0,8)
      await mkdir(cache(),{recursive:true,mode:0o700})
      await writeExact(recentFile(),json(this.recent),true).catch(()=>this.desk.notify('最近记录未能保存。'))
    }
    this.desk.notify()
    this.refresh()
    this.window()?.webContents.send('desk:command','show-project')
    return true
  }
  request(req:Request){
    const run=async()=>{
      try{
        if(!req||typeof req.action!=='string'||Object.values(req).some(v=>typeof v==='string'&&v.length>4096))throw Error('项目请求无效。')
        const win=this.window()
        if(!win)return false
        if(['new','open','initialize','recent','close'].includes(req.action))return await this.switchTo(req,win)
        if(req.action==='repairMetadata'){
          const diag=this.diagnostic
          if(!diag||diag.root!==req.dest||activeProjects.has(diag.root))throw Error('请重新选择诊断目录。')
          if(!await restoreMetadata(diag.root,cache(),this.confirm))return false
          return await this.switchTo(req,win)
        }
        const p=this.current
        if(!p||req.projectId!==p.info.projectId||req.revision!==p.view.revision)throw Error('视图已更新，请重新选择。')
        if(this.desk.state().busy)throw Error('正在保存文档，请稍后重试。')
        if(req.action==='refresh'&&p.view.frozen){
          if(!await this.confirm('在当前分支重新打开项目？','已有标签将关闭。请先将未保存内容另存到项目外。'))return false
          return await this.switchTo({action:'recent',id:p.info.projectId,dest:p.root},win)
        }
        this.running=true
        await p.guard()
        const {action,id,dest=''}=req
        const old=p.view.docs
        const path=(id:string|undefined)=>p.doc(id).path
        let open:string|undefined
        if(action==='resume'||action==='rollback'||action==='undo')await p.recover(action)
        else{
          await this.writable(p)
          switch(action){
            case 'refresh':case 'policy':await p.reload();break
            case 'rebuild':await p.rebuild();break
            case 'openDoc':case 'locate':open=path(id);break
            case 'ruleFile':open=rules;break
            case 'register':case 'import':{
              const r=await dialog.showOpenDialog(win,{title:action==='register'?'登记项目内的文件':'复制外部文件至规格文档',defaultPath:p.root,
                properties:action==='register'?['openFile','multiSelections']:['openFile']})
              if(r.canceled||!r.filePaths.length)return false
              if(action==='register'){
                const list=r.filePaths.map(f=>checked(relativeName(p.root,f)))
                await p.register(list)
                open=list[0]
              }else{
                const f=await readSource(r.filePaths[0])
                open=specs+'/'+f.name
                if(!await this.confirm('导入文件副本？',f.path+'\n→ '+join(p.root,open)))return false
                await p.create(open,(f.bom?'\ufeff':'')+f.text)
              }
              break
            }
            case 'newFolder':await p.folder(dest);break
            case 'newDoc':case 'copy':{
              const body=action==='copy'?await textAt(p.root,path(id)):initial(dest)
              if(body===null)throw Error('原件不可用。')
              if(action==='copy')this.checkTabs([join(p.root,path(id))])
              if(!await this.confirm(action==='copy'?'复制文件？':'创建文档？',join(p.root,checked(dest))))return false
              await p.create(dest,body);open=dest;break
            }
            case 'move':case 'reconnect':{
              let to=dest
              if(action==='reconnect'){
                const r=await dialog.showOpenDialog(win,{title:'选择移动后的原件',defaultPath:p.root,properties:['openFile']})
                if(r.canceled||!r.filePaths[0])return false
                to=checked(relativeName(p.root,r.filePaths[0]))
              }
              if(!await p.move(p.doc(id).id,to,req.repair!==false,action==='reconnect'))return false
              break
            }
            case 'remove':await p.remove(p.doc(id).id);break
            case 'restore':await p.restore(p.doc(id).id);break
            case 'link':await p.link(p.doc(id).id,p.doc(req.other).id,req.source??'',req.target??'',req.relation??'说明');break
            case 'unlink':
              if(!await this.confirm('移除手工关系？','保留两个端点的文档内容。'))return false
              await p.unlink(id??'');break
            default:throw Error('未知的项目操作。')
          }
        }
        for(const d of old){
          if(d.deleted)continue
          const after=p.view.docs.find(x=>x.id===d.id&&!x.deleted)
          if(!after||after.path!==d.path)await this.desk.remap(join(p.root,d.path),after?join(p.root,after.path):undefined)
        }
        if(p.view.docs!==old)await this.desk.check()
        if(open){
          const file=await fileAt(p.root,open,open===rules)
          await this.desk.open([file])
          const state=this.desk.state(),tab=state.tabs.find(t=>t.id===state.activeId)
          if(action==='locate'&&tab?.path===file&&req.target){
            const range=locate(open,state.text,req.target)
            if(!range)throw Error('定位已失效或不唯一，原文已打开。')
            win.webContents.send('desk:locate',{id:tab.id,...range})
          }
        }
        return true
      }catch(e){
        if(this.current&&await this.check())await this.current.reload().catch(()=>{})
        this.desk.notify(reason(e));return false
      }finally{this.running=false;this.refresh()}
    }
    const result=this.serial.then(run)
    this.serial=result.then(()=>{},()=>{})
    return result
  }
  async rename(id:string){
    const win=this.window(),tab=this.desk.state().tabs.find(t=>t.id===id)
    if(!win||!tab?.path||tab.dirty)throw Error('请先保存文档再重命名。')
    const p=this.current
    const before=await readSource(tab.path)
    const result=await dialog.showSaveDialog(win,{title:'重命名文档',defaultPath:tab.path})
    if(result.canceled||!result.filePath||result.filePath===tab.path)return
    const to=result.filePath
    if(extname(to).toLowerCase()!==extname(tab.path).toLowerCase())throw Error('请保留原扩展名。')
    if(await exists(to))throw Error('目标已存在，请更换名称。')
    if(this.diagnostic&&[to,tab.path].some(f=>relativeName(this.diagnostic!.root,f)))throw Error('项目正在只读诊断。')
    if(p&&relativeName(p.root,tab.path)){
      const doc=p.match(relativeName(p.root,tab.path))
      if(!doc)throw Error('请先在项目中登记此文档。')
      await this.request({action:'move',dest:checked(relativeName(p.root,to)),id:doc.id,projectId:p.info.projectId,revision:p.view.revision})
      return
    }
    if(p&&relativeName(p.root,to))throw Error('要将外部文件移入项目，请使用导入副本。')
    if(!await this.confirm('重命名此文件？',tab.path+'\n→ '+to+'\n独立文件的外部引用需要手动更新。'))return
    this.checkTabs([before.path,to])
    if(this.current!==p||!this.desk.matchesBase(id,before))throw Error('文档已变化，请刷新后重试。')
    await link(before.path,to)
    const [old,next]=await Promise.all([readSource(before.path),readSource(to)])
    if(!this.desk.matchesBase(id,old)||!this.desk.matchesBase(id,next))throw Error('原件发生变化，两处路径均已保留。')
    await unlink(before.path)
    await this.desk.remap(before.path,to)
  }
}
