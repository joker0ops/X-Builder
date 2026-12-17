const {chromium}=require(process.env.XB_PLAYWRIGHT||'playwright-core');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const path=require('node:path'), {pathToFileURL}=require('node:url');
(async()=>{
const b=await chromium.launch({executablePath:process.env.XB_CHROME,headless:true});
try{
 const p=await b.newPage({viewport:{width:1440,height:900}}),errors=[];
 p.on('pageerror',e=>{console.error(e);errors.push(e.message)});
 p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())});
 p.setDefaultTimeout(3500);
 const $=s=>p.locator(s),click=s=>$(s).first().click(),to=id=>click('#xtabs [data-xdoc="'+id+'"]');
 const action=k=>click('#xbar [data-xact="'+k+'"]');
 const key=k=>p.keyboard.press(k);
 const file=async cb=>{let [f]=await Promise.all([p.waitForEvent('download'),cb()]);return {name:f.suggestedFilename(),buffer:readFileSync(await f.path()),mimeType:'application/octet-stream'}};
 await p.goto(pathToFileURL(path.resolve('docs/workbench.html')).href);
 await p.waitForTimeout(180);
 assert.equal(await $('#xtabs .xtab').count(),4);
 let nodes=$('#view-flow [data-node]'),n=await nodes.count();
 assert(n>=15);
 const node=$('#view-flow [data-node="request"]').first();
 await node.dblclick();
 await $('.inplace').fill('确认测试');await key('Enter');
 assert((await node.textContent()).includes('确认测试'));
 await key('Control+z');assert((await node.textContent()).includes('发起支付'));
 await click('#view-flow [data-kind="rect"]');assert.equal(await nodes.count(),n+1);
 const rect=await nodes.last().boundingBox(),x=rect.x+rect.width/2,y=rect.y+rect.height/2;
 await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+80,y+30,{steps:5});await p.mouse.up();
 assert(Math.abs((await nodes.last().boundingBox()).x-rect.x)>25);
 await action('save');const diagram=await file(()=>action('export'));
 assert.equal(JSON.parse(diagram.buffer).nodes.length,n+1);
 await $('#xfopen').setInputFiles(diagram);
 await p.waitForTimeout(160);assert.equal(await $('.xhost:visible [data-node]').count(),n+1);
 await action('save');console.log('Diagram edit, undo, insert, drag, save, download and reopen passed');
 await to('md');
 await click('button[data-mode="source"]');
 await $('.xm-src').fill('# 编辑测试\n\n文档 **示例**\n\n- 阿尔法\n- 贝塔');
 await click('button[data-mode="split"]');assert.equal(await $('.xm-page strong').first().textContent(),'示例');
 await click('button[data-mode="rich"]');await click('.xm-page h1');await key('End');await p.keyboard.insertText('完成');
 await click('button[data-mode="read"]');assert((await $('.xm-page h1').textContent()).includes('完成'));
 await action('save');assert((await file(()=>action('export'))).buffer.toString().includes('完成'));
 console.log('Markdown source, split, visual edit, reading and export passed');
 await to('api');const input=$('#view-api [aria-label="JSON 源码"]');
 await input.fill('{"a":9007199254740993,"z":true}');await click('#view-api [data-act="format"]');
 assert((await input.inputValue()).includes('9007199254740993'));assert((await input.inputValue()).includes('\n'));
 await click('#view-api [data-act="compact"]');assert.equal(await input.inputValue(),'{"a":9007199254740993,"z":true}');
 await input.fill('{"a":2,"a":3}');
 assert(await $('#view-api [data-act="format"]').isDisabled());
 assert(await $('#view-api [data-act="compact"]').isDisabled());
 assert.equal(await $('#view-api span.xj-error').count(),2);
 await action('agent');assert(await $('#xpackage').count()===0);await key('Escape');
 await input.fill('{"ok":true}');await action('save');
 await action('agent');let pack=await file(()=>click('#xpackage'));assert.equal(JSON.parse(pack.buffer).document.data,'{"ok":true}');
 console.log('JSON precision, format, validation, blocking and offline export passed');
 await to('fields');const cell=$('#view-fields td[data-c="1"][data-r="0"]');
 await cell.dblclick();await p.keyboard.press('Control+a');await p.keyboard.insertText('主订单编号');await key('Enter');assert.equal(await cell.textContent(),'主订单编号');
 const count=await $('.xt-grid tbody tr').count();await click('#view-fields [data-act="addRow"]');assert.equal(await $('.xt-grid tbody tr').count(),count+1);
 await click('#view-fields [data-act="undo"]');assert.equal(await $('.xt-grid tbody tr').count(),count);
 await $('#view-fields [aria-label=筛选所有列]').fill('主订单编号');assert.equal(await $('.xt-grid tbody tr').count(),1);
 await action('save');await action('export');let csv=await file(()=>click('[data-ext="csv"]'));assert(csv.buffer.toString().includes('主订单编号'));
 await $('#xfopen').setInputFiles(csv);await p.waitForTimeout(160);assert.equal(await $('.xhost:visible .xt-grid tbody tr').count(),count);
 await action('save');console.log('Table edit, add, undo, filter, save, CSV download and reopen passed');
 await to('flow');await p.reload();await p.waitForTimeout(180);assert.equal(await nodes.count(),n+1);
 await to('md');assert((await $('.xm-page h1').textContent()).includes('完成'));
 await to('api');assert.equal(await input.inputValue(),'{"ok":true}');
 await to('fields');assert.equal(await cell.textContent(),'主订单编号');
 await click('#xrail [data-xact="terms"]');assert((await $('.xhost:visible').innerText()).includes('术语'));
 await to('md');await click('#xrail [data-xact="relations"]');await click('#xform [data-xdoc="flow"]');
 await action('new');await click('[data-xnew="json"]');await $('#xname').fill('空白测试');await key('Enter');
 await click('.xtab[aria-selected="true"] .xclose');await click('#xdiscard');assert.equal(await p.getByText('空白测试.json').filter({visible:true}).count(),0);assert.equal(await $('#xtabs [title="空白测试.json"]').count(),0);
 console.log('All four saved copies reopened, glossary, links, new, rename and discard passed');
 for(const width of [1024,1280,1440,1920]){
  await p.setViewportSize({width,height:Math.round(width*0.63)});
  for (const id of ['flow','md','api','fields']){
   await to(id);await p.waitForTimeout(60);
   assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),width+' '+id+' overflow');
  }
 }
 assert.deepEqual(errors,[]);console.log('4 viewport sizes, 0 HTTP requests, 0 uncaught errors');
}finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
