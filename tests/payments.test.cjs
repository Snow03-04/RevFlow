process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.invalid";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test";
require("../scripts/register-ts.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const { memoryDb } = require("./helpers/memory-db.cjs");
const { normalizePayments, reconcilePayments, orderPaymentEffect, isProfitAdjustment } = require("../src/lib/shopify/payments-model.ts");
const { computeProfit } = require("../src/lib/profit.ts");
const { calcPnlDay, addOrderPayments } = require("../src/lib/trackers/pnl.ts");
const { projectPnlMonth } = require("../src/lib/trackers/pnl-import.ts");
const { recomputeDailyMetrics } = require("../src/lib/metrics.ts");
const { fetchTrackerOrderSales } = require("../src/lib/trackers/sales.ts");
const { resolveFx } = require("../src/lib/fx.ts");
const { getStoreCurrency } = require("../src/lib/queries.ts");
const { fetchPaymentSnapshot, syncShopifyPayments, loadPaymentSnapshots } = require("../src/lib/shopify/payments.ts");
const { encryptToken } = require("../src/lib/crypto.ts");
const { paymentRecalculation } = require("../src/lib/shopify/payment-changes.ts");
const { collectionOrderShare } = require("../src/lib/trackers/collection-sales.ts");
const { buildGoogleCollections, summariseCollection } = require("../src/lib/trackers/google-collections.ts");
const { loadCogsAudit } = require("../src/lib/cogs/audit.ts");
const raw = (extra = {}) => ({ id: 1, type: "charge", currency: "EUR", amount: "100", fee: "4", net: "96", source_order_id: 10,
  source_order_transaction_id: 11, payout_id: 20, test: false, processed_at: "2026-09-01T12:00:00Z", ...extra });
const payout = (extra = {}) => ({ id: 20, date: "2026-09-03", status: "paid", currency: "EUR", amount: "96", ...extra });
const check = (extra = {}) => ({ updatedAt: "2026-09-01T12:00:00Z", transactionIds: ["11"], captured: 35400, refunded: 0, currency: "HUF", mixed: false, ...extra });
const order = (extra = {}) => ({ shopify_order_id: "10", total_price: 35400, total_refunded: 0, currency: "HUF", financial_status: "paid", ...extra });
const close = (a,b) => assert.ok(Math.abs(a-b)<0.00001, `${a} != ${b}`);
const fees = { feeFb: 0, feeGoogle: 0, paymentPct: .025, txFee: .3 };

test("Cash retains EUR/USD and reconciles payouts once, including negative bank debits", () => {
  const snapshot = normalizePayments([raw(), raw({id:2,type:"payout",source_order_id:null,payout_id:null,amount:"-96",fee:"0",net:"-96"}),
    raw({id:3,currency:"USD",payout_id:21,amount:"50",fee:"3",net:"47"}),
    raw({id:4,currency:"USD",type:"refund",payout_id:22,amount:"-20",fee:"0",net:"-20"}),
    raw({id:5,payout_id:null,amount:"10",fee:"1",net:"9"}), raw({id:6,test:true,payout_id:null})],
    [payout(),payout({id:21,currency:"USD",amount:"47"}),payout({id:22,currency:"USD",amount:"-20",status:"in_transit"})], [{currency:"EUR",amount:"9"}]);
  const r = reconcilePayments(snapshot); assert.equal(r.unreconciled,0);
  assert.equal(r.totals.find(t=>t.currency==="EUR").toArrive,9);
  const usd=r.totals.find(t=>t.currency==="USD"); assert.equal(usd.paid,47); assert.equal(usd.toArrive,-20); assert.equal(usd.net,27);
});

test("Payment refresh ignores transfer status and limits refunds or restored order proofs to their original month", () => {
  const before=normalizePayments([raw()],[payout()],[]); before.orders={"10":check()};
  const after=structuredClone(before);
  after.transactions[0].payoutId="30"; after.payouts[0].status="in_transit";
  const orders=[{shopify_order_id:"10",processed_at:"2026-06-15T10:00:00Z"}];
  assert.deepEqual(paymentRecalculation(before,after,orders,"UTC"),{changed:false});
  after.orders["10"].updatedAt="2026-10-08T12:00:00Z";
  assert.deepEqual(paymentRecalculation(before,after,orders,"UTC"),{changed:true,months:["2026-06"],dates:["2026-06-15"]});
  after.transactions.push(normalizePayments([raw({id:2,type:"refund",amount:"-10",fee:"0",net:"-10",processed_at:"2026-10-08T12:00:00Z"})],[],[]).transactions[0]);
  assert.deepEqual(paymentRecalculation(before,after,orders,"UTC"),{changed:true,months:["2026-06"],dates:["2026-06-15"]});
  assert.deepEqual(paymentRecalculation(before,after,[],"UTC"),{changed:true});
});

test("Interrupted payment recalculations retain affected months; disputes use their posting timezone", () => {
  const before=normalizePayments([raw()],[payout()],[]); before.refreshMonths=["2026-07"];
  const after=structuredClone(before);
  after.transactions.push(normalizePayments([raw({id:3,type:"dispute",amount:"-10",fee:"15",net:"-25",processed_at:"2026-10-01T01:00:00Z"})],[],[]).transactions[0]);
  assert.deepEqual(paymentRecalculation(before,after,[],"America/New_York",true),{changed:true,months:["2026-07","2026-09"]});
  assert.deepEqual(paymentRecalculation(before,before,[],"UTC",true),{changed:true,months:["2026-07"]});
  delete before.refreshMonths;
  assert.deepEqual(paymentRecalculation(before,after,[],"UTC",true),{changed:true});
  assert.deepEqual(paymentRecalculation(null,after,[],"UTC"),{changed:true});
});

test("Saved payment changes retain the specific month across an interrupted recalculation", async (t) => {
  process.env.TOKEN_ENCRYPTION_KEY="11".repeat(32);
  const snapshot=normalizePayments([raw()],[payout()],[]);snapshot.orders={"10":check()};
  const conn={id:"s",user_id:"u",shop_domain:"store.myshopify.com",auth_type:"token",access_token:encryptToken("test-only")};
  const db=memoryDb({shopify_payment_accounts:[{shopify_connection_id:"s",user_id:"u",snapshot,refresh_pending:false}],
    orders:[{user_id:"u",shopify_connection_id:"s",shopify_order_id:"10",processed_at:"2026-06-01T10:00:00Z",source_updated_at:check().updatedAt}]});
  t.mock.method(global,"fetch",async url=>url.includes("transactions")?Response.json({transactions:[raw({fee:"5",net:"95"})]}):url.includes("payouts")?Response.json({payouts:[payout({amount:"95"})]}):Response.json({balance:[]}));
  const expected={changed:true,available:true,months:["2026-06"],dates:["2026-06-01"]};
  assert.deepEqual(await syncShopifyPayments(db,conn),expected);
  assert.deepEqual(db.tables.shopify_payment_accounts[0].snapshot.refreshMonths,["2026-06"]);
  assert.deepEqual(await syncShopifyPayments(db,conn),expected);
  db.tables.shopify_payment_accounts[0].refresh_pending=false;
  assert.deepEqual(await syncShopifyPayments(db,conn),{changed:false,available:true});
});

test("A scoped payment repair recalculates only the affected month and still projects both reports", async (t) => {
  const metrics=require("../src/lib/metrics.ts"), pnl=require("../src/lib/trackers/pnl-import.ts"), roas=require("../src/lib/trackers/roas-import.ts");
  const {refreshCostDependents}=require("../src/lib/cogs/refresh.ts");
  const calls=[];
  t.mock.method(metrics,"recomputeDailyMetrics",async(_db,uid,range,opts)=>{calls.push({kind:"metrics",uid,range,storeId:opts.storeId});});
  t.mock.method(pnl,"projectPnlMonth",async(_db,uid,year,month)=>{calls.push({kind:"pnl",uid,year,month});});
  t.mock.method(roas,"projectRoasMonth",async(_db,uid,year,month)=>{calls.push({kind:"roas",uid,year,month});});
  const db=memoryDb({settings:[{user_id:"u",timezone:"UTC"}],orders:[{user_id:"u",shopify_connection_id:"s",processed_at:"2025-01-01T12:00:00Z"}],pnl_settings:[{user_id:"u"}],roas_settings:[{user_id:"u"}]});
  await refreshCostDependents(db,"u",{storeId:"s",months:["2026-06"]});
  assert.deepEqual(calls,[{kind:"metrics",uid:"u",range:{from:"2026-06-01",to:"2026-06-30"},storeId:"s"},{kind:"pnl",uid:"u",year:2026,month:6},{kind:"roas",uid:"u",year:2026,month:6}]);
  calls.length=0;
  await refreshCostDependents(db,"u",{storeId:"s",months:["2026-06"],dates:["2026-06-15","2026-06-16"]});
  assert.deepEqual(calls[0].range,{from:"2026-06-15",to:"2026-06-16"});
  assert.deepEqual(calls.map(c=>c.kind),["metrics","pnl","roas"]);
});

test("A store cost repair starts at that store's first order, while account repairs retain the full history", async t => {
  const metrics=require("../src/lib/metrics.ts"), pnl=require("../src/lib/trackers/pnl-import.ts"), roas=require("../src/lib/trackers/roas-import.ts");
  const {refreshCostDependents}=require("../src/lib/cogs/refresh.ts");
  t.mock.method(require("../src/lib/date.ts"),"todayYmd",()=>"2026-11-29");
  const ranges=[], months=[];
  t.mock.method(metrics,"recomputeDailyMetrics",async(_db,_uid,range,opts)=>ranges.push({...range,storeId:opts.storeId}));
  t.mock.method(pnl,"projectPnlMonth",async(_db,_uid,year,month)=>months.push(`pnl:${year}-${month}`));
  t.mock.method(roas,"projectRoasMonth",async(_db,_uid,year,month)=>months.push(`roas:${year}-${month}`));
  const db=memoryDb({settings:[{user_id:"u",timezone:"UTC"}],orders:[
    {user_id:"u",shopify_connection_id:"older",processed_at:"2026-06-04T23:02:18Z"},
    {user_id:"u",shopify_connection_id:"s",processed_at:"2026-11-12T08:37:31Z"},
    {user_id:"other",shopify_connection_id:"s",processed_at:"2025-01-01T12:00:00Z"},
  ],pnl_settings:[{user_id:"u"}],roas_settings:[{user_id:"u"}]});
  await refreshCostDependents(db,"u",{storeId:"s"});
  assert.deepEqual(ranges,[{from:"2026-11-01",to:"2026-11-29",storeId:"s"}]);
  assert.deepEqual(months,["pnl:2026-11","roas:2026-11"]);
  for(const phase of ["metrics","pnl","roas"]) {
    ranges.length=0; months.length=0;
    await refreshCostDependents(db,"u",{storeId:"s",months:["2026-11"],phase});
    assert.equal(ranges.length,phase==="metrics"?1:0);
    assert.deepEqual(months,phase==="metrics"?[]:[`${phase}:2026-11`]);
  }
  ranges.length=0; months.length=0;
  await refreshCostDependents(db,"u",{});
  assert.equal(ranges.length,6);
  assert.equal(ranges[0].from,"2026-06-01");
  assert.equal(months.length,12);
  ranges.length=0; months.length=0;
  await refreshCostDependents(db,"u",{storeId:"missing"});
  assert.deepEqual(ranges,[]);
  assert.deepEqual(months,[]);
});
test("Failed/cancelled payouts never count as paid or money on its way", () => {
  const r=reconcilePayments(normalizePayments([raw()], [payout({status:"failed"}),payout({id:21,status:"canceled"})],[]));
  assert.equal(r.totals[0].paid,0); assert.equal(r.totals[0].toArrive,0); assert.equal(r.unreconciled,1);
});
test("Dispute debit and reversal net correctly; fees stay costs and reserves are not expenses", () => {
  const s=normalizePayments([raw({type:"dispute",amount:"-60",fee:"15",net:"-75"}),raw({id:2,type:"dispute",amount:"60",fee:"-15",net:"75"})],[],[]);
  assert.equal(reconcilePayments(s).totals[0].net,0); assert.ok(s.transactions.every(isProfitAdjustment));
  assert.equal(isProfitAdjustment({...s.transactions[0],type:"reserve"}),false);
  assert.equal(isProfitAdjustment({...s.transactions[0],type:"payout"}),false);
});
test("Bad money/FX data cannot overwrite a valid ledger; duplicate IDs count only once", () => {
  assert.throws(()=>normalizePayments([raw({amount:"unknown"})],[],[]));
  assert.throws(()=>normalizePayments([raw({net:"97"})],[],[]));
  assert.throws(()=>normalizePayments([raw({currency:null})],[],[]));
  assert.equal(normalizePayments([raw(),raw()],[],[]).transactions.length,1);
});
test("Real settlement replaces assumed fees and captures actual exchange once without a fictional bank conversion", () => {
  const tx=normalizePayments([raw({amount:"95",fee:"4",net:"91"})],[],[]).transactions;
  const e=orderPaymentEffect(order(),tx,()=>354,990,1,check()); assert.ok(e.actual);
  assert.equal(e.fees,1416); assert.equal(e.adjustment,-1770);
  const p=computeProfit({grossRevenue:35400,shippingRevenue:0,refunds:0,productCost:0,ordersTotalValue:35400,ordersCount:1,adSpend:0,paymentFees:e.fees,paymentAdjustment:e.adjustment,settlementAdjustment:e.adjustment},{payment_fee_pct:50,payment_fee_fixed:999,default_shipping_cost:0});
  assert.equal(p.revenue/354,95);
  assert.equal(p.profit/354,91);
});

test("Refunds and shipping reconcile to settlement before fees, without deducting the FX difference twice", () => {
  const tx=normalizePayments([raw({amount:"110",fee:"4",net:"106"}),
    raw({id:2,type:"refund",source_order_transaction_id:12,amount:"-20",fee:"0",net:"-20"})],[],[]).transactions;
  const e=orderPaymentEffect(order({currency:"EUR",total_price:120,total_refunded:20}),tx,()=>1,999,1,
    check({currency:"EUR",captured:120,refunded:20,transactionIds:["11","12"]}));
  const p=computeProfit({grossRevenue:110,shippingRevenue:10,refunds:20,productCost:30,ordersTotalValue:120,
    ordersCount:1,adSpend:5,paymentFees:e.fees,paymentAdjustment:e.adjustment,settlementAdjustment:e.adjustment},
    {payment_fee_pct:50,payment_fee_fixed:999,default_shipping_cost:2});
  assert.equal(p.revenue,90); assert.equal(p.paymentFees,4); assert.equal(p.profit,49);
});

test("Dashboard revenue uses verified settlement FX, keeps estimates, and excludes disputes across stores and repeated refreshes", async () => {
  const snapshot=normalizePayments([raw({amount:"95",fee:"4",net:"91"}),
    raw({id:2,type:"dispute",source_order_id:null,amount:"-10",fee:"15",net:"-25"}),
    raw({id:3,type:"credit",source_order_id:null,processed_at:"2026-09-02T12:00:00Z",amount:"7",fee:"0",net:"7"})],[],[]);
  snapshot.orders={"10":check()};
  const base={user_id:"u",shopify_connection_id:"s",processed_at:"2026-09-01T12:00:00Z",total_shipping:0,
    total_discounts:0,total_refunded:0,test:false,cancelled_at:null,financial_status:"paid"};
  const db=memoryDb({settings:[{user_id:"u",currency:"EUR",timezone:"UTC",fx_rate_override:354,fx_override_currency:"HUF",
    payment_fee_pct:2.5,payment_fee_fixed:.3,default_product_cost_pct:0,default_shipping_cost:0}],
    shopify_connections:[{user_id:"u",id:"s",reporting_base_currency:"HUF"},{user_id:"u",id:"eur",reporting_base_currency:"EUR"}],
    shopify_payment_accounts:[{user_id:"u",shopify_connection_id:"s",snapshot}],
    orders:[{...base,...order(),id:"paid",subtotal_price:35400,order_number:"#10"},
      {...base,...order({shopify_order_id:"20",total_price:17700}),id:"estimated",subtotal_price:17700,order_number:"#20"},
      {...base,...order({shopify_order_id:"30",currency:"EUR",total_price:20}),id:"eur-order",shopify_connection_id:"eur",subtotal_price:20,order_number:"#30"}],
    order_line_items:[{id:"line",user_id:"u",order_id:"paid",shopify_product_id:"p",quantity:1,current_quantity:1,price:35400,unit_cost:10620}]});
  const range={from:"2026-09-01",to:"2026-09-02"};
  await recomputeDailyMetrics(db,"u",range);
  const day=db.tables.daily_metrics.find(r=>r.shopify_connection_id==="s"&&r.date===range.from);
  close(day.revenue/354,145); close(day.profit/354,84.45);
  close(day.payment_fees/354,5.55); close(day.payment_adjustment/354,-30);
  assert.equal(day.payment_orders_actual,1); assert.equal(day.payment_orders_estimated,1);
  close(day.aov/354,72.5);
  const credit=db.tables.daily_metrics.find(r=>r.shopify_connection_id==="s"&&r.date===range.to);
  assert.equal(credit.revenue,0); close(credit.profit/354,7);
  const {buildParticipationReport}=require("../src/lib/dashboard/report.ts");
  const report=buildParticipationReport({rows:db.tables.daily_metrics,estimates:[],rates:new Map([["s",1/354],["eur",1]]),
    percentages:new Map(),current:{from:range.from,to:range.from},previous:{from:"2026-08-31",to:"2026-08-31"},chart:range});
  assert.equal(report.comparison.current.revenue,165); assert.equal(report.comparison.current.profit,103.65);
  assert.equal(report.comparison.current.aov,55); assert.equal(report.series[0].revenue,165);
  const audit = await loadCogsAudit(db, "u", range, "s");
  assert.equal(audit.reconciles, true);
  assert.equal(audit.totalRevenue, 145);
  close(audit.totalCost, day.product_cost / 354);
  const before=structuredClone(db.tables.daily_metrics);
  await recomputeDailyMetrics(db,"u",range);
  assert.deepEqual(db.tables.daily_metrics,before);
});

test("COGS audit includes Lisbon midnight sales and converts historical order currencies before costing", async () => {
  const snapshot=normalizePayments([raw({amount:"95",fee:"4",net:"91"})],[],[]);
  snapshot.orders={"10":check()};
  const base={user_id:"u",shopify_connection_id:"s",currency:"HUF",total_shipping:0,total_discounts:0,
    total_refunded:0,test:false,cancelled_at:null,financial_status:"paid"};
  const db=memoryDb({settings:[{user_id:"u",currency:"EUR",timezone:"Europe/Lisbon",fx_rate_override:354,
    fx_override_currency:"HUF",payment_fee_pct:4,payment_fee_fixed:.3,default_product_cost_pct:30,default_shipping_cost:0}],
    shopify_connections:[{id:"s",user_id:"u",shop_name:"Test",reporting_base_currency:"EUR"}],
    shopify_payment_accounts:[{user_id:"u",shopify_connection_id:"s",snapshot}],
    orders:[{...base,id:"paid",shopify_order_id:"10",order_number:"#10",processed_at:"2026-10-14T23:07:21.000Z",subtotal_price:35400,total_price:35400},
      {...base,id:"estimated",shopify_order_id:"20",order_number:"#20",processed_at:"2026-10-15T10:00:00.000Z",subtotal_price:17700,total_price:17700},
      {...base,id:"yesterday",shopify_order_id:"30",processed_at:"2026-10-14T22:59:59.000Z",subtotal_price:35400,total_price:35400},
      {...base,id:"tomorrow",shopify_order_id:"40",processed_at:"2026-10-15T23:00:00.000Z",subtotal_price:35400,total_price:35400}],
    order_line_items:[{user_id:"u",order_id:"paid",shopify_product_id:"p",quantity:1,current_quantity:1,price:35400,unit_cost:null},
      {user_id:"u",order_id:"estimated",shopify_product_id:"q",quantity:1,current_quantity:1,price:17700,unit_cost:3540}]});
  const range={from:"2026-10-15",to:"2026-10-15"};
  await recomputeDailyMetrics(db,"u",range);
  const audit=await loadCogsAudit(db,"u",range,"s");
  assert.deepEqual(audit.orders.map(o=>o.orderNumber).sort(),["#10","#20"]);
  assert.equal(audit.totalRevenue,145);
  assert.equal(audit.totalCost,40);
  assert.equal(audit.orders.find(o=>o.orderNumber==="#10").lines[0].source,"percent");
  assert.equal(audit.orders.find(o=>o.orderNumber==="#20").lines[0].source,"snapshot");
  assert.equal(audit.reconciles,true);
  assert.equal(audit.totalRevenue,db.tables.daily_metrics[0].revenue);
});

test("COGS audit revenue rounds the daily sum like the dashboard, not each converted order", async () => {
  const db=memoryDb({settings:[{user_id:"u",currency:"EUR",timezone:"UTC",fx_rate_override:354,fx_override_currency:"HUF"}],
    shopify_connections:[{id:"s",user_id:"u",reporting_base_currency:"HUF"}],
    orders:[1,2,3].map(id=>({id:String(id),user_id:"u",shopify_connection_id:"s",shopify_order_id:String(id),order_number:`#${id}`,
      currency:"HUF",processed_at:"2026-10-15T12:00:00.000Z",subtotal_price:1,total_price:1,total_shipping:0,total_refunded:0,financial_status:"paid"}))});
  const audit=await loadCogsAudit(db,"u",{from:"2026-10-15",to:"2026-10-15"},"s");
  assert.equal(audit.totalRevenue,.01);
  assert.equal(audit.orders.reduce((n,o)=>n+o.revenue,0),0);
});
test("Missing capture, stale order proof and mixed gateways retain a clearly estimated fee", () => {
  const tx=normalizePayments([raw()],[],[]).transactions;
  for(const proof of [undefined,check({transactionIds:["11","12"]}),check({mixed:true}),check({currency:"CAD"})])
    assert.deepEqual(orderPaymentEffect(order(),tx,()=>354,7,1,proof),{fees:7,adjustment:0,actual:false});
  assert.equal(orderPaymentEffect(order({raw:{updated_at:"2026-10-01T00:00:00Z"}}),tx,()=>354,7,1,check()).actual,false);
});
test("Several captures, refunds and changes in payout currency preserve net settlement; authorizations are not captures", () => {
  const tx=normalizePayments([raw(),raw({id:2,source_order_transaction_id:12,currency:"USD",amount:"20",fee:"1",net:"19"}),
    raw({id:3,type:"refund",source_order_transaction_id:13,amount:"-10",fee:"0",net:"-10"})],[],[]).transactions;
  const e=orderPaymentEffect(order({currency:"EUR",total_price:120,total_refunded:10}),tx,c=>c==="USD"?.9:1,20,1,check({currency:"EUR",transactionIds:["11","12","13"]}));
  assert.equal(e.actual,true); close(e.fees,4.9); close(e.adjustment,-2);
});
test("Campaigns retain imported fees and estimate only orders lacking fees", () => {
  const input={grossRevenue:200,refunds:0,cogs:0,adspendFb:0,adspendGoogle:0,orders:2};
  addOrderPayments(input,{grossRevenue:100},1,1);
  addOrderPayments(input,{grossRevenue:100,paymentFees:5,paymentAdjustment:-2},1,1);
  const c=calcPnlDay(input,fees); close(c.paymentFee,7.8); close(c.profit,190.2);
  const share=collectionOrderShare({grossRevenue:100,refunds:0,paymentFees:5,paymentAdjustment:-2,items:[{productId:"a",units:1,revenue:40,weight:40,cost:10},{productId:"b",units:1,revenue:60,weight:60,cost:15}]},new Set(["a"]));
  close(share.paymentFees,2); close(share.paymentAdjustment,-.8);
});
test("Chargeback.io alert fees follow the exact shop, with ownership applied once and no second refund", async () => {
  const { projectParticipationDays } = require("../src/lib/trackers/pnl-projection.ts");
  const { sheetShares, participationKey } = require("../src/lib/dashboard/store-participation.ts");
  const date = "2026-09-01";
  const fee = { user_id:"u", date, kind:"expense", amount:29, currency:"EUR",
    label:"Chargeback.io [foo.myshopify.com] #123" };
  const db = memoryDb({
    settings:[{ user_id:"u", currency:"EUR", timezone:"UTC", payment_fee_pct:2.5,
      payment_fee_fixed:.3, default_product_cost_pct:30, default_shipping_cost:0 }],
    shopify_connections:["main","foo"].map(id => ({
      user_id:"u", id, shop_domain:id+".myshopify.com", reporting_base_currency:"EUR" })),
    manual_entries:[fee, {...fee,label:fee.label+" part 2"}, {...fee,kind:"profit",amount:2},
      {...fee,user_id:"other"}, {...fee,label:"Chargeback.io [old.myshopify.com]"},
      {...fee,label:"Personal expense", amount:7}],
    pnl_settings:[{ user_id:"u",currency:"€" }]
  });
  const range = { from:date, to:date };
  await recomputeDailyMetrics(db, "u", range);
  await recomputeDailyMetrics(db, "u", range, { storeId:"foo" });
  const rows = db.tables.daily_metrics;
  assert.equal(rows.length, 2);
  const main = rows.find(r => r.shopify_connection_id === "main");
  const shop = rows.find(r => r.shopify_connection_id === "foo");
  assert.equal(main.profit, -7);
  assert.equal(main.payment_adjustment, 0);
  assert.equal(shop.payment_adjustment, -56);
  assert.equal(shop.profit, -56);
  for (const key of ["manual_adjustment","gross_revenue","refunds","ad_spend","roas"]) assert.equal(shop[key], 0);
  await projectPnlMonth(db, "u", 2026, 9);
  assert.equal(db.tables.pnl_days[0].payment_adjustment, -56);
  const share = sheetShares({[participationKey("foo")]:50}, "foo");
  const { days:[day] } = projectParticipationDays([shop], [], new Map([["foo",1]]),
    new Map([["foo",share]]), Array(12).fill({feeFb:0,feeGoogle:0,txFee:0,paymentPct:0}));
  assert.equal(day.participation.profit, -28);
});

test("Actual Shopify fees and verified adjustments flow into metrics, P&L and campaign sales, isolated by store", async () => {
  const snapshot=normalizePayments([raw(),raw({id:2,type:"dispute",processed_at:"2026-09-02T10:00:00Z",amount:"-10",fee:"15",net:"-25"})],[],[]);
  snapshot.orders={"10":check({currency:"EUR",captured:100})};
  const db=memoryDb({settings:[{user_id:"u",currency:"EUR",timezone:"UTC",payment_fee_pct:2.5,payment_fee_fixed:.3,default_product_cost_pct:30,default_shipping_cost:0}],
    shopify_connections:[{user_id:"u",id:"s",reporting_base_currency:"EUR"}],
    shopify_payment_accounts:[{user_id:"u",shopify_connection_id:"s",snapshot},{user_id:"other",shopify_connection_id:"foreign",snapshot}],
    orders:[{...order({currency:"EUR",total_price:100}),id:"o",user_id:"u",shopify_connection_id:"s",order_number:"#10",processed_at:"2026-09-01T12:00:00Z",subtotal_price:100,total_shipping:0,total_discounts:0,test:false,cancelled_at:null}],
    order_line_items:[{id:"l",user_id:"u",order_id:"o",shopify_product_id:"p",quantity:1,current_quantity:1,price:100,unit_cost:30}],pnl_settings:[{user_id:"u",currency:"€"}]});
  await recomputeDailyMetrics(db,"u",{from:"2026-09-01",to:"2026-09-02"});
  const [a,b]=db.tables.daily_metrics; assert.equal(a.profit,66); assert.equal(a.payment_fees,4); assert.equal(a.payment_orders_actual,1);
  assert.equal(b.orders_count,0);assert.equal(b.payment_fees,0);assert.equal(b.payment_adjustment,-25);assert.equal(b.profit,-25);
  await projectPnlMonth(db,"u",2026,9); assert.equal(db.tables.pnl_days[0].payment_fees,4);assert.equal(db.tables.pnl_days[1].payment_adjustment,-25);
  db.tables.pnl_days[0].notes="Keep";db.tables.pnl_days[0].gross_revenue=999;
  await projectPnlMonth(db,"u",2026,9,{costsOnly:true});assert.equal(db.tables.pnl_days[0].gross_revenue,999);assert.equal(db.tables.pnl_days[0].notes,"Keep");
  const sales=await fetchTrackerOrderSales(db,"u",{from:"2026-09-01",to:"2026-09-01"},"UTC","all");assert.equal(sales[0].paymentFees,4);
  assert.deepEqual([...(await loadPaymentSnapshots(db,"u")).keys()],["s"]);
});
test("A currency change never reinterprets historical store totals; HUF override cannot apply to USD", async () => {
  const db=memoryDb({shopify_connections:[{id:"s",user_id:"u",reporting_base_currency:"HUF"}],orders:[{user_id:"u",shopify_connection_id:"s",currency:"CAD",processed_at:"2026-10-01"}]});
  assert.equal(await getStoreCurrency(db,"u","s"),"HUF");
  const original=global.fetch;global.fetch=async()=>new Response(JSON.stringify({rates:{EUR:.92}}),{status:200});
  try {assert.equal(await resolveFx("HUF","EUR",{storeCurrency:"HUF",displayCurrency:"EUR",override:354,overrideCurrency:"HUF",required:true}),1/354);
    assert.equal(await resolveFx("USD","EUR",{storeCurrency:"USD",displayCurrency:"EUR",override:354,overrideCurrency:"HUF",required:true}),.92);
  } finally {global.fetch=original;}
});
test("A failed page or permission error keeps the last successful snapshot and exposes an error", async () => {
  process.env.TOKEN_ENCRYPTION_KEY="11".repeat(32);
  const saved=normalizePayments([raw()],[payout()],[]);
  const conn={id:"s",user_id:"u",shop_domain:"store.myshopify.com",auth_type:"token",access_token:encryptToken("test-only")};
  const db=memoryDb({shopify_payment_accounts:[{shopify_connection_id:"s",user_id:"u",snapshot:saved,synced_at:"2026-09-01",refresh_pending:true}]});
  const original=global.fetch;global.fetch=async()=>new Response("forbidden",{status:403});
  try {const result=await syncShopifyPayments(db,conn);assert.equal(result.available,true);assert.equal(result.changed,true);
    assert.match(result.error,/permissão/);
    assert.deepEqual(db.tables.shopify_payment_accounts[0].snapshot,saved);assert.equal(db.tables.shopify_payment_accounts[0].synced_at,"2026-09-01");assert.match(db.tables.shopify_payment_accounts[0].last_error,/permissão/);
  } finally {global.fetch=original;}
});
test("Ledger pagination imports all pages and missing payloads fail instead of erasing history", async () => {
  const original=global.fetch;
  global.fetch=async(url)=>{
    const u=new URL(url);const resource=u.pathname;
    if(resource.includes("transactions")) return u.searchParams.has("page_info") ? Response.json({transactions:[raw({id:2})]})
      : new Response(JSON.stringify({transactions:[raw()]}),{headers:{Link:'<https://store.myshopify.com/admin/api/2026-07/shopify_payments/balance/transactions.json?page_info=second>; rel="next"'}});
    if(resource.includes("payouts"))return Response.json({payouts:[payout()]});
    return Response.json({balance:[]});
  };
  try {assert.equal((await fetchPaymentSnapshot("store.myshopify.com","test")).transactions.length,2);
    global.fetch=async()=>Response.json({});await assert.rejects(()=>fetchPaymentSnapshot("store.myshopify.com","test"),/incompleto/);
  } finally {global.fetch=original;}
});
test("Google collection profit deducts actual payment fees and settlement changes exactly once for mixed baskets", () => {
  const campaign={key:"k",campaignId:"1",name:"Test",storeId:"s",rate:1,collectionHandle:"a"};
  const order={id:"o",storeId:"s",date:"2026-09-01",collectionHandle:null,grossRevenue:100,refunds:0,cost:25,
    paymentFees:5,paymentAdjustment:-2,items:[{productId:"p",units:1,revenue:40,weight:40,cost:10},{productId:"q",units:1,revenue:60,weight:60,cost:15}]};
  const groups=buildGoogleCollections([campaign],[{key:"k",date:"2026-09-01",spend:2,grossSpend:2,conversions:1,conversionValue:40,clicks:1,impressions:1}],
    [order],[{id:"s",name:"S",rate:1}],[],new Map([["s:a",["p"]]]));
  const s=summariseCollection(groups[0].days,true);close(s.paymentFees,2);close(s.paymentAdjustment,-.8);close(s.profit,25.2);
});
test("Repeated automatic refresh is idempotent; changing only the transfer status does not rebuild profit", async () => {
  process.env.TOKEN_ENCRYPTION_KEY="11".repeat(32);
  const saved=normalizePayments([raw()],[payout()],[]);saved.orders={"10":check()};
  // jsonb does not preserve insertion order. Round-trip through the database's
  // reordered representation before comparing with a freshly parsed API result.
  saved.transactions=saved.transactions.map(t=>Object.fromEntries(Object.entries(t).reverse()));
  saved.orders["10"]=Object.fromEntries(Object.entries(saved.orders["10"]).reverse());
  const conn={id:"s",user_id:"u",shop_domain:"store.myshopify.com",auth_type:"token",access_token:encryptToken("test-only")};
  const db=memoryDb({shopify_payment_accounts:[{shopify_connection_id:"s",user_id:"u",snapshot:saved,refresh_pending:false}],
    orders:[{user_id:"u",shopify_connection_id:"s",shopify_order_id:"10",source_updated_at:check().updatedAt}]});
  const original=global.fetch;global.fetch=async(url)=>url.includes("transactions")?Response.json({transactions:[raw()]}):url.includes("payouts")?Response.json({payouts:[payout({status:"in_transit"})]}):Response.json({balance:[]});
  try {assert.deepEqual(await syncShopifyPayments(db,conn),{changed:false,available:true});
    assert.equal(db.tables.shopify_payment_accounts[0].snapshot.payouts[0].status,"in_transit");
    assert.deepEqual(await syncShopifyPayments(db,conn),{changed:false,available:true});
    db.tables.shopify_payment_accounts[0].refresh_pending=true;
    assert.equal((await syncShopifyPayments(db,conn)).changed,true);
  } finally {global.fetch=original;}
});

test("Pending-cash card renders native currencies, negative debits and selected-store coverage without exposing another user", async () => {
  const { renderToStaticMarkup } = require("react-dom/server");
  const server = require("../src/lib/supabase/server.ts");
  const { PendingPayments } = require("../src/components/dashboard/pending-payments.tsx");
  const eur = normalizePayments([raw()], [payout({status:"in_transit"})], []);
  const usd = normalizePayments([raw({currency:"USD",type:"refund",amount:"-20",fee:"0",net:"-20"})], [payout({currency:"USD",amount:"-20",status:"in_transit"})], []);
  const db = memoryDb({shopify_payment_accounts:[
    {user_id:"u",shopify_connection_id:"a",snapshot:eur,synced_at:new Date().toISOString()},
    {user_id:"u",shopify_connection_id:"b",snapshot:usd,synced_at:new Date().toISOString()},
    {user_id:"other",shopify_connection_id:"foreign",snapshot:eur,synced_at:new Date().toISOString()},
  ]});
  const original = server.createClient; server.createClient = async () => db;
  const stores = [{id:"a",shop_name:"A",shop_domain:"a.myshopify.com"}, {id:"b",shop_name:"B",shop_domain:"b.myshopify.com"}];
  const render = async props => renderToStaticMarkup(await PendingPayments({userId:"u",stores,currency:"EUR",storePercentages:new Map(),...props})).replace(/\s+/g," ");
  try {
    const all = await render({});
    assert.match(all,/96,00 €/); assert.match(all,/-20,00/); assert.match(all,/USD · a debitar/);
    assert.match(all,/independente do período de vendas/); assert.doesNotMatch(all,/192,00|Algumas lojas/);
    const selected = await render({storeId:"a"});
    assert.match(selected,/96,00 €/); assert.doesNotMatch(selected,/USD|-20,00|Algumas lojas/);
    assert.match(await render({stores:[...stores,{id:"c",shop_name:"C",shop_domain:"c.myshopify.com"}]}),/Algumas lojas/);
    db.tables.shopify_payment_accounts[0].last_error="Unavailable";
    assert.match(await render({storeId:"a"}),/dados por atualizar/);
    assert.match(await render({storeId:"missing"}),/Recebimentos ainda por sincronizar/);
  } finally { server.createClient = original; }
});
