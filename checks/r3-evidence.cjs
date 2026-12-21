// Verify the saved evidence on any host, independently of Electron, Git or a local release folder.
'use strict'
const assert = require('node:assert/strict')
const { readFileSync, readdirSync } = require('node:fs')
const { join } = require('node:path')
const { createHash } = require('node:crypto')
const root = join(__dirname,'..','evidence','r3')
const read = name => readFileSync(join(root,name),'utf8').replace(/^\uFEFF/,'')
const load = name => JSON.parse(read(name))
const sha = data => createHash('sha256').update(data).digest('hex')
const checksum = value => {
  assert.match(value,/^[a-f0-9]{64}$/i)
  return value.toLowerCase()
}
const pkg = load('windows-package.json')
const asar = checksum(pkg.appAsarSHA256)
assert.equal(pkg.file,'X-Builder-0.6.0-win-x64.exe')
checksum(pkg.installerSHA256)
assert.equal(pkg.installed,false)
const names = readdirSync(root).filter(n=>n.endsWith('-win32.json')).sort()
assert.equal(names.length,15)
assert.deepEqual(names,pkg.matchingReports.map(n=>n+'-win32.json').sort())
const desktop = read('desktop-r3-final.txt').split(/\r?\n/).filter(line=>line.startsWith('PASS '))
const expectedChecks = []
let count = 0
for (const name of names) {
  const r = load(name)
  assert.equal(r.os,'win32',name)
  assert.equal(checksum(r.appAsarSHA256),asar,name)
  assert.equal(r.result,'passed',name)
  assert.deepEqual(r.errors,[],name)
  assert(r.checks.length>0,name)
  expectedChecks.push(...r.checks.map(item=>'PASS '+item))
  count += r.checks.length
}
assert.deepEqual(desktop.sort(),expectedChecks.sort())
assert.equal(count,pkg.passedChecks)
const bridge = load('r3-bridge-win32.json')
assert.equal(bridge.modelTurns,0)
assert.equal(bridge.clients.length,2)
assert.match(bridge.clientMode,/Codex CLI/)
assert.equal(checksum(bridge.adapterSHA256),checksum(pkg.resourcesSHA256['stdio.cjs']))
const exchange = load('r3-exchange-win32.json')
assert.equal(exchange.example,'scripts/example-proposal.mjs')
const files = Object.entries(exchange.skill)
assert.equal(files.length,5)
for(const [key,value] of files){
  const path = ('skills/x-builder/'+key).replaceAll('/','\\')
  assert.equal(checksum(value),checksum(pkg.resourcesSHA256[path]),key)
}
const runs = load('r3-handoff-win32.json').runs
assert.deepEqual(runs.map(run=>run.data.results[0].exitCode),[1,0])
assert.notEqual(runs[0].data.candidateCommit,runs[1].data.candidateCommit)
assert.deepEqual(runs[0].data.results[0].assertions,runs[1].data.results[0].assertions)
for(const run of runs){
  assert.equal(sha(run.output),run.data.evidence[0].sha256)
  assert.equal(sha(JSON.stringify(run.data)),run.reportHash)
}
const flow = load('r3-project-proposal-win32.json').states
assert.equal(flow[0].links,0)
assert.equal(flow.at(-1).linksSHA256,flow[0].linksSHA256)
assert.equal(flow.at(-1).graphSHA256,flow[0].graphSHA256)
const log = read('verify-r3.txt')
assert.match(log,/ℹ fail 0\b/)
assert.match(log,/ℹ skipped 0\b/)
assert.match(log,/official MCP SDK interoperates/)
assert.match(log,/TC-A07 undo preserves disk/)
console.log(log.match(/ℹ pass \d+/)[0], 'contracts,',count,'desktop checks,',names.length,'matching reports,',files.length+1,'bundled resources')
const limits = {startup:3000,markdownOpen:2000,jsonOpen:2000,markdownInput:100,jsonInput:100,
  tableOpen:3000,tableScrollFrame:33,nativeSave:800,projectSearch:300,diagramDragFrame:33,diagramRoute:300}
function checkPerformance(name, keys) {
  const r = load(name)
  assert.equal(r.case,'TC-C05')
  assert.equal(r.app.version,'0.6.0')
  assert.equal(r.machine.platform,'win32')
  assert.equal(r.smoke,false)
  assert(r.finished)
  assert.deepEqual(r.errors,[])
  assert.equal(r.method.count,30)
  assert.equal(r.method.warmup,5)
  assert.deepEqual(r.app.window,[1440,900])
  const over = []
  for (const key of keys){
    const budget = limits[key]
    const m = r.metrics[key]
    assert.equal(m.budgetMs,budget,key)
    assert.equal(m.warmup.length,key==='startup'?0:5,key)
    assert.equal(m.samples.length,30,key)
    const all = m.samples.flat().sort((a,b)=>a-b)
    assert(all.every(n=>Number.isFinite(n)&&n>=0))
    assert.equal(all.length,m.n,key)
    assert.equal(all[Math.ceil(all.length*0.95)-1],m.p95Ms,key)
    if(m.p95Ms>budget)over.push(key)
  }
  assert.deepEqual(over.sort(),r.overBudget.slice().sort())
  assert.equal(r.status,over.length?'超预算':'已采集所选项')
  const matches = checksum(r.app.appAsarSHA256)===asar
  console.log(name, matches?'installer':'earlier build', (keys.length-over.length)+'/'+keys.length,'within budget')
  return { r, matches }
}
let final, interrupted
let fullCount = 0
for(const name of readdirSync(root).filter(n=>/^tc-c05-win32-\d+\.json$/.test(n)).sort()){
  const { r, matches } = checkPerformance(name,Object.keys(limits))
  assert.deepEqual(r.selected,['startup','markdown','json','save','table','search','diagram'])
  fullCount++
  if(matches && r.foreground)final = r
  if(matches && !r.foreground)interrupted = r
}
assert.equal(fullCount,6)
assert(interrupted,'Missing earlier measurement of the installer payload')
assert.deepEqual(interrupted.overBudget.slice().sort(),['diagramRoute','jsonInput'])
assert.equal(interrupted.display.find(s=>s.minimized)?.round,17)
assert(final,'Missing full foreground sample for the installer payload')
assert.deepEqual(final.overBudget,[])
assert.deepEqual(final.fixtures.json,interrupted.fixtures.json)
assert.deepEqual(final.fixtures.diagram,interrupted.fixtures.diagram)
assert.equal(final.keepDisplay,true)
assert.equal(final.display.length,35)
for (const [i,sample] of final.display.entries()) {
  assert.equal(sample.round,i-4)
  assert.equal(sample.visibility,'visible')
  assert(sample.focus && sample.visible && !sample.minimized)
  const series = final.metrics.diagramDragFrame
  assert.equal(sample.frames,(i<5?series.warmup[i]:series.samples[i-5]).length)
}
for(let i=1; i<=3; i++){
  const keys = ['jsonOpen','jsonInput']
  const {r,matches} = checkPerformance('json-isolated-'+i+'-win.json',keys)
  assert(matches)
  assert.equal(r.foreground,true)
  assert.deepEqual(r.overBudget,[])
  assert.deepEqual(r.selected,['json'])
  assert.deepEqual(r.fixtures.json,final.fixtures.json)
  for(const [key,m] of Object.entries(r.metrics)){
    if(!keys.includes(key))assert.equal(m.samples.length,0)
  }
}
