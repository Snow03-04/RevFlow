process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://test.invalid';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service';
process.env.CRON_SECRET = 'test-secret';
require('../scripts/register-ts.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const { portfolio, combinedPacing } = require('../src/lib/admin/globe-server.ts');
const { uniqueGlobeOrders } = require('../src/lib/live/globe.ts');
const { createAdminFeed, dormantSalesGaps } = require('../src/lib/live/admin-feed.ts');
const { globeMemberIndex, memberCount } = require('../src/lib/admin/globe-members.ts');

test('only dormant shops with no contribution may lack Analytics at a combined milestone',()=>{
  const active = [{key:'shop'}];
  const check = (scope=active, totals={}, payments=[]) =>
    dormantSalesGaps(['shop','old'], ['old'], scope, totals, payments);
  assert.equal(check(),true);
  assert.equal(check(null),false);
  assert.equal(check([...active,{key:'old'}]),false);
  assert.equal(check(active,{old:{n:1,rev:0}}),false);
  assert.equal(check(active,{old:{n:0,rev:-10}}),false);
  assert.equal(check(active,{},[{order:{store:'old'}}]),false);
  assert.equal(dormantSalesGaps(['old'],['old'],[],{},[]),false);
});

const group = { id:'legacy', sourceIds:['legacy','current','foreign'], name:'Atelier' };
const owners = ['t','p','g','s'].map(id => ({ id, user_metadata:id==='t'?{reporting_store_groups:[group]}:{} }));
const shop = (id,user_id,domain=id,status='active') => ({ id, user_id, shop_domain:domain+'.myshopify.com',status,shop_name:id });
const shops = [
  shop('legacy','t','first','revoked'),shop('current','t','second','error'),
  shop('copy','p','SECOND'),shop('danica','g'),shop('shop','s'),
  shop('old','s','closed','revoked'),shop('foreign','outside'),
];
const p = portfolio(owners,shops,[]);

test('the private scope accepts only the pinned identities and groups owned sources across the four portfolios',()=>{
  assert.equal(memberCount,4);
  for(const id of ['','admin','trevorsantos314','simao','unrelated']) assert.equal(globeMemberIndex(id),-1);
  assert.deepEqual(p.stores.map(s=>s.id),['legacy','current','danica','shop']);
  assert.deepEqual(p.groups[0].sourceIds,['legacy','current']);
  assert.equal(p.brand('copy'),'legacy');
  assert.equal(p.aliases.has('foreign'),false);
  assert.equal(p.aliases.has('old'),false);
});

test('same Shopify ID in other domains survives, a duplicate shares one AfterSell and a cancellation wins',()=>{
  const row = {shopify_order_id:'111', shopify_connection_id:'current',total_price:50,revision:'2026-12-16T08:00:00Z',
    upsellHistory:{events:[['transaction',12]],paid:{total:50,ups:{transaction:5}}}};
  const copy = {...row,shopify_connection_id:'copy',revision:'2026-12-16T08:01:00Z',total_price:60,
    upsellHistory:{events:[['transaction',12],['other',13]]}};
  const rows = uniqueGlobeOrders([row,copy,{...row,shopify_connection_id:'legacy'},{...copy,shopify_connection_id:'foreign'}],p.aliases);
  assert.deepEqual(rows.map(x=>x.shopify_connection_id),['current','legacy']);
  assert.equal(rows[0].total_price,60);
  assert.deepEqual(rows[0].upsellHistory.events,[['transaction',12],['other',13]]);
  assert.equal(rows[0].upsellHistory.paid.ups.transaction,5);
  assert.equal(uniqueGlobeOrders([{...copy,cancelled_at:'cancelled'},row],p.aliases).length,0);
});

test('one advertising account counts once at full value across users and combines with the other platform',()=>{
  const ad = {providerKey:'google:1',storeId:'legacy',spent:45,forecast:100,firstDayExtra:0,observedAt:'2026-12-16T08:00:00Z'};
  const r = combinedPacing(p,'2026-12-16',[ad,{...ad,storeId:'copy',spent:49,observedAt:'2026-12-16T09:00:00Z'},
    {...ad,storeId:'current',providerKey:'meta:1',spent:21},{...ad,storeId:'foreign'}]);
  assert.equal(r.stores.legacy.spent,70);
  assert.equal(r.full.spent,70);
  assert.equal(r.full.forecast,200);
  assert.equal(r.stores.copy,undefined);
});

test('admin refresh does not play history, double announce a shared sale or lose cancellations and late payments',()=>{
  const feed = createAdminFeed();
  const first = {id:'a',store:'one',revision:1,total:20};
  const next = {id:'b',store:'one',revision:2,total:25};
  const snap = {day:'2026-12-16',orders:[first]};
  feed.seed(snap);
  assert.deepEqual(feed.changes(snap),[]);
  const sale = {...snap,orders:[first,next]};
  assert.deepEqual(feed.changes(sale),[{t:'order',o:next}]);
  assert.deepEqual(feed.changes(sale),[]);
  const upsell = {...next,upsells:[['charge',150,10]],total:35};
  const late = {...first,id:'yesterday',upsells:[['late',180,5]]};
  const update = {...snap,orders:[upsell],upsells:[{id:'yesterday:late',order:late,ts:180}]};
  assert.deepEqual(feed.changes(update),[{t:'update',o:upsell},{t:'cancel',id:'a'},{t:'update',o:late}]);
  assert.deepEqual(feed.changes(update),[]);
  assert.deepEqual(feed.changes({...snap,day:'2026-12-17'}),[]);
});

let user, membership, calls = 0;
const original=Module._load;
Module._load=function(name,...args){
  if(name==='@/lib/supabase/server')return {getAuthenticatedUser:async()=>user};
  if(name==='@/lib/billing/server')return {getMembership:async()=>membership};
  if(name==='@/lib/supabase/admin')return {createAdminClient:()=>{calls++;return {};}};
  if(name==='@/lib/admin/globe-server')return {display:{timeZone:'Europe/Lisbon'},readAdminGlobe:async(_,part,day)=>({part,day})};
  if(name==='@/lib/admin/globe-members')return {globeMemberIndex:id=>id==='selected'?1:-1,adminGlobeTopic:()=>'private-invalidation'};
  return original.call(this,name,...args);
};
const { GET } = require('../src/app/api/admin/globe/route.ts');
delete require.cache[require.resolve('../src/lib/live/realtime.ts')];
const { broadcastLive, liveTopic }=require('../src/lib/live/realtime.ts');
Module._load=original;
const read = query=>GET(new Request('https://test.invalid/api/admin/globe'+query));

test('every API branch rechecks the verified role and owner before opening a privileged client',async()=>{
  for (const q of ['', '?part=sales','?part=orders','?part=pacing','?part=activity','?day=2026-01-01']) {
    user=null;
    assert.equal((await read(q)).status,401);
    user={id:'u',user_metadata:{role:'admin'}};
    for(membership of [{user_id:'u',role:'member'},{user_id:'other',role:'admin'}]) assert.equal((await read(q)).status,403);
  }
  membership={user_id:'u',role:'admin'};
  for(const q of ['?user_id=u','?store=all','?part=other','?day=2999-12-10','?part=sales&day=2026-01-01','?part=sales&part=orders']) {
    assert.equal((await read(q)).status,400);
  }
  assert.equal(calls,0);
  const r=await read('?day=2026-01-01');
  assert.equal(r.status,200);
  assert.equal(r.headers.get('Cache-Control'),'private, no-store');
  assert.equal(r.headers.get('Netlify-CDN-Cache-Control'),'no-store');
  assert.deepEqual(await r.json(),{part:'state',day:'2026-01-01'});
  membership={user_id:'u',role:'member'};
  assert.equal((await read('?part=orders')).status,403);
  assert.equal(calls,1);
});

test('the admin channel gets only a content-free refresh, never a personal order or topic',async t=>{
  let messages;
  t.mock.method(global,'fetch',async(_,init)=>{messages=JSON.parse(init.body).messages;return new Response(null,{status:202});});
  for(const event of ['order','update','cancel']){
    const payload={id:'order:123',amount:900};
    await broadcastLive('selected',event,payload);
    assert.deepEqual(messages,[{topic:liveTopic('selected'),event,payload},{topic:'private-invalidation',event:'refresh',payload:{}}]);
    await broadcastLive('unrelated',event,payload);
    assert.equal(messages.length,1);
  }
  await broadcastLive('selected','order',{test:true});
  assert.equal(messages.length,1);
});
