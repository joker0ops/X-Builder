const {chromium}=require(process.env.XB_PLAYWRIGHT||'playwright-core');

const path=require('node:path'), {pathToFileURL}=require('node:url');
(async()=>{
const b=await chromium.launch({executablePath:process.env.XB_CHROME,headless:true});
try{
const p=await b.newPage({viewport:{width:1440,height:900}});
p.on('pageerror',e=>console.error(e));p.on('console',m=>m.type()==='error'&&console.error(m.text()));
p.setDefaultTimeout(3000);
await p.goto(pathToFileURL(path.resolve('docs/workbench.html')).href);
for(const t of ['flow','md','api','fields']){
 await p.locator('#xtabs [data-xdoc="'+t+'"]').click();
 await p.waitForTimeout(260);
 await p.screenshot({path:'checks/'+t+'.png'});
 console.log(t,await p.locator('#view-'+t).evaluate(h=>[h.clientWidth,h.clientHeight,h.scrollWidth,h.scrollHeight]));
}
await p.locator('#xtabs [data-xdoc="flow"]').click();
await p.setViewportSize({width:1152,height:720});await p.waitForTimeout(250);
await p.screenshot({path:'checks/small.png'});
}finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
