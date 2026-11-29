require('../scripts/register-ts.cjs');
const test = require('node:test'), assert = require('node:assert/strict');
const { memoryDb } = require('./helpers/memory-db.cjs');
const { fetchCostCatalogue } = require('../src/lib/cogs/catalogue.ts');

test('Compact catalogue preserves conflicting and null titles without variant reads', async () => {
  const titles = [{productId:'p',title:'First'}, {productId:'p',title:null}, {productId:'p',title:'Last'}];
  const db = {rpc: async (name,args) => {
    assert.equal(name,'cogs_catalogue'); assert.deepEqual(args,{p_user_id:'u',p_store_id:'s'});
    return {data:titles,error:null};
  }, from: () => { throw Error('Unexpected variant download'); }};
  assert.deepEqual(await fetchCostCatalogue(db,'u','s'), titles);
});

test('Legacy fallback stays paginated and scoped; failed reads never appear empty', async () => {
  const db=memoryDb({products:[...Array.from({length:1201},(_,i)=>({id:String(i).padStart(5,'0'),user_id:'u',shopify_connection_id:'s',shopify_product_id:'p'+i,title:'Title'})),
    {id:'foreign',user_id:'v',shopify_connection_id:'s',shopify_product_id:'foreign',title:'Other'},
    {id:'other',user_id:'u',shopify_connection_id:'other',shopify_product_id:'other',title:'Other'}]});
  assert.equal((await fetchCostCatalogue(db,'u','s')).length,1201);
  for (const response of [{data:null,error:null},{data:[{productId:42,title:'Bad'}],error:null},{data:null,error:{code:'42501',message:'Denied'}}])
    await assert.rejects(fetchCostCatalogue({rpc:async()=>response},'u','s'));
});
