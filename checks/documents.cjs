'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname,'..');
const read = file=>fs.readFileSync(path.join(root,file),'utf8');
const lines = text=>text.split(/\r?\n/);
const prd=read('docs/PRD.md'), original=read('docs/PRD.original.md');
const raw=lines(original).filter(x=>x.trim());
const current=lines(prd);
assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(root,'docs/PRD.original.md'))).digest('hex'),
  'b7e2dd3de1384b5b3b8773fa1fed96a05c099eb88323ca7f15f516d8790b04b7');
let cursor=0;
for(const line of raw) {
  const index=current.indexOf(line,cursor);
  assert(index>=0,'Original line changed or moved: '+line.slice(0,100));
  cursor=index+1;
}
console.log('Original SHA-256 verified. All '+raw.length+' nonblank lines retained verbatim in order.');
const indexFile='docs/traceability.md';
const updateIndex=process.argv.includes('--write-index');
const files=['README.md','docs/PRD.md','docs/editors.md','docs/development-plan.md','docs/agent-interface.md','docs/acceptance.md'];
if(!updateIndex)files.push(indexFile,'docs/desktop-guide.md','docs/r2-diagram.md','docs/r2-data.md','docs/r2-project.md','docs/r2-policy.md','evidence/r2/README.md',
  'docs/r3-guide.md','docs/r3-release.md','docs/r3-acceptance.md','docs/r3-handoff.md','docs/r3-bridge.md','docs/r3-performance.md',
  'skills/x-builder/SKILL.md','skills/x-builder/references/operations.md','skills/x-builder/references/exchange.md',
  'skills/x-builder/references/handoff.md','evidence/r3/README.md');
let links=0,tables=0,examples=0;
const jsonExamples=[];
for(const name of files) {
  let fence=null,block=[],columns=0;
  for(const [i,line] of lines(read(name)).entries()){
    const at=name+':'+(i+1);
    if(line.startsWith('```')){
      if(fence===null){fence=line.slice(3).trim();block=[]}
      else {
        if(fence==='json'){jsonExamples.push(JSON.parse(block.join('\n')));examples++}
        fence=null;
      }
      columns=0;
      continue;
    }
    if(fence!==null){block.push(line);continue}
    if(line.startsWith('|')){
      const count=line.replace(/\\\|/g,'').split('|').length-2;
      assert(line.trimEnd().endsWith('|'),at+' unterminated table');
      if(!columns){columns=count;tables++}
      assert.equal(count,columns,at+' table columns');
    }else columns=0;
    for(const m of line.replace(/`[^`]*`/g,'').matchAll(/\[[^\]]+\]\(([^)]+)\)/g)){
      const target=m[1].split('#')[0];
      if(!target||/^https?:\/\//.test(target))continue;
      if(updateIndex&&path.basename(target)==='traceability.md')continue;
      const resolved=path.resolve(root,path.dirname(name),decodeURIComponent(target));
      assert(!path.relative(root,resolved).startsWith('..'),at+' outside bundle');
      assert(fs.existsSync(resolved)&&fs.statSync(resolved).isFile(),at+' missing local file '+target);
      links++;
    }
  }
  assert.equal(fence,null,name+' unterminated code block');
}
const diagram=jsonExamples.find(x=>x.format==='x-builder.diagram');
const operation=jsonExamples.find(x=>x.documents)?.documents[0].operations[0];
const node=diagram.pages.find(p=>p.id===operation.target.pageId).nodes.find(n=>n.id===operation.target.nodeId);
assert.equal(node.text,operation.expect.text);
const data=JSON.parse(read('fixtures/order.json'));
const rows=lines(read('fixtures/order-fields.csv')).slice(1).filter(Boolean);
for(const row of rows){
  const [,name,,pointer,value]=row.split(',');
  const actual=pointer.slice(1).split('/').reduce((obj,part)=>obj[part],data);
  assert.equal(String(actual),value,name+' '+pointer);
}
assert.equal(data.items[0].quantity,2);
assert.equal(data.items[1].quantity,1);
assert.equal(data.orderId,'000012');
console.log(links+' local links, '+tables+' tables, '+examples+' JSON blocks, proposal target and '+rows.length+' fixture pointers verified.');
const tasks=lines(read('docs/development-plan.md')).filter(x=>/^\| W\d\d /.test(x));
const cases=lines(read('docs/acceptance.md')).filter(x=>/^\| TC-[A-Z]\d\d /.test(x));
if(!updateIndex){
  const matrix=lines(read('docs/r3-acceptance.md')).filter(x=>/^\| TC-[A-Z]\d\d /.test(x));
  const pair=row=>row.split('|').slice(1,3).map(x=>x.trim());
  assert.deepEqual(matrix.map(pair),cases.map(pair),'R3 acceptance rows or requirements differ from the source');
}
const ids=new Set(),coverage=new Set(),requirements=new Set();
const expand=s=>s.split('、').flatMap(part=>{
  const m=part.match(/^([A-Z])(\d\d)(?:–\1?(\d\d))?$/);
  assert(m,'Unexpected ID range '+part);
  const a=+m[2],b=+(m[3]||m[2]);
  assert(b>=a);
  return Array.from({length:b-a+1},(_,i)=>m[1]+String(a+i).padStart(2,'0'));
});
for(const match of prd.matchAll(/【(?:补充|修正) · ([A-Z]\d\d(?:–[A-Z]\d\d)?)】/g)){
  for(const id of expand(match[1]))requirements.add(id);
}
const coveredRequirements=new Set(), byReq=new Map(), taskFor=new Map();
for(const line of cases){
  const parts=line.split('|').map(x=>x.trim()),id=parts[1].slice(3);
  assert(!ids.has(id),'Repeated test '+id);ids.add(id);
  for(const req of expand(parts[2])){
    assert(requirements.has(req),'Unknown requirement '+req+' for test '+id);
    coveredRequirements.add(req);
    if(!byReq.has(req))byReq.set(req,[]);
    byReq.get(req).push(id);
  }
}
assert.deepEqual(coveredRequirements,requirements);
assert.equal(ids.size,60);assert.equal(tasks.length,13);
const previous=new Set();
for(const [i,line] of tasks.entries()){
  const parts=line.split('|').map(x=>x.trim()),id=parts[1].split(' ')[0];
  assert.equal(id,'W'+String(i+1).padStart(2,'0'));
  if(parts[2]!=='无')for(const dep of expand(parts[2]))assert(previous.has(dep),id+' requires later or absent '+dep);
  for(const test of expand(parts[4].replace('、全量回归',''))){
    assert(ids.has(test),id+' missing test '+test);
    assert(!coverage.has(test),'Duplicate test ownership '+test);
    coverage.add(test);
    taskFor.set(test,id);
  }
  previous.add(id);
}
assert.deepEqual(ids,coverage);
for(const n of ['docs/PRD.md','docs/agent-interface.md']){
  const flows=[...read(n).matchAll(/^\| (A0[1-8])\b/gm)].map(m=>m[1]);
  assert.deepEqual(flows,expand('A01–A08'),n+' skill flows');
}
console.log(requirements.size+' requirement IDs, 8 Skill flows, 13 ordered tasks, 60 uniquely assigned tests.');
const scripts=['diagram.js','templates.js','markdown.js','data.js','workspace.js'].map(n=>'<script>\n'+read('prototype/'+n)+'\n</script>');
const expected=read('prototype/frame.html').replace('<!-- insert scripts -->',()=>scripts.join('\n'));
assert(expected===read('docs/workbench.html'),'Stale prototype. Run node prototype/build.cjs');
console.log('Standalone HTML matches sources.');
const subjects={
  P01:'打开普通文件与项目入口',P02:'新建、打开及损坏项目处理',P03:'真实路径、移动、引用和删除',
  E01:'多标签、历史、保存、恢复与冲突',E02:'文档主格式、导入导出与兼容',
  G01:'图形库、六个菜单、样式与排列',G02:'端口、吸附、布线、复制与撤销',G03:'右键平移、菜单与输入法',G04:'图种专用组件和操作',
  T01:'表格导航、批处理和视图',T02:'列类型与分隔文本交换',
  J01:'严格 JSON、注释和 JSONC',J02:'结构树、诊断、精度和格式化',
  M01:'可视编辑、组件插入和视图切换',M02:'扩展块、图片、安全及图表引用',
  S01:'词典与稳定语义',S02:'可重建的文档和代码关系',S03:'授权范围与读取排除规则',
  A01:'创建与分析项目',A02:'澄清并形成需求',A03:'提议修改和差异预览',A04:'代码实施交接',
  A05:'验证报告与证据',A06:'规格和实现差异审查',A07:'编辑器提案与分组撤销',A08:'分支与工作树隔离',
  U01:'窗口、自适应布局与可访问性',U02:'三端交付、可用性和性能'
};
assert.deepEqual(new Set(Object.keys(subjects)),requirements);
const index=[
  '# 需求、任务与验收追踪表','',
  '[增补版 PRD](PRD.md) · [编辑器细则](editors.md) · [开发任务](development-plan.md) · [智能体接口](agent-interface.md) · [验收用例](acceptance.md)','',
  '左列对应 PRD 的补充和修正，右列对应桌面版待执行用例。按编号查阅具体条件。一个任务可能只完成某项需求的一部分。涉及多任务的需求，须合并核对所有相关证据。','',
  '| 需求 | 核心行为 | 关联任务 | 关联用例 |','|---|---|---|---|',
  ...Array.from(requirements,id=>{
    const tests=byReq.get(id).slice().sort();
    const tasks=[...new Set(tests.map(x=>taskFor.get(x)))].sort();
    return '| '+id+' | '+subjects[id]+' | '+tasks.join('、')+' | '+tests.map(x=>'TC-'+x).join('、')+' |';
  }),'',
  '表内映射由开发方案与验收清单生成。用 `node checks/documents.cjs --write-index` 重建，再用 `node checks/documents.cjs` 复核。编号齐全只表明存在映射，不代表已通过测试。',''
].join('\n');
if(updateIndex)fs.writeFileSync(path.join(root,indexFile),index);
assert.equal(read(indexFile).replace(/\r\n/g,'\n'),index,'Run node checks/documents.cjs --write-index');
console.log('Traceability index '+(updateIndex?'generated.':'verified.'));
