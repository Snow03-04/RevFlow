begin;

-- One complete reading per connection. Never join two billing accounts by store name.
create table public.shopify_subscription_snapshots (
  shopify_connection_id uuid primary key references public.shopify_connections(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  shop_domain text not null check (shop_domain ~ '^[a-z0-9][a-z0-9-]*\.myshopify\.com$'),
  plan jsonb not null check (jsonb_typeof(plan) = 'object' and plan ? 'name' and plan ? 'price'),
  apps jsonb not null check (jsonb_typeof(apps) = 'array' and jsonb_array_length(apps) <= 250),
  synced_at timestamptz not null default now()
);
create index shopify_subscription_snapshots_user_idx on public.shopify_subscription_snapshots(user_id);
alter table public.shopify_subscription_snapshots enable row level security;
revoke all on public.shopify_subscription_snapshots from public, anon, authenticated, service_role;
grant select on public.shopify_subscription_snapshots to authenticated;
grant select, insert, update on public.shopify_subscription_snapshots to service_role;
create policy read_own_shopify_subscriptions on public.shopify_subscription_snapshots
for select to authenticated using (
  user_id = (select auth.uid()) and exists (
    select 1 from public.shopify_connections shop
    where shop.id = shopify_subscription_snapshots.shopify_connection_id
      and shop.user_id = (select auth.uid())
      and shop.shop_domain = shopify_subscription_snapshots.shop_domain
      and shop.status in ('active', 'error')
  )
);
commit;
