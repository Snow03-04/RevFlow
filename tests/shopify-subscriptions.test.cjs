require('../scripts/register-ts.cjs');
process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://localhost:54321';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { PGlite } = require('@electric-sql/pglite');
const { assembleStore, subscriptionSummary } = require('../src/lib/subscriptions/shopify.ts');
const { prepare } = require('../scripts/shopify-subscriptions.cjs');
const { planName, getBillingStores } = require('../src/lib/subscriptions/shopify-server.ts');
const shop = {id:'a',label:'Store',domain:'a.myshopify.com'};
const today = '2026-12-15', now = Date.parse(today+'T12:00:00Z');
const plan = { name:'Advanced',price:{amount:1,currency:'EUR',interval:'month'},promoEnd:'2027-01-15' };
const fixed = {name:'Pickup',usage:false,price:{amount:14.99,currency:'USD',interval:'days30'},renews:'2027-01-12'};
const trial = {name:'Trial',usage:true,trialEnd:'2026-12-17',price:fixed.price};
const apps = [fixed,trial,{name:'Usage',usage:true}];
const data = {plan,apps,synced_at:new Date(now).toISOString()};
test('one charge per contract, separate currencies and cycles, no trial or metered guesses', () => {
  const store = assembleStore(shop,data,today,now);
  const x = subscriptionSummary([store,assembleStore({...shop,id:'b'}, {...data,plan:{...plan,price:{...plan.price,currency:'USD'}}},today,now)]);
  assert.deepEqual(x.totals,[plan.price,{...plan.price,currency:'USD'},{...fixed.price,amount:29.98}]);
  assert.equal(x.trials,2);assert.equal(x.usage,2);assert.equal(x.apps,6);
  assert.equal(x.dates[0].date,trial.trialEnd);assert.equal(x.dates.length,6);
});
test('unknown, stale, changed and expired prices are never current totals',()=>{
  const results=[assembleStore(shop,undefined,today,now),assembleStore(shop,undefined,today,now,'Basic'),
    assembleStore(shop,data,today,now+37*3600000),assembleStore(shop,data,today,now,'Basic'),
    assembleStore(shop,{...data,plan:{...plan,promoEnd:'2026-12-14'}},today,now),
    assembleStore(shop,{...data,apps:[{...trial,trialEnd:'2026-12-14'}]},today,now),
    assembleStore(shop,{...data,apps:'broken'},today,now)];
  assert.deepEqual(results.map(s=>s.status),['unavailable','pending','stale','changed','stale','stale','unavailable']);
  assert.deepEqual(subscriptionSummary(results).totals,[]);
});
test('import requires exact store identity and a complete unique list of valid charges',()=>{
  const entry={domain:shop.domain,details:{plan,apps},count:3};
  const store={shop_domain:shop.domain,status:'active'};
  const read=(input,s=store)=>prepare(input,[s],today);
  assert.equal(read([entry])[0].store,store);
  assert.throws(()=>read([entry,entry]));
  for(const item of [{count:2},{domain:'b.myshopify.com'},{details:{plan,apps:[trial,trial,fixed]}},
    {details:{plan,apps:[fixed,trial,{name:'unknown',usage:false}]}},{details:{plan:{...plan,promoEnd:'2026-12-14'},apps}}]){
    assert.throws(()=>read([{...entry,...item}]));
  }
  assert.throws(()=>read([entry],{...store,status:'revoked'}));
});
test('server filters user, store and status, never exposes credentials or reads arbitrary domains',async()=>{
  assert.equal(await planName({shop_domain:'a.myshopify.com@evil.example'}),null);
  const calls=[];
  const db={from(table){
    const chain={select(){return chain},eq(k,v){calls.push([table,k,v]);return chain},in(k,v){calls.push([table,k,v]);return chain},order(){return chain},
      data:table==='shopify_connections'?[{id:'a',shop_name:'Store',shop_domain:shop.domain,access_token:'secret',client_id:'client'}]
        :[{shopify_connection_id:'a',shop_domain:shop.domain,...data,synced_at:new Date().toISOString()}]};
    return chain;
  }};
  const result=await getBillingStores(db,'u',today,'a');
  assert.equal(result.stores[0].status,'synced');
  assert.doesNotMatch(JSON.stringify(result),/secret|client|token/);
  assert.deepEqual(calls.filter(([,k])=>k==='user_id').map(r=>r[2]),['u','u']);
  assert.deepEqual(calls.find(([,k])=>k==='status')[2],['active','error']);
  assert.equal(calls.find(([,k])=>k==='id')[2],'a');
});
test('snapshots are read-only, scoped to current connected shop and removed on deletion',async()=>{
  const db = new PGlite();
  const uid='00000000-0000-4000-8000-000000000001', other='00000000-0000-4000-8000-000000000002', sid='00000000-0000-4000-8000-000000000003';
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; grant usage on schema auth to authenticated;
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create table auth.users(id uuid primary key);
      create table public.shopify_connections(id uuid primary key,user_id uuid not null, shop_domain text,status text);
      grant select on public.shopify_connections to authenticated;
      insert into auth.users values ('${uid}'),('${other}');
      insert into public.shopify_connections values ('${sid}','${uid}','a.myshopify.com','active');`);
    await db.exec(fs.readFileSync(require('node:path').join(__dirname,'../supabase/migrations/20261215002917_shopify_subscription_snapshots.sql'),'utf8'));
    await db.exec(`set role service_role; insert into public.shopify_subscription_snapshots(shopify_connection_id,user_id,shop_domain,plan,apps)
      values ('${sid}','${uid}','a.myshopify.com','${JSON.stringify(plan)}','[]');
      reset role; set role authenticated; select set_config('request.jwt.claim.sub','${uid}',false)`);
    const count = async()=> (await db.query('select * from shopify_subscription_snapshots')).rows.length;
    assert.equal(await count(),1);
    await assert.rejects(db.exec("update shopify_subscription_snapshots set apps='[]'"),/permission denied/);
    await db.exec(`select set_config('request.jwt.claim.sub','${other}',false)`);
    assert.equal(await count(),0);
    await db.exec(`reset role; update shopify_connections set status='revoked'; set role authenticated; select set_config('request.jwt.claim.sub','${uid}',false)`);
    assert.equal(await count(),0);
    await db.exec('reset role; set role anon');
    await assert.rejects(count(),/permission denied/);
    await db.exec('reset role; delete from shopify_connections');
    assert.equal(await count(),0);
  } finally {await db.close()}
});
