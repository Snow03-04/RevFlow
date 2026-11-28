-- A tiny history on the existing order survives imports from both the web app
-- and the separately deployed worker. No extra rows, requests, timers or grants.
create or replace function public.preserve_globe_payment_history()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  previous jsonb := coalesce(old.raw->'globe', '{}'::jsonb);
  incoming jsonb := coalesce(new.raw->'globe', '{}'::jsonb);
  history jsonb;
  events jsonb;
  paid jsonb;
  latest bigint;
  origin_at numeric;
begin
  if previous = '{}'::jsonb and incoming = '{}'::jsonb then return new; end if;
  select coalesce(jsonb_agg(event order by (event->>1)::bigint, event->>0), '[]'::jsonb)
    into events
    from (select distinct on (value->>0) value as event from jsonb_array_elements(
      case when jsonb_typeof(previous->'events') = 'array' then previous->'events' else '[]'::jsonb end ||
      case when jsonb_typeof(incoming->'events') = 'array' then incoming->'events' else '[]'::jsonb end
    ) where jsonb_typeof(value) = 'array' and jsonb_array_length(value) = 2
      and jsonb_typeof(value->0) = 'string' and (value->>1) ~ '^[0-9]{1,15}$'
      order by value->>0, (value->>1)::bigint) deduped;
  paid := case when coalesce((incoming->'paid'->>'at')::numeric, 0) >= coalesce((previous->'paid'->>'at')::numeric, 0)
    then coalesce(incoming->'paid', previous->'paid') else previous->'paid' end;
  history := jsonb_build_object('events', events);
  origin_at := least((previous->>'originAt')::numeric, (incoming->>'originAt')::numeric);
  if origin_at is not null then history := history || jsonb_build_object('originAt', origin_at); end if;
  if paid is not null then history := history || jsonb_build_object('paid', paid); end if;
  select max((value->>1)::bigint) into latest from jsonb_array_elements(events);
  if latest is not null then history := history || jsonb_build_object('last',
    to_char(to_timestamp(latest / 1000.0) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')); end if;
  new.raw := coalesce(new.raw, '{}'::jsonb) || jsonb_build_object('globe', history);
  return new;
end;
$$;
revoke all on function public.preserve_globe_payment_history() from public;
create trigger preserve_globe_payment_history before update of raw on public.orders
for each row execute function public.preserve_globe_payment_history();

-- Find an upsell paid after midnight without scanning all old orders.
create index orders_globe_last_payment on public.orders (user_id, ((raw->'globe'->>'last')))
where raw->'globe'->>'last' is not null;
