// Patch only the reviewed supplier and COGS modules. Preserve the deployed
// queue, reporting integrations and its durable deferRefresh callback.
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const ts = require('typescript');
const {compile: compileSupplier} = require('./patch-hosted-supplier-currencies.cjs');
const root = path.resolve(__dirname, '..');
const expected = {
  'supplier/sheet':'1516970885608c5b795dc44c73ec389e9e4f3ae167dc96e11a4b257ac625c07a',
  'supplier/plan':'665b30cbabae3ed8b330fae99f5c8fca69ce6922a7133cfe6be72feebf8957b9',
  'supplier/sync':'3fbe3465aaf62439e631955f4f95adaaf14f075e0a4bcd1ab870a9cec00c7a50',
  'cogs/data':'604f8083b53cd85e90d6c81a3363ec4e15b59085c4ca34fccb0cdf4236b131eb',
  'cogs/order-cost':'6eb8000d8257b8c61dc4308d16f9239eb99cdf655ba9cf47e0e16a75bc3057a4',
  'cogs/refresh':'42555c900deb6aff7a66ff12ddce4e125688ae505600b30cfc42353655b00c9e',
};
function block(source,name) {
  const marker=`// src/lib/${name}.ts\n`, start=source.indexOf(marker);
  if(start<0 || source.indexOf(marker,start+1)>=0) throw Error(`Expected one ${name} module`);
  const end=source.indexOf('\n// src/',start+marker.length);
  if(end<0) throw Error(`Missing end of ${name} module`);
  return source.slice(start,end);
}
function compile(name) {
  if(name.startsWith('supplier/')) return compileSupplier(name.slice('supplier/'.length));
  let source=fs.readFileSync(path.join(root,`src/lib/${name}.ts`),'utf8');
  const ast=ts.createSourceFile(name+'.ts',source,ts.ScriptTarget.Latest,true);
  for(const node of [...ast.statements.filter(ts.isImportDeclaration)].reverse())
    source=source.slice(0,node.getFullStart())+source.slice(node.end);
  const code=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText
    .replace(/^export (?=(?:async )?(?:function|const|let|class)\b)/gm,'').replace(/^export \{\};?\s*$/gm,'');
  return `// src/lib/${name}.ts\n${code.trim()}\n`;
}
function patchHostedSupplierUnpriced(source) {
  source=source.replace(/\r\n/g,'\n');
  let updated=source;
  for(const [name,hash] of Object.entries(expected)) {
    const before=block(source,name), after=compile(name);
    if(before!==after && createHash('sha256').update(before).digest('hex')!==hash)
      throw Error(`Deployed ${name} differs from the reviewed baseline; review before patching`);
    updated=updated.replace(before,after);
  }
  return updated;
}
module.exports={block,compile,patchHostedSupplierUnpriced};
if(require.main===module) {
  const [input,output]=process.argv.slice(2);
  if(!input||!output||path.resolve(input)===path.resolve(output)) throw Error('Use distinct input/output paths');
  fs.writeFileSync(output,patchHostedSupplierUnpriced(fs.readFileSync(input,'utf8')));
  console.log('Updated supplier unpriced modules; remaining deployed worker preserved.');
}
