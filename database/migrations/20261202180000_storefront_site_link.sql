-- The website learns which shop it serves from the database instead of hand-copied tenant/brand IDs.
-- The FIRST business to complete guided shop setup is linked, once. Later businesses never replace it;
-- the linked business finishing setup again only refreshes its own home brand.
create table settings_private.storefront_site (
  singleton boolean primary key default true check (singleton),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  brand_id uuid not null,
  linked_at timestamptz not null default now(),
  foreign key (tenant_id, brand_id) references public.brands(tenant_id, id)
);
alter table settings_private.storefront_site enable row level security;

create function settings_private.link_storefront_site() returns trigger
language plpgsql security definer set search_path='' as $f$
begin
  insert into settings_private.storefront_site as site (tenant_id,brand_id)
    values (new.tenant_id,new.brand_id)
    on conflict (singleton) do update set brand_id=excluded.brand_id
    where site.tenant_id=excluded.tenant_id;
  return null;
end $f$;
create trigger link_storefront_site after update of completed_at on settings_private.shop_setup_progress
  for each row when (new.completed_at is not null and new.brand_id is not null
    and new.completed_at is distinct from old.completed_at)
  execute function settings_private.link_storefront_site();

create function settings_private.storefront_site_context() returns jsonb
language sql stable security definer set search_path='' as $f$
  select jsonb_build_object('tenantId',s.tenant_id,'brandId',s.brand_id)
    from settings_private.storefront_site s
    join public.tenants t on t.id=s.tenant_id and t.status='active'
    join public.brands b on b.tenant_id=s.tenant_id and b.id=s.brand_id and b.status='active'
$f$;

-- Adopt an existing installation only when the answer is unambiguous.
insert into settings_private.storefront_site(tenant_id,brand_id)
  select tenant_id,brand_id from settings_private.shop_setup_progress
  where completed_at is not null and brand_id is not null
    and (select count(*) from settings_private.shop_setup_progress where completed_at is not null)=1;

grant create on schema settings_private to settings_writer;
alter table settings_private.storefront_site owner to settings_writer;
alter function settings_private.link_storefront_site() owner to settings_writer;
alter function settings_private.storefront_site_context() owner to settings_writer;
revoke create on schema settings_private from settings_writer;
revoke all on settings_private.storefront_site from public,anon,authenticated,service_role;
revoke all on function settings_private.link_storefront_site(),settings_private.storefront_site_context()
  from public,anon,authenticated,service_role;
grant execute on function settings_private.storefront_site_context() to service_role;
comment on table settings_private.storefront_site is
  'The one business the website serves. Set by the first completed shop setup; never taken over by another tenant.';
