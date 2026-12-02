process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://test.invalid';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test-only';
require('../scripts/register-ts.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const {gzipSync} = require('node:zlib');
const refs = require('../src/lib/supplier/reference.ts');
const connections = require('../src/lib/supplier/connection.ts');
const {fetchSupplierCosts, parseSupplierCsv} = require('../src/lib/supplier/sheet.ts');
const {fetchFeishuCsv, listFeishuTabs} = require('../src/lib/supplier/feishu.ts');
const format = require('../src/lib/supplier/feishu-format.ts');
const {syncSupplierCosts} = require('../src/lib/supplier/sync.ts');
const {memoryDb} = require('./helpers/memory-db.cjs');
const url = 'https://supplier.feishu.cn/sheets/TestWorkbook?sheet=StoreA';
const ref = refs.parseSheetRef(url);

// Small synthetic wire fixtures: public v9 table format, no production data.
const uint = n => { const a=[]; do {let b=n%128;n=Math.floor(n/128);a.push(b+(n?128:0));}while(n);return Buffer.from(a); };
const cat = (...x) => Buffer.concat(x);
const number = (id,n) => cat(uint(id*8),uint(n));
const value = (id,b) => {b=Buffer.isBuffer(b)?b:Buffer.from(b);return cat(uint(id*8+2),uint(b.length),b);};
const compressed = b => gzipSync(b).toString('base64');
const tab = (id,name) => value(1,cat(number(1,1),value(2,cat(number(1,3),value(3,value(1,cat(value(1,id),value(3,name),number(4,4),number(5,3)))))),value(3,id)));
const top = compressed(cat(tab('StoreA','Store A'),tab('StoreB','Store B')));
function block(rows,start=0,{truncated=false,wrongSheet=false}={}) {
  const strings=[],numbers=[],cells=[Buffer.alloc(0)],indices=[];
  const styles=cat(value(1,number(1,0)),value(1,number(1,1)),value(2,value(2,'€#,##0.00')),value(2,value(2,'[$-en-US]$#,##0.00')));
  for(const row of rows)for(const item of row){
    if(item===null){indices.push(0);continue;}
    let c;
    if(typeof item==='object'){
      const id=numbers.push(item.amount)-1;
      c=cat(number(1,2),number(2,id),number(6,item.currency==='EUR'?0:1));
    }else if(item==='FORMULA')c=cat(number(1,4),number(2,0),number(3,1));
    else c=cat(number(1,3),number(2,strings.push(item)-1));
    indices.push(cells.push(c)-1);
  }
  const nums=Buffer.alloc(numbers.length*8);numbers.forEach((v,i)=>nums.writeDoubleLE(v,i*8));
  const range=cat(number(1,start),number(2,0),number(3,start+rows.length),number(4,3),value(5,wrongSheet?'StoreB':'StoreA'));
  const values=cat(value(1,range),value(2,cat(value(1,nums),...strings.map(s=>value(2,s)))),value(4,styles),
    value(6,cat(value(1,cat(...indices.slice(0,truncated?-1:undefined).map(uint))),...cells.map(c=>value(2,c)))));
  return compressed(value(1,cat(number(1,3),value(2,cat(number(1,12),value(12,values))),value(3,'StoreA'))));
}
const first=block([['order number','cost(USD)','payment status'],['#1001',{amount:13,currency:'EUR'},'paid']]);
const second=block([['#1002',{amount:35.15,currency:'USD'},null],['#1003','out of stock',null]],2);
function responseSnapshot(overrides={}) {
  return {code:0,data:{token:'TestWorkbook',schemaVersion:9,permStatusCode:0,sheetId:'StoreA',changesets:[],snapshot:{
    gzipTopSnapshot:top,gzipBlockMeta:compressed(Buffer.from(JSON.stringify({StoreA:{cellBlockMetas:[
      {blockId:'a',range:{rowStart:0,rowEnd:2,colStart:0,colEnd:3}},
      {blockId:'b',range:{rowStart:2,rowEnd:4,colStart:0,colEnd:3}},
    ]}}))),blocks:{a:first}},...overrides}};
}
function mockPublic(t,{missing=false,denied=false,redirect=false}={}) {
  const calls=[];
  t.mock.method(global,'fetch',async(u,init)=>{
    const parsed=new URL(u);calls.push({url:parsed.href,init});
    if(parsed.pathname.startsWith('/sheets/'))return redirect?new Response(null,{status:302,headers:{location:'https://attacker.invalid/steal'}}):new Response('<html>public</html>',{headers:{'Set-Cookie':'anonymous=public; Path=/; Secure'}});
    assert.equal(init.headers.get('Cookie'),'anonymous=public');
    assert.equal(init.headers.get('Referer'),url);
    if(parsed.pathname.endsWith('/client_vars'))return Response.json(denied?{code:5,msg:'Login Required',data:{}}:responseSnapshot());
    assert.equal(parsed.pathname,'/space/api/v3/sheet/block');
    assert.deepEqual(parsed.searchParams.getAll('blockIds'),['b']);
    return Response.json({code:0,data:{blocks:missing?{}:{b:second}}});
  });return calls;
}

test('Google bindings remain byte-compatible; Feishu tabs and origins have distinct identities',()=>{
  assert.deepEqual(refs.parseSheetRef('https://docs.google.com/spreadsheets/d/id/edit#gid=7'),{id:'id',gid:'7'});
  assert.equal(refs.withSupplierTab(url,'StoreB'),'https://supplier.feishu.cn/sheets/TestWorkbook?sheet=StoreB');
  assert.equal(refs.supplierSourceRef({id:'id',gid:'7'}),'id:7');
  for(const bad of ['http://supplier.feishu.cn/sheets/X','https://supplier.feishu.cn.evil.test/sheets/X','https://u:p@supplier.feishu.cn/sheets/X','https://supplier.feishu.cn:444/sheets/X','https://127.0.0.1/sheets/X','https://supplier.feishu.cn/sheets/X?sheet=../other'])assert.equal(refs.parseSheetRef(bad),null);
  let saved=connections.supplierConnectionUrl('https://docs.google.com/spreadsheets/d/id/edit#gid=7','google');
  saved=connections.upsertSupplierConnection(saved,url,'feishu',true);
  assert.equal(connections.supplierConnections(saved).length,2);
  assert.equal(connections.supplierConnection(saved,'feishu').pendingRefresh,true);
  assert.equal(connections.supplierConnection(saved,'google').url,'https://docs.google.com/spreadsheets/d/id/edit#gid=7');
  assert.notEqual(refs.supplierSourceRef(ref),refs.supplierSourceRef({...ref,origin:'https://other.feishu.cn'}));
  assert.throws(()=>connections.supplierConnectionUrl(url.split('?')[0],'s'),/separador/);
});

test('Public reader lists named tabs and reads every block with cell currency and out-of-stock intact',async(t)=>{
  const calls=mockPublic(t);
  assert.deepEqual(await listFeishuTabs(ref),[{gid:'StoreA',name:'Store A'},{gid:'StoreB',name:'Store B'}]);
  const costs=await fetchSupplierCosts(url);
  assert.equal(calls.filter(c=>c.url.includes('/block?')).length,1);
  assert.deepEqual([...costs.byOrder.values()],[{order:'1001',cost:13,currency:'EUR',paid:true},{order:'1002',cost:35.15,currency:'USD',paid:false}]);
  assert.deepEqual(costs.outOfStockOrders,['1003']);
  assert.equal(costs.currency,null);
  assert.deepEqual(costs.errors,[]);
});

test('Bundled sync-worker reader and bindings support the same Feishu input without server-only or Node APIs',async(t)=>{
  mockPublic(t);
  const {compile}=require('../scripts/patch-hosted-supplier-currencies.cjs');
  const code=compile('sheet')+'\n'+compile('connection');
  const worker=Function(code+'\nreturn {fetchSupplierCosts,supplierConnectionUrl,supplierConnection};')();
  const c=await worker.fetchSupplierCosts(url);
  assert.equal(c.byOrder.get('1002').currency,'USD');
  assert.equal(c.byOrder.get('1001').currency,'EUR');
  assert.equal(worker.supplierConnection(worker.supplierConnectionUrl(url,'s')).url,url);
});

test('Missing blocks, private links and unexpected redirects never become partial costs',async(t)=>{
  for(const options of [{missing:true},{denied:true},{redirect:true}])await t.test(JSON.stringify(options),async(t)=>{
    const calls=mockPublic(t,options);
    assert.equal(await fetchSupplierCosts(url),null);
    assert.ok(calls.every(c=>new URL(c.url).hostname==='supplier.feishu.cn'));
  });
});

test('Decoder rejects truncated/wrong-tab snapshots and formula order prices, while ignoring summary formulas',async()=>{
  for(const options of [{truncated:true},{wrongSheet:true}])await assert.rejects(format.feishuBlockRows(block([['#1001',{amount:10,currency:'EUR'},null]],0,options),'StoreA',[],{rows:4,columns:3}));
  const rows=[];await format.feishuBlockRows(block([['order number','cost','paid'],['#1001','FORMULA','paid']]),'StoreA',rows,{rows:4,columns:3});
  assert.throws(()=>format.feishuRowsCsv(rows),/fórmula/);
  rows[1][0]='total';assert.ok(format.feishuRowsCsv(rows).includes('total'));
  assert.equal(format.feishuCurrency('[$-en-US]$#,##0.00'),'USD');
  assert.throws(()=>format.feishuCurrency('CAD $0.00'));
  assert.throws(()=>format.feishuCurrency('0%'));
});

test('Sync uses provider provenance, preserves other tabs, and does no writes when a source fails',async(t)=>{
  const google=connections.supplierConnectionUrl('https://docs.google.com/spreadsheets/d/id/edit#gid=7','g');
  const binding=connections.upsertSupplierConnection(google,url,'s');
  const fixture={settings:[{user_id:'u',currency:'EUR',timezone:'UTC',supplier_sheet_url:binding}],shopify_connections:[{id:'s',user_id:'u',eu_order_fee_enabled:false}],
    orders:[{id:'o',user_id:'u',shopify_connection_id:'s',order_number:'#1001',processed_at:'2026-12-01T12:00:00Z'}],order_line_items:[],product_costs:[],order_supplier_costs:[]};
  const db=memoryDb(fixture);
  await syncSupplierCosts(db,'u',{storeId:'s',costs:parseSupplierCsv('order,cost,state\n1001,$20,paid'),refresh:false});
  assert.equal(db.tables.order_supplier_costs[0].source_ref,refs.supplierSourceRef(ref));
  assert.equal(db.tables.order_supplier_costs[0].currency,'USD');
  assert.equal(connections.supplierConnection(db.tables.settings[0].supplier_sheet_url,'g').url,connections.supplierConnection(google).url);
  const before=JSON.stringify(db.tables),writes=db.writes.length;
  mockPublic(t,{missing:true});
  await assert.rejects(syncSupplierCosts(db,'u',{storeId:'s',automatic:true,refresh:false}),/custos anteriores/);
  assert.equal(JSON.stringify(db.tables),before);assert.equal(db.writes.length,writes);
});
