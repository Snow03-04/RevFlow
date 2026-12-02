// Reviewed production baseline downloaded on 2026-12-02. Update the reader and
// binding format without replacing the worker's scheduler or accounting code.
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {block, compile} = require('./patch-hosted-supplier-currencies.cjs');
const expected = {
  sheet: '3833987bea22b1d48b4950ec8d8f22d0ed69fd02ef4ec714b637fae173a3c822',
  connection: 'ac68d6f560a0832bc1a4774cc41e2cee1e4fede406940a4936c03ac678a9ed70',
  sync: 'e21f108f62da33952248306c5927b737a9f3407f6133d246b336462e9bfe6e1f',
};
function patchHostedSupplierFeishu(source) {
  source = source.replace(/\r\n/g, '\n');
  let updated = source;
  for (const [name, hash] of Object.entries(expected)) {
    const before = block(source, name);
    const oldRef = 'const sourceRef = `${ref.id}:${ref.gid}`;';
    const newRef = 'const sourceRef = supplierSourceRef(ref);';
    if (name === 'sync' && before.includes(newRef)) {
      if (createHash('sha256').update(before.replace(newRef, oldRef)).digest('hex') !== hash)
        throw Error('Deployed sync differs from the reviewed baseline; review before patching');
      continue;
    }
    const after = name === 'sync' ? before.replace(oldRef, newRef) : compile(name);
    if (before === after) {
      if (name === 'sync') throw Error('Missing supplier source identity');
      continue;
    }
    if (createHash('sha256').update(before).digest('hex') !== hash)
      throw Error(`Deployed ${name} differs from the reviewed baseline; review before patching`);
    updated = updated.replace(before, after);
  }
  return updated;
}
module.exports = {patchHostedSupplierFeishu};
if (require.main === module) {
  const [input, output] = process.argv.slice(2);
  if (!input || !output || path.resolve(input) === path.resolve(output)) throw Error('Use distinct input/output paths');
  fs.writeFileSync(output, patchHostedSupplierFeishu(fs.readFileSync(input, 'utf8')));
  console.log('Prepared Feishu supplier support; unrelated worker modules preserved.');
}
