const fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const {compile}=require('./patch-hosted-supplier-unpriced.cjs');
const marker='// src/lib/sync/hosted.ts\n';
const before='  if ((job.kind === "pnl" || job.kind === "roas") && job.payload.year && job.payload.month) {';
const after='  if (job.kind === "roas") {\n    await projectHostedRoas(db, job.owner, job.payload);\n    return { ok: true };\n  }\n'+before;
function patchHostedRoasWindow(source){
 source=source.replace(/\r\n/g,'\n');
 if(source.includes('// src/lib/trackers/roas-hosted.ts\n')) throw Error('Already patched; inspect deployed source before replacing');
 if(source.split(marker).length!==2 || source.split(before).length!==2) throw Error('Hosted dispatcher changed; review before patching');
 const file=path.resolve(__dirname,'../src/lib/trackers/roas-import.ts'),raw=fs.readFileSync(file,'utf8');
 const ast=ts.createSourceFile(file,raw,ts.ScriptTarget.Latest,true);
 const fn=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='projectRoasDecisionDays');
 if(!fn || source.includes('function projectRoasDecisionDays(')) throw Error('Review decision window declaration');
 const code=ts.transpileModule(fn.getText(ast),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText.replace(/^export /gm,'').replace(/^\{\};?\s*$/gm,'');
 return source.replace(marker,code+'\n'+compile('trackers/roas-hosted')+'\n'+marker).replace(before,after);
}
module.exports={patchHostedRoasWindow};
if(require.main===module){const [input,output]=process.argv.slice(2);if(!input||!output||path.resolve(input)===path.resolve(output))throw Error('Use distinct input/output paths');fs.writeFileSync(output,patchHostedRoasWindow(fs.readFileSync(input,'utf8')));console.log('Prepared bounded ROAS updates; queue and other reports preserved.');}
