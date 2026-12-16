process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://test.invalid';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test-only';
require('../scripts/register-ts.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const { readStoreGroups, groupReportingStores, reportingSourceIds } = require('../src/lib/reporting-stores.ts');
const { buildParticipationReport, buildStoreOverview } = require('../src/lib/dashboard/report.ts');
const { groupGlobeState, groupGlobeSales, groupGlobeOrder, mapGlobeSales } = require('../src/lib/live/reporting-stores.ts');
const { liveSalesTotals } = require('../src/lib/live/sales.ts');
const { getPnlSheetReport } = require('../src/lib/trackers/pnl-projection.ts');
const { memoryDb } = require('./helpers/memory-db.cjs');
const { groupLiveStores } = require('../src/lib/live/reporting-board.ts');
const group = { id: 'old', name: 'Atelier Hanneli', sourceIds: ['old', 'new'] };
const metadata = { reporting_store_groups: [group] };
const stores = ['new', 'other', 'old'].map(id => ({ id, shop_domain: `${id}.myshopify.com`, shop_name: id }));
const current = { from: '2026-12-01', to: '2026-12-02' }, previous = { from: '2026-11-29', to: '2026-11-30' };
function metric(store, revenue, spend) {
  return { id:store, user_id:'u', shopify_connection_id:store, date:current.to, revenue, gross_revenue:revenue, shipping_revenue:0,
    refunds:0, ad_spend:spend, ad_spend_google:spend, ad_spend_meta:0, product_cost:revenue*.3, eu_order_fees:0, shipping_cost:0,
    payment_fees:0, payment_adjustment:0, manual_adjustment:0, profit:revenue*.7-spend, orders_count:1, units_sold:1, ad_clicks:0 };
}
const options = () => ({ stores, groups:[group], rows:[metric('old',100,20),metric('new',200,0),metric('other',999,10)], estimates:[],
  rates:new Map([['old',1],['new',1],['other',1]]), percentages:new Map([['old',50],['new',50],['other',100]]),
  personalRevenue:true, current, previous, chart:current });

test('group preferences cannot include foreign stores or overlapping groups', () => {
  assert.deepEqual(readStoreGroups(metadata,['old']),[]);
  assert.deepEqual(readStoreGroups({reporting_store_groups:[{...group,sourceIds:['old','new','foreign','new']},{id:'new',name:'duplicate',sourceIds:['new','other']}]},['old','new','other']),[group]);
  assert.deepEqual(readStoreGroups({reporting_store_groups:[{...group,id:'foreign'}]},['old','new']),[]);
});

test('one reporting identity preserves both physical sources and does not change unrelated stores', () => {
  const before=structuredClone(stores);
  assert.deepEqual(groupReportingStores(stores,[group]).map(s=>[s.id,s.shop_name,s.sourceIds]),[
    ['old','Atelier Hanneli',['old','new']],['other','other',['other']]]);
  assert.deepEqual(reportingSourceIds('new',[group]),['old','new']);
  assert.deepEqual(stores,before);
});

test('dashboard brand sums both sources and books its one ad account once, with 50% ownership', () => {
  const input=options(), report=buildStoreOverview(input), atelier=report.stores.find(s=>s.storeId==='old');
  assert.equal(report.stores.length,2);
  assert.equal(atelier.total.revenue,300);
  assert.equal(atelier.current.revenue,150);
  assert.equal(atelier.current.adSpend,10);
  assert.equal(atelier.current.profit,95);
  assert.equal(atelier.current.roas,15);
  assert.equal(atelier.current.ordersCount,2);
  assert.equal(report.current.revenue,1149);
  const detail=buildParticipationReport({...input,storeId:'old'}).comparison.current;
  assert.equal(detail.revenue,300);assert.equal(detail.adSpend,20);assert.equal(detail.profit,190);
});

test('source currency conversion happens before combining a brand', () => {
  const report=buildParticipationReport({...options(),storeId:'old',rates:new Map([['old',2],['new',.5]])});
  assert.equal(report.comparison.current.revenue,300);
  assert.equal(report.comparison.current.adSpend,40);
});

test('combined P&L applies ownership to both sources of a brand and keeps other stores whole', async()=>{
  const db=memoryDb({settings:[{user_id:'u',currency:'EUR'}],shopify_connections:stores.map(s=>({...s,user_id:'u',reporting_base_currency:'EUR'})),
    daily_metrics:[metric('old',100,20),metric('new',200,0),metric('other',100,10)]});
  const fees=Array.from({length:12},()=>({feeFb:0,feeGoogle:0,txFee:0,paymentPct:0}));
  const half={profit:.5,expenses:.5,ads:.5,revenue:.5,personalRatios:true};
  const report=await getPnlSheetReport(db,'u',current,'EUR',stores,new Map([['old',half],['new',half]]),fees);
  const row=report.days[0];
  assert.equal(row.gross_revenue,250);
  assert.equal(row.adspend_google,20);
  assert.equal(row.orders,3);
  assert.equal(row.participation.profit,95+60);
  assert.deepEqual(db.writes,[]);
});

test('combined P&L at 100% preserves fractional cents and estimates only missing payment fees', async()=>{
  const db=memoryDb({settings:[{user_id:'u',currency:'EUR'}],shopify_connections:stores.map(s=>({...s,user_id:'u',reporting_base_currency:'EUR'})),
    daily_metrics:[{...metric('old',10.01,0),payment_fees:null},{...metric('other',100,0),payment_fees:1}]});
  const fees=Array.from({length:12},()=>({feeFb:0,feeGoogle:0,txFee:0,paymentPct:.02}));
  const report=await getPnlSheetReport(db,'u',current,'EUR',stores,new Map(),fees);
  const row=report.days[0];
  assert.ok(Math.abs(row.cogs-33.003)<1e-8);
  assert.ok(Math.abs(row.payment_fees-1.2002)<1e-8);
  assert.ok(Math.abs(row.participation.profit-(110.01-33.003-1.2002))<1e-8);
  assert.deepEqual(db.writes,[]);
});

test('P&L selected brand reads only its two owned sources with source-specific FX', async()=>{
  const db=memoryDb({settings:[{user_id:'u',currency:'EUR'}],shopify_connections:stores.map(s=>({...s,user_id:'u',reporting_base_currency:'EUR'})),
    daily_metrics:[metric('old',100,20),metric('new',200,0),metric('other',999,10),{...metric('foreign',9999,100),user_id:'other'}]});
  const fees=Array.from({length:12},()=>({feeFb:0,feeGoogle:0,txFee:0,paymentPct:0}));
  const half={profit:.5,expenses:.5,ads:.5,revenue:.5,personalRatios:true};
  const report=await getPnlSheetReport(db,'u',current,'EUR',stores,new Map([['old',half],['new',half]]),fees,'old',['old','new','foreign']);
  assert.equal(report.days[0].participation.profit,190);
  assert.equal(report.days[0].gross_revenue,300);assert.equal(report.days[0].adspend_google,20);assert.equal(report.days[0].orders,2);
  assert.deepEqual(db.writes,[]);
});

test('globe live and replay retain distinct order identities, upsells and prior-day indices',()=>{
  const old={id:'old:1',store:'old',num:'#1001',amount:100}, fresh={id:'new:2',store:'new',num:'#1001',amount:200};
  const state={stores:[{key:'old',name:'old'},{key:'new',name:'new'},{key:'other',name:'other'}],orders:[old,fresh],
    upsells:[{id:'new:2:txn',order:fresh,ts:123}],prev:[[1,10,0],[2,20,1],[3,30,2]],
    week:{yesterday:{old:{n:1,amount:10},new:{n:2,amount:20}}},ads:{at:1,updated:1,today:{old:{amount:20,google:20,meta:0},new:{amount:0,google:0,meta:0}}}};
  const grouped=groupGlobeState(state,[group]);
  assert.equal(grouped.stores.length,2);assert.equal(grouped.stores[0].name,'Atelier Hanneli');
  assert.deepEqual(grouped.orders.map(o=>[o.id,o.store,o.sourceStore]),[['old:1','old','old'],['new:2','old','new']]);
  assert.equal(grouped.upsells[0].id,'new:2:txn');assert.equal(grouped.upsells[0].order.store,'old');
  assert.deepEqual(grouped.prev,[[1,10,0],[2,20,0],[3,30,1]]);
  assert.deepEqual(grouped.week.yesterday.old,{n:3,amount:30});assert.equal(grouped.ads.today.old.amount,20);
  assert.equal(groupGlobeOrder(fresh,grouped.sourceMap).id,'new:2');assert.equal(fresh.store,'new');
});

test('a late order in the new source is not swallowed by the old source analytics count',()=>{
  const at=Date.now(),day='2026-12-02';
  const sales=groupGlobeSales({day,at,currency:'EUR',timeZone:'Europe/Lisbon',unavailable:[],daily:{[day]:{old:{amount:100,n:1},new:{amount:0,n:0}}}},[group]);
  const landed={old:[[at-10000,100]],new:[[at-5000,30]]};
  let totals=liveSalesTotals({old:{rev:130,n:2}},sales,day,['old'],landed);
  assert.equal(totals.revenue,130);assert.equal(totals.orders,2);
  sales.sourceDaily[day].new={amount:30,n:1};
  totals=liveSalesTotals({old:{rev:130,n:2}},sales,day,['old'],landed);
  assert.equal(totals.revenue,130);assert.equal(totals.orders,2);
});

test('minute refresh keeps the same revenue and order count when the retired primary has no Shopify analytics',()=>{
  const day='2026-12-15', sourceMap={new:'old',old:'old'};
  const refresh={day,at:Date.now(),currency:'EUR',timeZone:'Europe/Lisbon',unavailable:[],daily:{[day]:{new:{amount:466.56,n:6}}}};
  const sales=mapGlobeSales(refresh,sourceMap);
  assert.deepEqual(sales.daily[day],{old:{amount:466.56,n:6}});
  assert.deepEqual(mapGlobeSales(sales,sourceMap),sales);
  const totals=liveSalesTotals({},sales,day,['old'],{new:[[refresh.at,80]]});
  assert.equal(totals.revenue,466.56);
  assert.equal(totals.orders,6);
});

test('failure of either analytics source flags the whole brand, while preserving available evidence',()=>{
  const sales=groupGlobeSales({day:'d',at:1,currency:'EUR',timeZone:'Europe/Lisbon',unavailable:['new'],daily:{d:{old:{amount:100,n:1}}}},[group]);
  assert.deepEqual(sales.unavailable,['old']);assert.deepEqual(sales.sourceDaily.d.old,{amount:100,n:1});
});

test('live board combines both sources and preserves incomplete readings instead of inventing zero',()=>{
  const rows=[{id:'old',name:'Old',domain:'old.myshopify.com',activity:'inactive',reading:{status:'ok',carts:1,checkouts:2,purchases:3,readAt:'2026-12-02T14:00:00Z'}},
    {id:'new',name:'New',domain:'new.myshopify.com',activity:'active',reading:{status:'ok',carts:4,checkouts:5,purchases:6,readAt:'2026-12-02T14:00:03Z'}}];
  let result=groupLiveStores(rows,[group]);
  assert.equal(result.length,1);assert.equal(result[0].name,'Atelier Hanneli');assert.equal(result[0].activity,'active');
  assert.deepEqual(result[0].reading,{status:'ok',carts:5,checkouts:7,purchases:9,readAt:'2026-12-02T14:00:00Z'});
  rows[1].reading={status:'orders',purchases:6,readAt:'2026-12-02T14:00:03Z'};
  assert.equal(groupLiveStores(rows,[group])[0].reading.status,'orders');
  assert.equal(groupLiveStores(rows,[group])[0].reading.purchases,9);
  rows[1].reading={status:'unavailable'};
  assert.equal(groupLiveStores(rows,[group])[0].reading.status,'unavailable');
  assert.equal(groupLiveStores(rows.slice(0,1),[group])[0].reading,undefined);
  assert.equal(groupLiveStores(rows,[]),rows);
});
