process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://test.invalid';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test-only';
require('../scripts/register-ts.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const {memoryDb} = require('./helpers/memory-db.cjs');
const {parseSupplierCsv} = require('../src/lib/supplier/sheet.ts');
const {syncSupplierCosts,relearnSupplierPrices} = require('../src/lib/supplier/sync.ts');
const {supplierConnectionUrl} = require('../src/lib/supplier/connection.ts');
const {summarizeSupplierPayables} = require('../src/lib/supplier/payables.ts');
const {loadCostData,supplierOrderKey} = require('../src/lib/cogs/data.ts');
const {costOrder,allocateOrderCost} = require('../src/lib/cogs/order-cost.ts');
const {buildSupplierPlan} = require('../src/lib/supplier/plan.ts');
const url='https://docs.google.com/spreadsheets/d/test/edit#gid=0';
const csv='order,cost,status\n2889,€22,paid\n2890,out of stock,\n2891,$13,';
const order=n=>({id:String(n),user_id:'u',shopify_connection_id:'s',order_number:'#'+n,
  processed_at:'2026-11-29T12:00:00Z',financial_status:'paid',currency:'EUR'});
const item=n=>({user_id:'u',order_id:String(n),shopify_product_id:'p',shopify_variant_id:'v',
  quantity:2,current_quantity:2,price:50,unit_cost:7});
const fixture=()=>({settings:[{user_id:'u',currency:'EUR',timezone:'UTC',default_product_cost_pct:45,
  supplier_sheet_url:supplierConnectionUrl(url,'s')}],shopify_connections:[{id:'s',user_id:'u',reporting_base_currency:'EUR',eu_order_fee_enabled:false}],
  orders:[order(2890)],order_line_items:[item(2890)],order_supplier_costs:[],
  product_costs:[{user_id:'u',shopify_product_id:'p',cost:8,currency:'EUR',effective_from:'2026-01-01',source:'manual'}],
  products:[{user_id:'u',shopify_connection_id:'s',shopify_product_id:'p',shopify_variant_id:'v',cost:9}],
});

test('pending dashes let priced orders sync without treating a missing quote as zero',()=>{
  const costs=parseSupplierCsv('order,total cost,payment status\n#1018,$25.93,paid\n#1019,-,\n#1034, — ,\n#1035,$14.30,');
  assert.deepEqual(costs.errors,[]);
  assert.deepEqual(costs.unpricedOrders,['1019','1034']);
  assert.deepEqual(costs.outOfStockOrders,[]);
  assert.deepEqual([...costs.byOrder.keys()],['1018','1035']);
  assert.equal(costs.paidTotal,25.93);
  assert.equal(costs.unpaidTotal,14.30);
  assert.ok(parseSupplierCsv('order,cost\n#1019,-20').errors.length);
});

test('Out of stock is an unpriced order, not a zero invoice, invalid sheet or supplier debt',()=>{
  const costs=parseSupplierCsv(csv);
  assert.deepEqual(costs.errors,[]);
  assert.deepEqual(costs.unpricedOrders,['2890']);
  assert.deepEqual(costs.outOfStockOrders,['2890']);
  assert.equal(costs.byOrder.has('2890'),false);
  assert.equal(costs.byOrder.get('2889').currency,'EUR');
  assert.equal(costs.byOrder.get('2891').currency,'USD');
  assert.deepEqual(summarizeSupplierPayables(costs,new Map([['EUR',1],['USD',.9]]),100,true,'EUR'),
    {amount:11.7,ordersCount:1,unpricedCount:1});
  for(const value of [' OUT OF STOCK ','Out-of-stock','out  of  stock.'])
    assert.deepEqual(parseSupplierCsv(`2890,${value},`).outOfStockOrders,['2890']);
  assert.ok(parseSupplierCsv('2890,something broken,').errors.length);
  assert.ok(parseSupplierCsv('2890,€0,\n2890,out of stock,').errors.length);
  assert.ok(parseSupplierCsv('2890,out of stock,\n2890,€0,').errors.length);
});

test('An all-unpriced sheet is valid without learning free products or matching another store',()=>{
  const costs=parseSupplierCsv('2890,out of stock,');
  const plan=buildSupplierPlan(costs,[order(2890)],[item(2890)],'s','UTC');
  assert.equal(plan.exact[0].cost,null);
  assert.deepEqual(plan.productCosts,[]);
  assert.throws(()=>buildSupplierPlan(costs,[{...order(2890),shopify_connection_id:'other'}],[],'s','UTC'),/Nenhuma encomenda/);
});

test('The deployed worker patch preserves unrelated code, remains idempotent, and estimates unavailable quotes',()=>{
  const {compile,patchHostedSupplierUnpriced}=require('../scripts/patch-hosted-supplier-unpriced.cjs');
  const names=['supplier/sheet','supplier/plan','supplier/sync','cogs/data','cogs/order-cost','cogs/refresh'];
  const source='// src/start.ts\nconst preserveQueue = 1;\n'+names.map(compile).join('\n')+'\n// src/end.ts\nconst preserveTail = 2;\n';
  assert.equal(patchHostedSupplierUnpriced(source),source);
  assert.throws(()=>patchHostedSupplierUnpriced(source.replace('function costOrder(','function changedCostOrder(')),/review before patching/);
  const deps={...require('../src/lib/profit.ts'),...require('../src/lib/cogs/eu-order-fee.ts')};
  const emitted=Function(...Object.keys(deps),compile('cogs/order-cost')+'\nreturn costOrder;')(...Object.values(deps));
  const cfg={fallbackCostPct:99,manualCostFor:()=>1,costByVariant:new Map(),productTiers:new Map(),collectionByProduct:new Map(),
    collectionInfo:new Map(),storeToDisplay:1,supplierCost:{cost:null,currency:null}};
  assert.equal(emitted([item(2890)],'2026-11-29',cfg).cost,30);
});

test('Explicit unavailable quotes replace old prices, survive retries, use 30%, and accept a later real quote',async t=>{
  t.mock.method(require('../src/lib/cogs/refresh.ts'),'refreshCostDependents',async()=>{});
  const f=fixture();
  f.order_supplier_costs=[{user_id:'u',shopify_connection_id:'s',order_number:'2890',cost:22,currency:'EUR',paid:true,source_ref:'test:0'},
    {user_id:'u',shopify_connection_id:'other',order_number:'2890',cost:99,currency:'EUR',paid:true}];
  const db=memoryDb(f);
  const costs=parseSupplierCsv('2890,out of stock,');
  await syncSupplierCosts(db,'u',{storeId:'s',costs,automatic:true});
  const saved=db.tables.order_supplier_costs.find(r=>r.shopify_connection_id==='s');
  assert.equal(saved.cost,null); assert.equal(saved.paid,false); assert.equal(saved.source_ref,'test:0');
  assert.equal(db.tables.order_supplier_costs.find(r=>r.shopify_connection_id==='other').cost,99);
  const retry=await syncSupplierCosts(db,'u',{storeId:'s',costs,automatic:true});
  assert.equal(retry.changed,false); assert.equal(retry.refreshed,false);
  await relearnSupplierPrices(db,'u','s');
  assert.equal(db.tables.product_costs.find(r=>r.source==='manual').cost,8);
  const data=await loadCostData(db,'u','s');
  const config=await data.forStore('s',[item(2890)],f.settings[0]);
  const priced=costOrder([item(2890)],'2026-11-29',{...config,supplierCost:data.supplierByOrder.get(supplierOrderKey('s','2890'))});
  assert.equal(priced.cost,30); assert.equal(priced.source,'computed');
  assert.equal(priced.lines[0].source,'percent');
  assert.match(priced.lines[0].note,/out of stock; estimativa de 30%/);
  assert.deepEqual(allocateOrderCost([item(2890)],priced),[30]);
  const changed=costOrder([{...item(2890),price:80,current_quantity:1}],'2026-11-29',{...config,supplierCost:{cost:null,currency:null}});
  assert.equal(changed.cost,24);
  await syncSupplierCosts(db,'u',{storeId:'s',costs:parseSupplierCsv('2890,€18,paid'),automatic:true});
  assert.equal(db.tables.order_supplier_costs.find(r=>r.shopify_connection_id==='s').cost,18);
});
