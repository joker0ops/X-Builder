import { spawn } from 'node:child_process'
import { mkdtemp, copyFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import electron from 'electron'

const dir=await mkdtemp(join(tmpdir(),'X-Builder-'))
const paths=[]
for(const name of ['交付说明.md','配送数据.json','出库订单.xtable','交付流程.xdiagram']){
  const to=join(dir,name)
  await copyFile(join('fixtures','delivery',name),to)
  paths.push(to)
}
console.log('示例副本保存在临时目录 '+dir+'。如需长期保留，请另存到个人目录。')
const app=spawn(electron,['.',...paths],{stdio:'inherit'})
app.on('exit',code=>{process.exitCode=code??1})
