'use strict';
const {chromium}=require(process.env.XB_PLAYWRIGHT||'playwright-core');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const path=require('node:path'), {pathToFileURL}=require('node:url');
(async()=>{
 const b=await chromium.launch({executablePath:process.env.XB_CHROME,headless:true});
 const url=pathToFileURL(path.resolve('docs/workbench.html')).href;
 const errors=[];
 try{
  const p=await b.newPage({viewport:{width:1440,height:900}});
  p.on('pageerror',e=>{errors.push(e.message);console.error(e)});
  p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())});
  p.setDefaultTimeout(4500);
  const $=s=>p.locator(s), click=s=>$(s).first().click();
  const action=k=>click('#xbar [data-xact="'+k+'"]'), to=id=>click('#xtabs [data-xdoc="'+id+'"]');
  const file=async cb=>{
    const [f]=await Promise.all([p.waitForEvent('download'),cb()]);
    return {name:f.suggestedFilename(),buffer:readFileSync(await f.path()),mimeType:'application/octet-stream'}
  };
  await p.goto(url);
  for(const type of ['png','svg']){
    await click('#view-flow [data-act="menu.file"]');
    const out=await file(()=>click('#view-flow [data-act="'+type+'"]'));
    assert(out.name.endsWith('.'+type));
    if(type==='png'){
      assert.equal(out.buffer.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
      assert(out.buffer.readUInt32BE(16)>500);
    }else assert.match(out.buffer.toString(),/<svg\b[\s\S]*发起支付/);
    console.log(type, out.buffer.length,'bytes');
  }
  await click('#xrail [data-xact="relations"]');
  const links=$('.xneighbor');
  assert.equal(await links.count(),2);
  await $('#xtarget').selectOption('fields');
  await $('#xlinktext').fill('参照');
  await click('#xlinkadd');
  assert.equal(await links.count(),3);
  await p.screenshot({path:'checks/relations.png'});
  await click('[data-xunlink="2"]');assert.equal(await links.count(),2);
  await p.keyboard.press('Escape');
  console.log('Document links added and removed');
  for(const [id,n] of Object.entries({mind:13,flowchart:11,org:13,class:9,usecase:11,wireframe:16})){
    await action('new');assert.equal(await $('[data-xtpl]').count(),6);
    if(id==='mind')await p.screenshot({path:'checks/templates.png'});
    await click('[data-xtpl="'+id+'"]');
    const nodes=$('.xhost:visible [data-node]');
    await nodes.first().waitFor();await p.waitForTimeout(170);
    assert.equal(await nodes.count(),n,id);
    await p.mouse.move(20,20);
    await p.locator('#xmsg.show').waitFor({state:'hidden'});
    await p.waitForTimeout(180);
    await $('.xhost:visible .surface').screenshot({path:'checks/template-'+id+'.png'});
    await click('.xhost:visible [data-kind="rect"]');
    assert.equal(await nodes.count(),n+1);
    const out=await file(()=>action('export'));
    assert.equal(JSON.parse(out.buffer).nodes.length,n+1);
    const previous=await $('.xhost:visible').getAttribute('id');
    await $('#xfopen').setInputFiles(out);
    await p.waitForTimeout(180);
    assert.notEqual(await $('.xhost:visible').getAttribute('id'),previous);
    assert.equal(await nodes.count(),n+1);
    const copy=await file(()=>action('export'));
    assert.deepEqual(JSON.parse(copy.buffer),JSON.parse(out.buffer));
    console.log(id,'insert, download and reopen passed');
  }
  await to('md');
  await click('button[data-mode=source]');
  const src=$('.xm-src'), chart=$('svg[aria-label="Mermaid 流程图"]');
  const code='```mermaid\nflowchart LR\n  A[提交订单] --> B{支付成功?}\n  B -->|是| C[等待发货]\n  B -->|否| D[重新支付]\n```';
  await src.fill(code);await click('button[data-mode=split]');
  await chart.first().waitFor();assert.equal(await chart.count(),1);
  await click('button[data-mode=read]');assert.equal(await chart.count(),1);
  await click('button[data-mode=source]');assert.equal(await src.inputValue(),code);
  const cycle=code.replace('D[重新支付]','A');
  await src.fill(cycle);await click('button[data-mode=split]');
  await p.waitForTimeout(200);assert.equal(await chart.count(),0);
  assert.equal(await src.inputValue(),cycle);
  console.log('Mermaid preview, raw source and unsupported cycle handling passed');
  await to('api');
  const inspect=(s,jsonc=false)=>p.evaluate(([s,c])=>!!XB.json.inspect(s,c),[s,jsonc]);
  for(const s of ['[1,]','{"x":0,}','{"x":0,"x":1}']){
    assert.equal(await inspect(s),true);assert.equal(await inspect(s,true),true);
  }
  assert.equal(await inspect('{/*note*/"x":1}'),true);
  assert.equal(await inspect('{/*note*/"x":1}',true),false);
  console.log('Strict JSON vs JSONC, duplicate keys and trailing commas passed');
  await to('fields');
  const csv=async visible=>{
    await action('export');
    if(visible)await $('#xview').check();
    return (await file(()=>click('[data-ext=csv]'))).buffer.toString().trim();
  };
  const original=await csv(false);
  const order=()=>$('#view-fields tbody td[data-c="0"]').allTextContents();
  const before=await order();
  const sort=async dir=>{await click('#view-fields [data-column="0"]');await click('#view-fields [data-act="'+dir+'"]')};
  await sort('asc');
  const asc=await order();
  await sort('desc');
  const desc=await order();
  assert.notDeepEqual(asc,desc);
  const dir=JSON.stringify(before)===JSON.stringify(desc)?'asc':'desc';
  if(dir==='asc')await sort('asc');
  assert.equal(await csv(false),original);
  const sorted=await csv(true);
  assert.notEqual(original,sorted);
  assert.deepEqual(sorted.split(/\r?\n/).slice(1).map(row=>JSON.parse(row.split(',')[0])),await order());
  await sort('original');assert.deepEqual(await order(),before);
  console.log('Table source order preserved, visible CSV order verified');
  assert.deepEqual(errors,[]);console.log('No HTTP requests or uncaught errors');
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
