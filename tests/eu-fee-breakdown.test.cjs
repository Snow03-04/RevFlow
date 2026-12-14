process.env.NEXT_PUBLIC_SUPABASE_URL='https://test.invalid';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY='test-only';
require('../scripts/register-ts.cjs');
const test=require('node:test');
const assert=require('node:assert/strict');
const {PGlite}=require('@electric-sql/pglite');
const {readFileSync}=require('node:fs');
const {projectPnlDays}=require('../src/lib/trackers/pnl-projection.ts');
const {calcPnlDay,summariseMonth}=require('../src/lib/trackers/pnl.ts');
const {buildLifetimeReport}=require('../src/lib/trackers/lifetime.ts');
const {buildParticipationReport}=require('../src/lib/dashboard/report.ts');
const {allocateMetaPnl,summariseMetaPnl}=require('../src/lib/trackers/meta-pnl.ts');
const {sumMetaSummaries}=require('../src/lib/trackers/meta-presentation.ts');
const {buildGeneralCollections,summariseGeneralSheet}=require('../src/lib/trackers/general-sheet.ts');
const {buildGoogleCollections,summariseCollection}=require('../src/lib/trackers/google-collections.ts');
const {allocateGooglePnl,summariseGooglePnl}=require('../src/lib/trackers/google-pnl.ts');
const fees=()=>({feeFb:0,feeGoogle:0,txFee:0,paymentPct:0});
const date='2026-10-23';
const metric={date,shopify_connection_id:'s',gross_revenue:100,shipping_revenue:0,revenue:100,refunds:0,
  product_cost:42,eu_order_fees:2,payment_fees:0,payment_adjustment:0,ad_spend_meta:10,ad_spend_google:0,ad_spend:10,
  orders_count:1,units_sold:2,shipping_cost:0,profit:48,ad_clicks:1,roas:10};
const order={id:'o',storeId:'s',date,collectionHandle:'shirts',landingSite:'/?utm_campaign=campaign',grossRevenue:100,refunds:0,
  cost:42,euOrderFee:2,sheetCost:true,paymentFees:0,items:[
    {productId:'a',units:1,revenue:70,weight:70,cost:31.5,euOrderFee:1.5},
    {productId:'b',units:1,revenue:30,weight:30,cost:10.5,euOrderFee:0.5}]};

test('additive migration is repeatable and preserves existing stored costs and profit',async()=>{
  const db=new PGlite();
  try {
    await db.exec('create table daily_metrics(product_cost numeric,profit numeric);create table pnl_days(cogs numeric);insert into daily_metrics values(42,48);insert into pnl_days values(42);');
    const sql=readFileSync('supabase/migrations/0048_eu_fee_breakdown.sql','utf8');
    await db.exec(sql);await db.exec(sql);
    assert.deepEqual((await db.query('select * from daily_metrics')).rows,[{product_cost:'42',profit:'48',eu_order_fees:'0.00'}]);
    assert.equal((await db.query('select * from pnl_days')).rows[0].cogs,'42');
  }finally{await db.close();}
});

test('FX projection, daily and monthly COG Impact exclude fees without changing profit',()=>{
  const [p]=projectPnlDays([metric],new Map([['s',2]]));
  assert.equal(p.cogs,84);assert.equal(p.eu_order_fees,4);
  const input={grossRevenue:p.gross_revenue,refunds:p.refunds,cogs:p.cogs,euOrderFees:p.eu_order_fees,adspendFb:p.adspend_fb,adspendGoogle:0,orders:1};
  const day=calcPnlDay(input,fees());
  assert.equal(day.profit,96);assert.equal(day.cogImpactPct,0.4);assert.equal(day.cogImpactWithEuFeesPct,0.42);
  const month=summariseMonth(10,[input],fees());
  assert.equal(month.cogs,80);assert.equal(month.euOrderFees,4);assert.equal(month.profit,96);assert.equal(month.cogImpactPct,0.4);
  assert.equal(month.cogImpactWithEuFeesPct,0.42);
  assert.equal(calcPnlDay({...input,grossRevenue:0},fees()).cogImpactPct,null);
  assert.equal(calcPnlDay({...input,grossRevenue:0},fees()).cogImpactWithEuFeesPct,null);
  // Without EU fees both figures are the same.
  assert.equal(calcPnlDay({...input,cogs:80,euOrderFees:undefined},fees()).cogImpactWithEuFeesPct,0.4);
});

test('COGS Impact with EU fees follows ownership like merchandise COGS, in whole-store and personal ratios',()=>{
  const {projectParticipationDays}=require('../src/lib/trackers/pnl-projection.ts');
  const {sheetShares,participationKey,personalRevenueKey}=require('../src/lib/dashboard/store-participation.ts');
  for(const personal of [false,true]){
    const metadata={[participationKey('s')]:50,[personalRevenueKey]:personal};
    const {days:[p]}=projectParticipationDays([metric],[],new Map([['s',2]]),new Map([['s',sheetShares(metadata,'s')]]),Array(12).fill(fees()));
    // Whole-store ratios keep the full costs; personal ratios halve costs and revenue alike.
    assert.equal(p.participation.ratioCogs,personal?40:80);assert.equal(p.participation.ratioEuFees,personal?2:4);
    const input={participation:p.participation,grossRevenue:p.gross_revenue,refunds:p.refunds,cogs:p.cogs,euOrderFees:p.eu_order_fees,adspendFb:p.adspend_fb,adspendGoogle:0,orders:p.orders};
    const day=calcPnlDay(input,fees());
    assert.equal(day.cogImpactPct,0.4,String(personal));assert.equal(day.cogImpactWithEuFeesPct,0.42,String(personal));
    assert.equal(summariseMonth(10,[input],fees()).cogImpactWithEuFeesPct,0.42);
  }
});

test('one EU fee inside a shared order is halved alongside merchandise, with no second deduction',()=>{
  const {projectParticipationDays}=require('../src/lib/trackers/pnl-projection.ts');
  const {pnlShares,participationKey}=require('../src/lib/dashboard/store-participation.ts');
  const share=pnlShares({[participationKey('s')]:50},'s');
  const {days:[p]}=projectParticipationDays([{...metric,product_cost:35,eu_order_fees:5}],[],new Map([['s',1]]),new Map([['s',share]]),Array(12).fill(fees()));
  const month=summariseMonth(10,[{participation:p.participation,grossRevenue:p.gross_revenue,refunds:p.refunds,cogs:p.cogs,euOrderFees:p.eu_order_fees,adspendFb:p.adspend_fb,adspendGoogle:0,orders:p.orders}],fees());
  assert.equal(month.cogs,15);
  assert.equal(month.euOrderFees,2.5);
  assert.equal(month.profit,27.5);
  assert.equal(month.cogImpactPct,.30);
  assert.equal(month.cogImpactWithEuFeesPct,.35);
});

test('dashboard and P&L show COGS Impact with and without EU fees together',async(t)=>{
  const React=require('react');
  const {renderToStaticMarkup}=require('react-dom/server');
  const {AppRouterContext}=require('next/dist/shared/lib/app-router-context.shared-runtime');
  const {PnlSheet}=require('../src/components/trackers/pnl-sheet.tsx');
  const {PnlDashboard}=require('../src/components/trackers/pnl-dashboard.tsx');
  const [p]=projectPnlDays([metric],new Map([['s',2]]));
  const sheet=renderToStaticMarkup(React.createElement(AppRouterContext.Provider,{value:{refresh(){}}},
    React.createElement(PnlSheet,{year:2026,month:10,currency:'€',defaultFees:fees(),override:null,initialDays:[p],readOnly:true})));
  const headers=[...sheet.matchAll(/<th[^>]*>([^<]*)<\/th>/g)].map(m=>m[1]);
  assert.deepEqual(headers.slice(headers.indexOf('COG %'),headers.indexOf('COG %')+3),['COG %','COG % c/ UE','ROAS']);
  const cells=row=>[...row.matchAll(/<td[^>]*>(?:<span[^>]*>)?([^<]*)/g)].map(m=>m[1]);
  const at=headers.indexOf('COG %');
  const dayRow=cells(sheet.slice(sheet.indexOf('23 · '),sheet.indexOf('24 · ')));
  // The slice starts inside the date cell, so the remaining cells are one to the left.
  assert.deepEqual(dayRow.slice(at-1,at+1),['40.0%','42.0%']);
  const footer=cells(sheet.slice(sheet.indexOf('<tfoot>')));
  assert.deepEqual(footer.slice(at,at+2),['40.0%','42.0%']);
  assert.match(sheet,/o COG % não as conta e o COG % c\/ UE soma-as/);

  const input={grossRevenue:p.gross_revenue,refunds:p.refunds,cogs:p.cogs,euOrderFees:p.eu_order_fees,adspendFb:p.adspend_fb,adspendGoogle:0,orders:1};
  const months=[summariseMonth(10,[input],fees()),summariseMonth(11,[{...input,cogs:104,euOrderFees:4}],fees())];
  const annual=renderToStaticMarkup(React.createElement(PnlDashboard,{months,currency:'€'}));
  // Year: (80 + 100) / 400 without the fees, (84 + 104) / 400 with them.
  assert.match(annual,/COGS Impact<\/p><p[^>]*>45\.0%<\/p>/);
  assert.match(annual,/COGS Impact c\/ taxas UE<\/p><p[^>]*>47\.0%<\/p>/);
  const monthCells=[...annual.matchAll(/<td[^>]*>([^<]*)<\/td>/g)].map(m=>m[1]);
  assert.deepEqual(monthCells.slice(monthCells.indexOf('Novembro')+6,monthCells.indexOf('Novembro')+10),['50.0%','52.0%','€100.00','€4.00']);
  assert.match(annual,/COGS sem taxas UE<\/p><p[^>]*>€180\.00<\/p>/);
  assert.match(annual,/Taxas UE<\/p><p[^>]*>€8\.00<\/p>/);

  const server=require('../src/lib/supabase/server.ts');
  const report=require('../src/lib/dashboard/report.ts');
  const {DashboardMetrics}=require('../src/components/dashboard/dashboard-metrics.tsx');
  const {KpiCard}=require('../src/components/dashboard/kpi-card.tsx');
  t.mock.method(server,'createClient',async()=>({}));
  t.mock.method(require('../src/lib/google/billing.ts'),'googleOverspendTotal',async()=>0);
  const kpis=node=>!node||typeof node!=='object'?[]:Array.isArray(node)?node.flatMap(kpis):node.type===KpiCard?[node]:kpis(node.props?.children);
  const impact=async(current,totalCurrent)=>{
    t.mock.method(report,'getParticipationReport',async()=>({comparison:{current,previous:{}},totalCurrent,series:[],googleEstimatedAmount:0,salesUnavailable:[]}));
    const cards=kpis(await DashboardMetrics({userId:'u',storeRates:new Map(),currency:'EUR',tz:'UTC',period:'last7',showAdBreakdown:false}));
    // Both figures live in the one COGS Impact card; the strip keeps its six cells.
    assert.equal(cards.length,6);
    const card=cards.filter(card=>card.props.label.startsWith('COGS Impact'));
    assert.equal(card.length,1);
    // What is on screen: every animated number also carries a screen-reader copy.
    const shown=renderToStaticMarkup(card[0]).replace(/<span class="sr-only">[^<]*<\/span>/g,'').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();
    return [card[0].props.label,card[0].props.value,card[0].props.secondary.label,card[0].props.secondary.value,shown];
  };
  const total={revenue:200,productCost:80,euOrderFees:4,profit:96};
  assert.deepEqual(await impact(total,total),['COGS Impact',0.4,'c/ taxas UE',0.42,'COGS Impact 40.0% 42.0% c/ taxas UE']);
  // A summary without a fee amount shows the same figure twice.
  assert.deepEqual(await impact({revenue:200,productCost:80},{revenue:200,productCost:80}),['COGS Impact',0.4,'c/ taxas UE',0.4,'COGS Impact 40.0% 40.0% c/ taxas UE']);
  assert.deepEqual(await impact({revenue:0,productCost:0},{revenue:0,productCost:0,euOrderFees:0}),['COGS Impact',null,'c/ taxas UE',null,'COGS Impact — — c/ taxas UE']);
});

test('participations scale fees like other expenses; whole-business COGS remain pure',()=>{
  const range={from:date,to:date};
  const report=buildParticipationReport({rows:[metric],estimates:[],rates:new Map([['s',2]]),percentages:new Map([['s',50]]),current:range,previous:range,chart:range});
  assert.equal(report.totalCurrent.productCost,80);assert.equal(report.totalCurrent.euOrderFees,4);
  assert.equal(report.comparison.current.productCost,40);assert.equal(report.comparison.current.euOrderFees,2);
  assert.equal(report.comparison.current.profit,48);
});

test('lifetime total separates product costs and fees, preserving historical profit',()=>{
  const report=buildLifetimeReport({stores:[{id:'s',shop_name:'Shop',shop_domain:'test.invalid'}],histories:new Map(),metrics:[metric],rates:new Map([['s',2]]),feesForDate:fees,today:date});
  assert.equal(report.total.cogs,80);assert.equal(report.total.euOrderFees,4);assert.equal(report.total.profit,96);
});

test('mixed baskets split fees by the same cost allocation, across Meta campaigns and grouped summaries',()=>{
  const campaigns=['a','b'].map(p=>({key:p,name:p,date,storeId:'s',target:{productId:p,via:'link'},rate:1,spend:5,purchases:1,purchaseValue:50}));
  const rows=allocateMetaPnl(campaigns,[order],new Map());
  const summaries=rows.map(r=>summariseMetaPnl([r],fees));
  assert.equal(rows[0].input.euOrderFees,1.5);assert.equal(rows[1].input.euOrderFees,0.5);
  const total=sumMetaSummaries(summaries);
  assert.equal(total.sheetCogs,40);assert.equal(total.input.euOrderFees,2);assert.equal(total.cogsImpact,0.4);assert.equal(total.profit,48);
});

test('general and Google collection COGS exclude the same fee; break-even still includes it',()=>{
  const definitions=[{key:'s:shirts',storeId:'s',handle:'shirts',name:'Shirts',storeName:'Shop',productIds:['a','b'],rate:1,
    campaigns:[{key:'c',platform:'meta',storeId:'s',collectionHandle:'shirts',active:true}]}];
  const [collection]=buildGeneralCollections(definitions,[{key:'c',platform:'meta',date,spend:10}],[order],{from:date,to:date});
  const general=summariseGeneralSheet(collection.days,true,fees);
  assert.equal(general.cogs,40);assert.equal(general.euOrderFees,2);assert.equal(general.profit,48);assert.equal(general.breakEven,100/58);
  const campaign={key:'c',name:'campaign',campaignId:'1',storeId:'s',collectionHandle:'shirts',rate:1};
  const fact={key:'c',date,spend:10,grossSpend:10,clicks:1,impressions:10,conversions:1,conversionValue:100};
  const campaignSummary=summariseGooglePnl(allocateGooglePnl([campaign],[fact],[order]),fees);
  assert.equal(campaignSummary.input.euOrderFees,2);assert.equal(campaignSummary.input.cogs,42);assert.equal(campaignSummary.profit,48);
  const [google]=buildGoogleCollections([campaign],[fact],[order],[{id:'s',name:'Shop',rate:1}],[],new Map([['s:shirts',['a','b']]]));
  const summary=summariseCollection(google.days);
  assert.equal(summary.cogs,40);assert.equal(summary.euOrderFees,2);assert.equal(summary.cogsPct,0.4);assert.equal(summary.profit,48);assert.equal(summary.breakEven,100/58);
});
