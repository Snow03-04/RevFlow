// Keep the independent hosted queue intact; replace only its reviewed date module.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const ts = require('typescript');
const expected = 'e3f61818d9647809bc89ec8eaf732090f02da35b77ae1091bb653f51d4378ad6';
const marker = '// src/lib/date.ts\n';
function dateBlock(source) {
  const start = source.indexOf(marker);
  const end = source.indexOf('\n// src/', start + marker.length);
  if (start < 0 || end < 0 || source.indexOf(marker, start + marker.length) >= 0)
    throw Error('Expected one complete hosted date module');
  return source.slice(start, end);
}
function compiledDateModule() {
  const file = path.resolve(__dirname, '../src/lib/date.ts');
  const source = fs.readFileSync(file, 'utf8');
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const names = new Set(['dayFormatters', 'offsetFormatters', 'dateFormatter', 'ymdInTz',
    'todayYmd', 'addDaysYmd', 'lastNDays', 'eachDay', 'tzOffsetMs', 'zonedDayStartUtc', 'zonedRangeUtc']);
  const selected = ast.statements.filter(node => {
    if (ts.isFunctionDeclaration(node)) return names.delete(node.name?.text);
    if (ts.isVariableStatement(node)) {
      const declared = node.declarationList.declarations.map(d => d.name.getText(ast));
      if (declared.every(name => names.has(name))) { declared.forEach(name => names.delete(name)); return true; }
    }
    return false;
  });
  if (names.size) throw Error('Date source changed; review selected declarations');
  const code = ts.transpileModule(selected.map(node => node.getText(ast)).join('\n'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText.replace(/^export (?=(?:function|const)\b)/gm, '').replace(/^export \{\};?\s*$/gm, '');
  return marker + code.trim() + '\n';
}
function patchHostedDateCache(source) {
  source = source.replace(/\r\n/g, '\n');
  const before = dateBlock(source), after = compiledDateModule();
  if (before === after) return source;
  if (createHash('sha256').update(before).digest('hex') !== expected)
    throw Error('Hosted date module differs from the reviewed baseline');
  return source.replace(before, after);
}
module.exports = { dateBlock, patchHostedDateCache };
if (require.main === module) {
  const [input, output] = process.argv.slice(2);
  if (!input || !output || path.resolve(input) === path.resolve(output)) throw Error('Use distinct input/output paths');
  fs.writeFileSync(output, patchHostedDateCache(fs.readFileSync(input, 'utf8')));
  console.log('Prepared hosted date cache; all other modules preserved.');
}
