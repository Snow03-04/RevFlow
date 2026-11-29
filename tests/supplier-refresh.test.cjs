process.env.NEXT_PUBLIC_SUPABASE_URL='https://test.invalid';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY='test-only';
require('../scripts/register-ts.cjs');
const test=require('node:test'), assert=require('node:assert/strict');
const {memoryDb}=require('./helpers/memory-db.cjs');
const {planSupplierRefresh,runSupplierRefreshPhase}=require('../src/lib/supplier/refresh.ts');
const {supplierConnectionUrl,supplierConnection,upsertSupplierConnection}=require('../src/lib/supplier/connection.ts');
const url='https://docs.google.com/spreadsheets/d/test/edit#gid=0';
const fixture=()=>memoryDb({settings:[{user_id:'u',timezone:'UTC',supplier_sheet_url:
  upsertSupplierConnection(supplierConnectionUrl(url,'s',true),url.replace('gid=0','gid=1'),'other',true)}],
  shopify_connections:[{user_id:'u',id:'s'},{user_id:'u',id:'other'}],
  orders:[{user_id:'u',shopify_connection_id:'other',processed_at:'2026-06-01T12:00:00Z'},
    {user_id:'u',shopify_connection_id:'s',processed_at:'2026-11-12T12:00:00Z'}],
  order_supplier_costs:[{user_id:'u',shopify_connection_id:'s',order_number:'1',cost:null,currency:null,paid:false,source_ref:'test:0'}]});

test('Manual supplier imports refresh one report per request and clear pending only after matching quotes',async t=>{
  t.mock.method(require('../src/lib/date.ts'),'todayYmd',()=> '2026-11-29');
  const calls=[];
  t.mock.method(require('../src/lib/cogs/refresh.ts'),'refreshCostDependents',async(_db,owner,opts)=>calls.push({owner,...opts}));
  const db=fixture(), plan=await planSupplierRefresh(db,'u','s');
  assert.deepEqual(plan.months,['2026-11']);
  for(const phase of ['metrics','pnl','roas']) await runSupplierRefreshPhase(db,'u',plan,phase,'2026-11');
  assert.deepEqual(calls.map(c=>c.phase),['metrics','pnl','roas']);
  assert.ok(calls.every(c=>c.storeId==='s' && c.months.length===1));
  assert.equal(supplierConnection(db.tables.settings[0].supplier_sheet_url,'s').pendingRefresh,true);
  await runSupplierRefreshPhase(db,'u',plan,'finish');
  assert.equal(supplierConnection(db.tables.settings[0].supplier_sheet_url,'s').pendingRefresh,false);
  assert.equal(supplierConnection(db.tables.settings[0].supplier_sheet_url,'other').pendingRefresh,true);
});

test('Failures, changed quotes and foreign stores cannot confirm an incomplete supplier recalculation',async t=>{
  t.mock.method(require('../src/lib/date.ts'),'todayYmd',()=> '2026-11-29');
  t.mock.method(require('../src/lib/cogs/refresh.ts'),'refreshCostDependents',async()=>{throw Error('interrupted');});
  const db=fixture(), plan=await planSupplierRefresh(db,'u','s');
  await assert.rejects(runSupplierRefreshPhase(db,'u',plan,'metrics','2026-11'),/interrupted/);
  assert.equal(supplierConnection(db.tables.settings[0].supplier_sheet_url,'s').pendingRefresh,true);
  db.tables.order_supplier_costs[0].cost=12;
  await assert.rejects(runSupplierRefreshPhase(db,'u',plan,'finish'),/preços mudaram/);
  await assert.rejects(runSupplierRefreshPhase(db,'u',plan,'metrics','2026-06'),/Etapa/);
  await assert.rejects(planSupplierRefresh(db,'u','foreign'),/sheet associada/);
  db.tables.shopify_connections[0].user_id='someone-else';
  await assert.rejects(runSupplierRefreshPhase(db,'u',plan,'finish'),/não está disponível/);
  assert.equal(supplierConnection(db.tables.settings[0].supplier_sheet_url,'s').pendingRefresh,true);
});
