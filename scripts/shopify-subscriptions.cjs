// Trusted local runner. No public import endpoint or browser access to service keys.
// --list enumerates eligible shops. JSON on stdin is validated before --apply.
require('./register-ts.cjs');
const { z } = require('zod');
const { createAdminClient } = require('@/lib/supabase/admin');
const { reading, domainSchema } = require('@/lib/subscriptions/shopify');
const { planName } = require('@/lib/subscriptions/shopify-server');
const { todayYmd } = require('@/lib/date');

function prepare(input, stores, today) {
  const values = z.array(reading).min(1).safeParse(input);
  if (!values.success) throw Error('Invalid reading at ' + values.error.issues[0].path.join('.'));
  const byDomain = new Map(stores.map(s => [s.shop_domain, s]));
  if (byDomain.size !== stores.length || new Set(values.data.map(x => x.domain)).size !== values.data.length)
    throw Error('Ambiguous shop');
  return values.data.map(({ domain, details }) => {
    const store = byDomain.get(domain);
    if (!store || !['active', 'error'].includes(store.status)) throw Error('Unexpected shop');
    const dates = [details.plan.promoEnd, ...details.apps.flatMap(a => [a.trialEnd, a.renews])];
    if (dates.some(d => d && d < today)) throw Error('Expired date for ' + domain);
    return { store, details };
  });
}
module.exports = { prepare };

async function main() {
  const mode = process.argv[2];
  if (!['--list','--check','--apply'].includes(mode)) throw Error('Use --list, --check or --apply');
  const owner = z.string().email().parse(process.env.REVFLOW_SUBSCRIPTIONS_OWNER);
  const db = createAdminClient();
  const { data: user } = await db.from('profiles').select('id').eq('email',owner).single();
  if (!user || (await db.auth.admin.getUserById(user.id)).data.user?.email !== owner) throw Error('Account mismatch');
  const { data: stores, error } = await db.from('shopify_connections')
    .select('id,shop_domain,shop_name,status,auth_type,access_token,client_id')
    .eq('user_id',user.id).in('status',['active','error']).order('shop_name');
  if (error || stores.some(s => !domainSchema.safeParse(s.shop_domain).success)) throw Error('Store list unavailable');
  if (mode === '--list') {
    for (const s of stores) console.log(s.shop_name,s.shop_domain,'https://admin.shopify.com/store/'+s.shop_domain.split('.')[0]+'/settings/plan');
    return;
  }
  let raw = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) {
    raw += chunk;
    if (raw.length > 1000000) throw Error('Input too long');
  }
  let entries;
  try { entries = JSON.parse(raw.replace(/^\uFEFF/,'')); } catch { throw Error('Invalid JSON'); }
  const normalized = prepare(entries,stores,todayYmd('Europe/Lisbon'));
  const results = await Promise.all(normalized.map(async ({store,details}) => {
    const name = await planName(store);
    if (name !== details.plan.name) {
      console.error('Plan not confirmed, retained previous data:',store.shop_domain);
      return null;
    }
    return {shopify_connection_id:store.id,user_id:user.id,shop_domain:store.shop_domain,
      plan:details.plan,apps:details.apps,synced_at:new Date().toISOString()};
  }));
  const rows = results.filter(Boolean);
  if (rows.length && mode === '--apply') {
    const { data, error } = await db.from('shopify_subscription_snapshots')
      .upsert(rows,{onConflict:'shopify_connection_id'}).select('shopify_connection_id,shop_domain,synced_at');
    if (error || data.length !== rows.length) throw Error('Write not confirmed: '+(error?.code ?? 'row count'));
  }
  const missing = stores.filter(s=>!rows.some(r=>r.shopify_connection_id===s.id));
  console.log(mode,rows.length,'/',stores.length,'stores,',rows.reduce((n,r)=>n+r.apps.length,0),'apps.');
  if (missing.length) {
    console.error('Unchanged:',missing.map(s=>s.shop_domain).join(', '));
    process.exitCode = 2;
  }
}
if (require.main === module) main().catch(e => {
  console.error(e instanceof z.ZodError ? 'Invalid owner' : e.message?.split('\n')[0].slice(0,120));
  process.exitCode = 1;
});
