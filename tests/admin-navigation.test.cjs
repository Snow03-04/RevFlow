process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://test.invalid';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test-only';
require('../scripts/register-ts.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { NextRequest } = require('next/server');
const actor = '10000000-0000-4000-8000-000000000001';
const target = '20000000-0000-4000-8000-000000000002';
const dbCalls = [], invalidations = [];
let user = null, role = 'member', source = 'same-origin';
const db = {
  async rpc(name, args) {
    if(name === 'revflow_account') return { data: { user_id: args.p_user_id, role }, error: null };
    dbCalls.push({name, args});
    if (name === 'revflow_admin_overview') return {data:{members:[],contacts:[],audit:[]},error:null};
    if (name === 'revflow_admin_update') return {data:null,error:null};
    throw Error('unexpected RPC');
  }
};
const original = Module._load;
Module._load = function (name, ...args) {
  if(name === '@/lib/supabase/server') return { getAuthenticatedUser: async()=>user };
  if(name === '@/lib/supabase/admin') return { createAdminClient: ()=>db };
  if(name === 'next/cache') return { revalidatePath: path=>invalidations.push(path) };
  if(name === 'next/headers') return { headers:async()=>new Headers({'Sec-Fetch-Site':source}) };
  if(name === '@supabase/ssr') return { createServerClient:()=>({auth:{getUser:async()=>({data:{user}})}}) };
  return original.call(this,name,...args);
};
const page = require('../src/app/admin/page.tsx').default;
const { Management } = require('../src/app/admin/management.tsx');
const { updateAdminAction } = require('../src/app/admin/actions.ts');
const { Members, memberFlags } = require('../src/components/admin/members.tsx');
const { updateSession } = require('../src/lib/supabase/middleware.ts');
Module._load = original;
const form = (action='grant_access', id=target) => {
  const change = new FormData();
  change.set('target', id);
  change.set('action', action);
  change.set('p_actor',target);
  return change;
};

test('admin defaults to the podium and switching tabs keeps the chosen period',async()=>{
  role='admin';user={id:actor};
  const get=async params=>page({searchParams:Promise.resolve(params)});
  const home=await get({});
  const header = renderToStaticMarkup(home.props.children[0]);
  assert.match(header,/href="\/admin"/);
  assert.match(header,/href="\/admin\?view=gestao"/);
  assert.match(header,/href="\/admin\?view=apoio"/);
  assert.match(header,/Classificação/);
  assert.match(header,/Utilizadores/);
  assert.match(header,/Apoio.*Globo Priv/);
  assert.match(header,/href="\/admin\?view=globo"/);
  const globe = await get({view:'globo',period:'month'});
  const tabs = renderToStaticMarkup(globe.props.children[0]);
  assert.match(tabs,/\/admin\?view=globo&amp;period=month/);
  assert.equal((tabs.match(/aria-current="page"/g) ?? []).length,1);
  assert.equal(globe.props.children[1].type.name,'AdminGlobe');
  assert.match(renderToStaticMarkup(globe.props.children[1]),/data-admin-globe="true"/);
  assert.equal(home.props.children[1].type,React.Suspense);
  const accounts=await get({view:'gestao',period:'month'});
  assert.equal(accounts.props.children[1].type,Management);
  assert.equal(accounts.props.children[1].props.support,false);
  assert.match(renderToStaticMarkup(accounts.props.children[0]),/\/admin\?period=month/);
  const contacts=await get({view:'apoio'});
  assert.equal(contacts.props.children[1].props.support,true);
  assert.equal((await get({view:'invalid'})).props.children[1].type, React.Suspense);
});

test('direct management and server action calls require a verified admin, including on revoked sessions',async()=>{
  dbCalls.length=0; invalidations.length=0;
  role='admin';user={id:actor};
  const home=await page({searchParams:Promise.resolve({})});
  const results=home.props.children[1].props.children;
  for(user of [null,{id:actor,user_metadata:{role:'admin'}}]) {
    role='member';
    const redirect=err=>err.digest?.startsWith('NEXT_REDIRECT;');
    await assert.rejects(results.type(results.props),redirect);
    await assert.rejects(page({searchParams:Promise.resolve({view:'globo'})}),redirect);
    await assert.rejects(Management({support:false}),redirect);
    await assert.rejects(Management({support:true}),redirect);
    for(const action of ['grant_access','revoke_access','resolve_contact']) {
      await assert.rejects(updateAdminAction(form(action)),redirect);
    }
  }
  assert.equal(dbCalls.length,0);
  assert.equal(invalidations.length,0);
});

test('account changes reject invalid input, self-targeting and foreign origins, and always take the actor from the verified session',async()=>{
  user={id:actor}; role='admin';
  dbCalls.length=0; invalidations.length=0;
  const duplicate=form();duplicate.append('target',actor);
  for(const payload of [duplicate,form('set_admin'),form('grant_access','invalid'),form('revoke_access',actor)]) {
    await assert.rejects(updateAdminAction(payload));
  }
  source='cross-site';
  await assert.rejects(updateAdminAction(form()));
  assert.equal(dbCalls.length,0);
  source='same-origin';
  await updateAdminAction(form());
  assert.deepEqual(dbCalls,[{name:'revflow_admin_update',args:{p_actor:actor,p_target:target,p_action:'grant_access'}}]);
  assert.deepEqual(invalidations,['/admin']);
});

test('access change controls appear only on the admin page and before confirmation no mutation is requested',async()=>{
  role='admin';user={id:actor};dbCalls.length=0;
  const response=await Management({support:false});
  assert.equal(response.props.children[0].type, Members);
  assert.deepEqual(dbCalls.map(q=>q.name),['revflow_admin_overview']);
  assert.ok(!('contacts' in response.props.children[0].props));
  assert.ok(!('audit' in response.props.children[0].props));
});

test('all admin views forbid shared caching and redirect logged out requests',async()=>{
  for(user of [null,{id:actor}]) for(const view of ['', '?view=gestao','?view=apoio','?period=month']) {
    const response=await updateSession(new NextRequest('https://example.test/admin'+view));
    assert.match(response.headers.get('Cache-Control'),/private, no-store/);
    assert.equal(response.headers.get('CDN-Cache-Control'),'no-store');
    assert.equal(response.headers.get('Netlify-CDN-Cache-Control'),'no-store');
    if(!user) assert.match(response.headers.get('location'),/\/login\?redirectTo=/);
  }
});

test('admin access is protected in the directory and access filters match paid and expired plans',()=>{
  const now=Date.parse('2026-12-14T12:00Z');
  const admin={id:actor,role:'admin',name:'Admin',email:'admin@example.invalid',complimentary:true};
  const paid={id:target,role:'member',name:'Example',email:'test@example.invalid',status:'active',paid_until:'2026-12-15T00:00Z'};
  const html=renderToStaticMarkup(React.createElement(Members,{members:[admin, paid],checkedAt:now,updateAction:async()=>{}}));
  assert.match(html,/Protegido/);
  assert.doesNotMatch(html,/Retirar acesso incluído · admin/);
  assert.match(html,/Oferecer acesso · test/);
  assert.ok(memberFlags(paid,now).paid);
  assert.ok(memberFlags(paid,Date.parse(paid.paid_until)).inactive);
  assert.ok(!memberFlags({...paid,complimentary:true},Date.parse(paid.paid_until)).inactive);
});
