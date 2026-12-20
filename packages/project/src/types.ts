export const base='.xbuilder'
export const specs=base+'/docs'
export const glossary=base+'/glossary.xtable'
export const linksFile=base+'/links.json'
export const registryFile=base+'/registry.json'
export const graphFile=base+'/graph.json'
export const manifest=base+'/project.json'
export const rules=base+'/.readignore'
export type ProjectInfo={version:1,projectId:string,name:string}
export type Doc={id:string,path:string,hash:string,kind:string,deleted?:string}
export type Term={id:string,domain:string,name:string,definition:string}
export type Binding={id:string,from:string,to:string,relation:string,source:string,target:string,fromHash?:string,toHash?:string}
export type Relation=Binding & {origin:'manual'|'parsed',status:'ok'|'broken'|'stale',detail:string}
export type ProjectView=ProjectInfo & {
  root:string,docs:Doc[],terms:Term[],edges:Relation[],issues:string[],folders:string[],
  pending?:{title:string,paths:string[]},undo?:string,revision:number,context:string,
  frozen?:string,policy?:string,tracked:string[],permitted:string[],readOnly?:string
}
export type Request={
  action:'new'|'open'|'repairMetadata'|'initialize'|'recent'|'close'|'refresh'|'register'|'import'|'newFolder'|'openDoc'|'newDoc'|
    'copy'|'move'|'remove'|'restore'|'reconnect'|'link'|'unlink'|'rebuild'|'undo'|'resume'|'rollback'|'policy'|'ruleFile'|'locate',
  revision?:number,projectId?:string,id?:string,dest?:string,kind?:string,source?:string,target?:string,
  relation?:string,other?:string,repair?:boolean,folder?:string
}
