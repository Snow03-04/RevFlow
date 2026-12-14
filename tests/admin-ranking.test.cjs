process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://test.invalid';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test-only';
require('../scripts/register-ts.cjs');
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const { memoryDb } = require('./helpers/memory-db.cjs');
const { dashboardRanges } = require('../src/lib/date.ts');
const { readRanking } = require('../src/lib/admin/ranking-server.ts');
const { rankAccounts, figures, rankingPeriod } = require('../src/lib/admin/ranking.ts');
const { todayYmd } = require('../src/lib/date.ts');
const today = todayYmd('Europe/Lisbon');

function metric(user, store, revenue, spend, date=today) {
  return { id:store+date, shopify_connection_id:store, user_id:user, date, revenue, gross_revenue:revenue, refunds:0,
    product_cost:0, shipping_revenue:0, shipping_cost:0, payment_fees:0, payment_adjustment:0,
    profit:revenue-spend, ad_spend_google:spend, ad_spend_meta:0, ad_spend:spend, eu_order_fees:0,
    ad_clicks:0, orders_count:1, supplier_orders_unpriced:1, units_sold:1 };
}
function fixture() {
  const members = ['first','second','noStore'].map(id=>({id,email:id+'@private.invalid',user_metadata:{full_name:id,secret:'never-show'}}));
  Object.assign(members[0].user_metadata, { dashboard_participation_a:50, reporting_store_groups:[{id:'a',sourceIds:['a','b'],name:'Studio'}] });
  Object.assign(members[1].user_metadata, { dashboard_participation_c:50,dashboard_expense_participation_c:0,
    dashboard_adspend_participation_c:0,dashboard_positive_profit_only_c:true });
  const db = memoryDb({
    shopify_connections:['a','b','c'].map(id=>({id,user_id:id==='c'?'second':'first',shop_name:id,shop_domain:id+'.myshopify.com',
      reporting_base_currency:'EUR',status:'revoked'})),
    settings:members.map(user=>({user_id:user.id,currency:'EUR',timezone:'Europe/Lisbon'})),
    daily_metrics:[metric('first','a',60,10),metric('first','b',40,20),metric('second','c',60,90),metric('outsider','other',99999,0)],
  });
  db.auth={admin:{listUsers:async()=>({data:{users:members},error:null})}};
  return db;
}

test('admin page authenticates before both views, with only allowlisted periods and no public data route', async()=>{
  const page=fs.readFileSync(require.resolve('../src/app/admin/page.tsx'),'utf8');
  assert.match(page,/await requireAdmin\(\);[\s\S]*<Management [\s\S]*<Results period=/);
  assert.match(page,/dynamic = "force-dynamic"/);
  assert.match(fs.readFileSync(require.resolve('../src/lib/admin/ranking-server.ts'),'utf8'),/^import "server-only"/);
  assert.equal(rankingPeriod('../other'), 'today');
  assert.equal(rankingPeriod('month'), 'month');
});

test('anonymous users and members with a forged admin profile cannot access either admin view', async t=>{
  const auth = require('../src/lib/supabase/server.ts');
  const service = require('../src/lib/supabase/admin.ts');
  let user = null, role = 'member', subject = 'self', reads = 0;
  t.mock.method(auth, 'getAuthenticatedUser', async()=>user);
  t.mock.method(service, 'createAdminClient', ()=>({
    rpc:async(name, args)=>{
      assert.equal(name, 'revflow_account');
      assert.equal(args.p_user_id, 'self');
      return {data:{role, user_id:subject},error:null};
    },
    auth:{admin:{listUsers:()=>{reads++; throw Error('forbidden')}}},
  }));
  const page = require('../src/app/admin/page.tsx').default;
  const open = view=>page({searchParams:Promise.resolve({view,period:'month'})});
  for (const view of [undefined, 'gestao', 'apoio']) {
    user=null;
    await assert.rejects(open(view), err=>err.digest?.includes(';/login?redirectTo=%2Fadmin;'));
    user={id:'self', user_metadata:{role:'admin', is_admin:true}};
    await assert.rejects(open(view), err=>err.digest?.includes(';/dashboard;'));
  }
  assert.equal(reads,0);
  role = 'admin';
  subject = 'someone-else';
  await assert.rejects(open('gestao'), err=>err.digest?.includes(';/dashboard;'));
  subject = 'self';
  assert.ok(await open());
});

test('server reports attributed revenue and ad spend, groups stores, protects net profit and never sends identities or raw data', async()=>{
  const db=fixture();
  const report=await readRanking(db,'today');
  assert.equal(report.from,today);
  const [a,b,c]=report.accounts;
  assert.equal(report.accounts.length,3);
  assert.equal(a.name,'first');
  assert.equal(a.place,1);
  assert.equal(a.stores.length,1);
  assert.equal(a.stores[0].name,'Studio');
  assert.equal(a.figures.revenue,50);
  assert.equal(a.figures.orders,2);
  assert.equal(a.figures.spend,15);
  assert.equal(a.figures.profit,35);
  assert.equal(a.figures.roas,50/15);
  assert.equal(a.estimates,true);
  assert.equal(b.figures.revenue,30);
  assert.equal(b.figures.spend,0);
  assert.equal(b.figures.profit,0);
  assert.equal(b.figures.roas,null);
  assert.equal(c.place,null);
  assert.equal(c.status,'empty');
  assert.doesNotMatch(JSON.stringify(report),/never-show|private.invalid|outsider|shopify_connection_id|user_metadata|myshopify/);
  assert.deepEqual(db.writes,[]);
});

test('period adjustments match the P&L across days, including negative days',async()=>{
  const db=fixture();
  db.tables.daily_metrics.push(metric('second','c',100,0,dashboardRanges('yesterday','Europe/Lisbon').current.from));
  const result=await readRanking(db,'last7');
  assert.equal(result.accounts[0].name,'second');
  assert.equal(result.accounts[0].figures.profit,35);
  assert.equal(result.accounts[0].figures.revenue,80);
});

test('failed reads remain unavailable, pagination covers the entire directory, and ties use profit',async()=>{
  const db=fixture();
  const users=Array.from({length:101},(_,i)=>({id:String(i),user_metadata:{name:'M'+i}}));
  db.auth.admin.listUsers=async({page,perPage})=>({data:{users:users.slice((page-1)*perPage,page*perPage)},error:null});
  const read=db.from.bind(db);
  db.from=table=>{
    const q=read(table),eq=q.eq;
    q.eq=(k,v)=>{if(table==='shopify_connections'&&v==='100')throw Error('private-error');return eq.call(q,k,v)};
    return q;
  };
  const report=await readRanking(db,'today');
  assert.equal(report.accounts.length,101);
  const last=report.accounts.find(row=>row.name==='M100');
  assert.equal(last.status,'failed');
  assert.equal(last.figures,null);
  assert.equal(last.place,null);
  assert.doesNotMatch(JSON.stringify(report),/private-error/);
  const row=(name,revenue,profit)=>({name,figures:{revenue,profit}});
  const tied=rankAccounts([row('X',80,-1),row('Z',0,1),row('A',80,3)]);
  assert.deepEqual(tied.map(r=>r.place),[1,2,null]);
  assert.equal(tied[0].name,'A');
});

test('display values normalize to euro without changing ROAS or margin and reject invalid FX',()=>{
  const sample={revenue:200,adSpend:50,profit:20,ordersCount:3};
  assert.deepEqual(figures(sample,.5),{revenue:100,spend:25,orders:3,profit:10,margin:.1,roas:4});
  assert.throws(()=>figures(sample,NaN));
  assert.equal(figures({...sample,revenue:0},1).margin,null);
});
