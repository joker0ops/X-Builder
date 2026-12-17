'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const src = name => fs.readFileSync(path.join(__dirname,name),'utf8');
const scripts = ['diagram.js','templates.js','markdown.js','data.js','workspace.js'].map(name => {
  const text=src(name);
  new vm.Script(text, { filename: name });
  if(/<\/script\b/i.test(text))throw Error(name+' contains an inline script terminator');
  return '<script>\n'+text+'\n</script>';
});
const html=src('frame.html').replace('<!-- insert scripts -->',()=>scripts.join('\n'));
const dest=path.resolve(__dirname,'../docs/workbench.html');
fs.writeFileSync(dest,html,'utf8');
console.log('Built '+dest+' ('+Buffer.byteLength(html)+' bytes)');
