import {app,dialog,type BrowserWindow} from 'electron'
import {join} from 'node:path'
import {readSource,type SourceFile} from '../../../packages/documents/src/open'
import {writeExact} from '../../../packages/project/src/paths'
import {startBridge} from '../../../packages/bridge/src'
import {check,fail,record,safeError,sensitive,hash,key} from '../../../packages/agent/src/grants'
import {requirements} from '../../../packages/agent/src/drafts'
import {Channel,type Draft} from './channel'
import type {ProjectController} from './projects'
import type {Desk} from './desk'
type Client={id:string,name:string,version:string}
type Args=Record<string,unknown>
const stateDir=()=>join(app.getPath('userData'),'agent')
let serving:AgentController|undefined
export class AgentController{
  private bridge?:Awaited<ReturnType<typeof startBridge>>
  private channel?:Channel
  private clients=new Map<string,Client>()
  private invites=new Set<string>()
  private selects=new Map<string,{signature:string,value:unknown}>()
  private serial:Promise<unknown>=Promise.resolve()
  private revision=0
  private closed=false
  constructor(private projects:ProjectController,private desk:Desk,private window:()=>BrowserWindow|null,private refresh:()=>void){}
  sync(){
    const project=this.projects.current
    if(project!==this.channel?.project){
      this.channel?.dispose()
      this.channel=project?new Channel(project,this.desk,stateDir()):undefined
      this.selects.clear()
      this.revision++
    }
    return {pending:this.channel?.book.count()??0,enabled:!!this.bridge,revision:this.revision}
  }
  get unsavedProject(){return !!this.channel?.book.unsavedProject}
  async confirmLeave(){
    if(!this.unsavedProject)return true
    return this.confirm('放弃未保存的项目建议？','还有关系或新文档变更尚未写入。取消后可在提案审阅中保存整批。确认将丢弃本次暂存，已保存的文件不受影响。')
  }
  private changed(){this.revision++;this.refresh()}
  private queue<T>(fn:()=>Promise<T>){
    const task=this.serial.then(fn)
    this.serial=task.catch(()=>{})
    return task
  }
  private owner(){return this.window()??fail('HOST_OFFLINE')}
  private async confirm(message:string,detail:string){
    const res=await dialog.showMessageBox(this.owner(),{type:'question',message,detail,buttons:['取消','确认'],cancelId:0,defaultId:0})
    return res.response===1
  }
  private async start(){
    if(this.bridge)return
    check(!serving,'BUSY','请先在另一窗口停止工具桥。')
    serving=this
    try{
      this.bridge=await startBridge({
        directory:stateDir(),
        pair:async({id,name,version,code})=>{
          this.invites.add(id)
          const accepted=await this.confirm('核对配对码 '+code,name+' · '+version+'\n请与客户端显示的六位码比对。配对后仍需单独预览并授权文档。')
          if(!this.invites.delete(id)||!accepted||this.closed||!this.bridge)return false
          this.clients.set(id,{id,name,version})
          this.changed()
          return true
        },
        call:(id,name,input)=>this.queue(async()=>{
          try{
            check(this.clients.has(id)&&this.bridge,'DENIED')
            this.sync()
            if(name==='xb_project_select'){
              check(key(input.requestId))
              const k=id+'/'+input.requestId,previous=this.selects.get(k)
              if(previous){check(previous.signature===hash(input),'REQUEST_ID_REUSED');return previous.value}
              if(input.action==='open'||input.action==='new'){
                const allow=await this.confirm('客户端请求选择项目',String(input.purpose)+'\n仅由你选择目录，文档需另行授权。')
                if(!allow||!this.clients.has(id)||!await this.projects.request({action:input.action}))return {ok:false,cancelled:true}
              }
              this.sync()
              const value=this.channel?{ok:true,...this.channel.info(),authorized:false}:{ok:false,cancelled:true}
              this.selects.set(k,{signature:hash(input),value})
              this.owner().webContents.send('desk:command','agent')
              return value
            }
            if(!this.channel&&name==='xb_capabilities')return {ok:true,tools:['xb_capabilities','xb_project_select'],authorized:false}
            const ch=this.channel??fail('DENIED')
            const result=await ch.call(id,name,input)
            check(this.clients.has(id)&&ch===this.channel,'DENIED')
            if(name==='xb_propose'||name==='xb_report')this.changed()
            return result
          }catch(err){
            const result=safeError(err)
            if(['POLICY_CHANGED','CONTEXT_CHANGED','DENIED'].includes(result.error.code))this.changed()
            return result
          }
        }),
        disconnect:id=>{
          this.invites.delete(id);this.clients.delete(id)
          this.channel?.disconnect(id);this.changed()
        },
      })
      if(this.closed)this.stop()
    }catch(e){serving=undefined;throw e}
  }
  private stop(){
    this.bridge?.close()
    this.bridge=undefined
    this.invites.clear()
    for(const id of this.clients.keys())this.channel?.disconnect(id)
    this.clients.clear()
    if(serving===this)serving=undefined
  }
  dispose(){this.closed=true;this.stop();this.channel?.dispose()}
  saved(file:SourceFile){this.channel?.book.saved(file);this.changed()}
  async batch(id:string,close:boolean){
    return this.channel?.book.beforeSave(id,close,async()=>{
      const {response}=await dialog.showMessageBox(this.owner(),{type:'question',message:'此文档属于未保存的跨文档批次。',
        buttons:['取消关闭','保存整批','撤回整批修改'],cancelId:0,defaultId:0})
      return response===1?'save':response===2?'undo':'cancel'
    })
  }
  view(){
    const bridge=app.isPackaged?join(process.resourcesPath,'x-builder','stdio.cjs'):join(app.getAppPath(),'build','stdio.cjs')
    return {running:!!this.bridge,clients:[...this.clients.values()],project:this.channel?.view(),
      skill:app.isPackaged?join(process.resourcesPath,'x-builder','skills','x-builder'):join(app.getAppPath(),'skills','x-builder'),
      config:JSON.stringify({mcpServers:{'x-builder':{command:'node',args:[bridge,'--directory',stateDir()]}}},null,2)}
  }
  async command(action:string,data:Args){
    try{
      check(typeof action==='string'&&record(data))
      // Revoke before a queued read can resume or return any content.
      const id=String(data.id??'')
      if(action==='stop'){this.stop();return {ok:true}}
      if(action==='disconnect'){this.channel?.disconnect(id);this.bridge?.disconnect(id);return {ok:true}}
      if(action==='revoke'){await (this.channel??fail('DENIED')).revoke(id);return {ok:true}}
      const value=await this.queue(async()=>{
        this.sync()
        const ch=this.channel
        if(action==='view')return this.view()
        if(action==='start'){await this.start();return}
        if(action==='requirements'){this.desk.newText('markdown',requirements(data));return}
        if(action==='excerpt'){
          const s=this.desk.state()
          check(s.activeId===id&&s.text&&typeof data.start==='number'&&typeof data.end==='number')
          const value=s.text.slice(Number(data.start),Number(data.end))
          check(value&&!sensitive(value),'DENIED','请在源码中选择一段不含敏感信息的文本。')
          const out=await dialog.showSaveDialog(this.owner(),{title:'导出手工转交的选中文本',defaultPath:'选段.txt'})
          if(!out.canceled&&out.filePath){check(out.filePath.endsWith('.txt'));await writeExact(out.filePath,value,false)}
          return
        }
        if(!ch)fail('DENIED','请先打开项目。')
        const p=ch.project
        if(action==='historyFor'){await ch.book.historyFor(id,data.redo===true);return}
        if(action==='reject'||action==='cancel'){ch.book.reject(id,data.groups as string[],action==='cancel');return}
        check(!p.view.frozen&&!p.view.pending&&await this.projects.check(),'CONTEXT_CHANGED')
        if(action==='choices')return ch.choices(id)
        if(action==='preview')return ch.preview(data as Draft)
        if(action==='grant'){
          const client=String(data.client??'')
          let path:string|undefined
          if(!client){
            const out=await dialog.showSaveDialog(this.owner(),{title:'导出授权范围',defaultPath:'文档-'+id.slice(0,8)+'.xbcontext.json'})
            if(out.canceled||!out.filePath)return null
            path=out.filePath
          }else check(this.clients.has(client),'DENIED')
          const result=await ch.grant(id,client,path)
          if(client&&!this.clients.has(client)){ch.disconnect(client);fail('DENIED')}
          return result
        }
        if(action==='import'){
          const input=await dialog.showOpenDialog(this.owner(),{title:'导入待审提案',filters:[{name:'X-Builder 提案',extensions:['json']}],properties:['openFile']})
          if(input.canceled||!input.filePaths[0])return null
          check(/\.xbproposal\.json$/i.test(input.filePaths[0]),'INVALID_OPERATION','请选择 .xbproposal.json 文件。')
          return ch.receive((await readSource(input.filePaths[0])).text,detail=>this.confirm('重新授权原交换范围？',detail))
        }
        if(action==='analysis'){
          const choices=data.choices as Draft['choices']
          const result=await ch.analysis(choices)
          if(!choices.length)return result
          this.desk.newText('markdown',result);return
        }
        if(action==='apply'){await ch.book.apply(id,data.groups as string[]);return}
        if(action==='history'){await ch.book.history(id,data.redo===true);return}
        if(action==='save'){await ch.book.save(id);return}
        if(action==='handoff.locate'){
          const path=join(p.root,p.doc(id).path)
          await this.desk.open([path])
          const tab=this.desk.buffer(path)??fail('DENIED')
          this.owner().webContents.send('desk:locate',{id:tab.id,start:Number(data.start),end:Number(data.end)})
          return
        }
        if(action==='locate'){
          const diff=ch.book.summaries().find(v=>v.proposalId===id)?.diffs[Number(data.index)]??fail('DENIED')
          const path=join(p.root,p.doc(diff.docId).path)
          await this.desk.open([path])
          const tab=this.desk.buffer(path)??fail('DENIED')
          this.owner().webContents.send('desk:locate',{id:tab.id,start:diff.start,end:diff.end,anchor:diff.anchor})
          return
        }
        if(action.startsWith('handoff.')){
          let paths:string[]=[]
          if(['handoff.workspace','handoff.import','handoff.evidence'].includes(action)){
            const result=await dialog.showOpenDialog(this.owner(),{title:action==='handoff.workspace'?'选择独立 Git 工作区':'选择本地报告或证据',
              properties:action==='handoff.workspace'?['openDirectory']:action==='handoff.evidence'?['openFile','multiSelections']:['openFile']})
            if(result.canceled)return ch.handoffs.view()
            paths=result.filePaths
          }
          await ch.handoffs.update(p.view)
          return ch.handoffs.run(action,data,paths)
        }
        fail('INVALID_OPERATION')
      })
      return {ok:true,value}
    }catch(e){return {ok:false,error:e instanceof Error?e.message:'操作未完成。'}}
    finally{if(!['view','preview','choices'].includes(action))this.changed()}
  }
}
