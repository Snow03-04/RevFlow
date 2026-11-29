const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { block, compile } = require('./patch-hosted-supplier-unpriced.cjs');

function patchHostedCogsCatalogue(source) {
  source = source.replace(/\r\n/g, '\n');
  if (source.includes('// src/lib/cogs/catalogue.ts\n')) throw Error('Catalogue already patched; inspect the deployed worker');
  const before = block(source, 'cogs/data');
  if (createHash('sha256').update(before).digest('hex') !== '702c5eed85eb836e574a3a2ec9ed77667e1feeb3d2aa36febd1c1def9b2e1759')
    throw Error('Cost loader differs from reviewed worker; inspect before replacing');
  return source.replace(before, compile('cogs/catalogue') + '\n' + compile('cogs/data'));
}
module.exports = { patchHostedCogsCatalogue };
if (require.main === module) {
  const [input, output] = process.argv.slice(2);
  if (!input || !output || path.resolve(input) === path.resolve(output)) throw Error('Use distinct input/output paths');
  fs.writeFileSync(output, patchHostedCogsCatalogue(fs.readFileSync(input, 'utf8')));
  console.log('Prepared compact cost catalogue; financial calculations and queue unchanged.');
}
