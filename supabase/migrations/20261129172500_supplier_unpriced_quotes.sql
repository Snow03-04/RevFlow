-- An explicit "out of stock" quote has no monetary amount. Keep its provenance
-- so every COGS consumer uses the 30% fallback without inventing a zero invoice.
alter table public.order_supplier_costs alter column cost drop not null;
comment on column public.order_supplier_costs.cost is
  'Original supplier amount; NULL means explicitly out of stock and uses a 30% sales estimate.';
