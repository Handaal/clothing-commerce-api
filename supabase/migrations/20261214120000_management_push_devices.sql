-- New-order phone alerts for Admin Mobile (SDK 0.76).
--
-- An owner's or manager's phone registers its Expo push token after sign-in (and removes it on sign
-- out). When a website order is placed, the API asks the database once for the phones to alert; the
-- alert table makes that claim single-use per order, so a retried checkout never alerts twice.
-- Only phones whose member could read orders when they registered are stored (checked by the API),
-- and only members who are still active are alerted.
-- Deny-by-default: only the security-definer functions below touch these tables.

create table public.management_push_devices (
  token text primary key,
  tenant_id uuid not null,
  membership_id uuid not null,
  platform text not null,
  locale text not null default 'en',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint management_push_devices_tenant_fk
    foreign key (tenant_id) references public.tenants (id) on delete cascade,
  constraint management_push_devices_membership_fk
    foreign key (membership_id) references public.memberships (id) on delete cascade,
  constraint management_push_devices_token_shape
    check (token ~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{8,190}\]$'),
  constraint management_push_devices_platform check (platform in ('ios', 'android')),
  constraint management_push_devices_locale check (locale in ('en', 'ar'))
);
create index management_push_devices_tenant_idx on public.management_push_devices (tenant_id);

create table public.order_push_alerts (
  tenant_id uuid not null,
  order_reference text not null,
  alerted_at timestamptz not null default now(),
  constraint order_push_alerts_pk primary key (tenant_id, order_reference),
  constraint order_push_alerts_tenant_fk
    foreign key (tenant_id) references public.tenants (id) on delete cascade
);

alter table public.management_push_devices enable row level security;
alter table public.order_push_alerts enable row level security;
revoke all on table public.management_push_devices from public, anon, authenticated;
revoke all on table public.order_push_alerts from public, anon, authenticated;
do $block$
begin
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    execute 'revoke all on table public.management_push_devices from service_role';
    execute 'revoke all on table public.order_push_alerts from service_role';
  end if;
end;
$block$;

comment on table public.management_push_devices is
  'Admin Mobile phones that get new-order alerts. Written only by online_private.register_push_device.';
comment on table public.order_push_alerts is
  'One row per website order already alerted (single-use claim by online_private.claim_order_push_alert).';

-- Register (or move) this phone to the signed-in member. A token is one phone, so it follows whoever
-- signed in on it last.
create function online_private.register_push_device(
  p_tenant uuid,
  p_membership uuid,
  p_token text,
  p_platform text,
  p_locale text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if not exists (
    select 1 from public.memberships
    where id = p_membership and tenant_id = p_tenant and status = 'active'
  ) then
    raise exception using errcode = 'PD404', message = 'membership not found';
  end if;
  insert into public.management_push_devices (token, tenant_id, membership_id, platform, locale)
  values (p_token, p_tenant, p_membership, p_platform, coalesce(p_locale, 'en'))
  on conflict (token) do update
    set tenant_id = excluded.tenant_id,
        membership_id = excluded.membership_id,
        platform = excluded.platform,
        locale = excluded.locale,
        updated_at = now();
  return true;
end;
$function$;

-- Stop alerting this phone (sign out, alerts turned off, or the member lost order access).
create function online_private.unregister_push_device(p_tenant uuid, p_membership uuid, p_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_rows integer;
begin
  delete from public.management_push_devices
  where token = p_token and tenant_id = p_tenant and membership_id = p_membership;
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end;
$function$;

-- Claim the alert for one new website order. Returns the phones to alert, or an empty list when the
-- order was already alerted (a retried checkout) or no phone is registered.
create function online_private.claim_order_push_alert(p_tenant uuid, p_reference text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_rows integer;
begin
  insert into public.order_push_alerts (tenant_id, order_reference)
  values (p_tenant, p_reference)
  on conflict do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object('token', d.token, 'locale', d.locale) order by d.token)
    from public.management_push_devices d
    join public.memberships m on m.id = d.membership_id and m.status = 'active'
    where d.tenant_id = p_tenant
  ), '[]'::jsonb);
end;
$function$;

-- Expo said the phone no longer exists (app removed): forget the token.
create function online_private.forget_push_tokens(p_tokens text[])
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_rows integer;
begin
  delete from public.management_push_devices where token = any (p_tokens);
  get diagnostics v_rows = row_count;
  return v_rows;
end;
$function$;

revoke all on function online_private.register_push_device(uuid, uuid, text, text, text) from public;
revoke all on function online_private.unregister_push_device(uuid, uuid, text) from public;
revoke all on function online_private.claim_order_push_alert(uuid, text) from public;
revoke all on function online_private.forget_push_tokens(text[]) from public;
do $block$
begin
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    execute 'grant execute on function online_private.register_push_device(uuid, uuid, text, text, text) to service_role';
    execute 'grant execute on function online_private.unregister_push_device(uuid, uuid, text) to service_role';
    execute 'grant execute on function online_private.claim_order_push_alert(uuid, text) to service_role';
    execute 'grant execute on function online_private.forget_push_tokens(text[]) to service_role';
  end if;
end;
$block$;
