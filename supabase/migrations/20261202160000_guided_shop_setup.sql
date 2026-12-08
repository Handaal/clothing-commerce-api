-- Resumable operational setup. All business mutations reuse the existing settings domain RPCs;
-- progress never substitutes for actual resource/permission readiness.
create table settings_private.shop_setup_progress (
  tenant_id uuid primary key references public.tenants(id) on delete restrict,
  version integer not null default 0,
  brand_id uuid, branch_id uuid, location_id uuid, warehouse_id uuid, warehouse_location_id uuid, register_id uuid,
  separate_warehouse boolean not null default false,
  stock_plan text not null default 'pending' check(stock_plan in ('pending','stocked','empty')),
  preferences_reviewed boolean not null default false,
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  foreign key(tenant_id,brand_id) references public.brands(tenant_id,id),
  foreign key(tenant_id,branch_id) references public.branches(tenant_id,id),
  foreign key(tenant_id,location_id) references public.inventory_locations(tenant_id,id),
  foreign key(tenant_id,warehouse_id) references public.warehouses(tenant_id,id),
  foreign key(tenant_id,warehouse_location_id) references public.inventory_locations(tenant_id,id),
  foreign key(tenant_id,register_id) references public.registers(tenant_id,id)
);
alter table settings_private.shop_setup_progress enable row level security;
grant create on schema settings_private to settings_writer;
alter table settings_private.shop_setup_progress owner to settings_writer;
revoke create on schema settings_private from settings_writer;
revoke all on settings_private.shop_setup_progress from public,anon,authenticated,service_role;

-- Readiness only reads credential presence/role, NEVER salts, hashes, PIN material or tokens.
grant select(tenant_id,membership_id,pos_role) on public.staff_pos_pin_credentials to settings_writer;
grant select(id,status,display_name,login_username) on public.user_identities to settings_writer;
grant select(user_identity_id,provider,unlinked_at) on public.user_identity_provider_bindings to settings_writer;
grant select on public.memberships, public.roles, public.role_permissions, public.permissions,
  public.membership_role_assignments, public.access_scopes, public.access_scope_targets,
  public.products, public.product_variants, public.variant_prices, public.inventory_balances to settings_writer;
do $b$ declare t text; begin
  foreach t in array array['staff_pos_pin_credentials','user_identities','user_identity_provider_bindings',
    'memberships','roles','role_permissions','permissions','membership_role_assignments','access_scopes',
    'access_scope_targets','products','product_variants','variant_prices','inventory_balances'] loop
    execute format('create policy shop_setup_read on public.%I for select to settings_writer using (true)',t);
  end loop;
end $b$;

-- Exact permission-coupled target semantics of PosSaleService.authorizeResources. No role-name,
-- POS UI metadata, branch-brand carriage, or one-permission-implies-another shortcut.
create function settings_private.setup_has_grant(p_tenant uuid,p_member uuid,p_key text,p_kind text,p_id uuid)
returns boolean language sql stable security definer set search_path='' as $f$
  select exists(select 1 from public.membership_role_assignments a
    join public.roles r on r.tenant_id=a.tenant_id and r.id=a.role_id and r.status='active'
    join public.role_permissions rp on rp.tenant_id=r.tenant_id and rp.role_id=r.id
    join public.permissions pe on pe.id=rp.permission_id and pe.key=p_key and pe.status='active'
    join public.access_scopes s on s.tenant_id=a.tenant_id and s.id=a.access_scope_id and s.status='active'
    where a.tenant_id=p_tenant and a.membership_id=p_member and a.unassigned_at is null
      and (s.scope_mode='tenant' or exists(select 1 from public.access_scope_targets t
        where t.tenant_id=p_tenant and t.access_scope_id=s.id and
          ((p_kind='branch' and t.branch_id=p_id) or (p_kind='inventory_location' and t.inventory_location_id=p_id)))))
$f$;

create function settings_private.shop_setup_status(p_tenant uuid) returns jsonb
language plpgsql security definer set search_path='' as $f$
declare
 p settings_private.shop_setup_progress; b public.tenants; br public.brands; branch public.branches;
 loc public.inventory_locations; wh public.warehouses; wl public.inventory_locations; rg public.registers;
 accounts jsonb; stock_count bigint; team_ready boolean; location_ready boolean; till_ready boolean;
 basics boolean; stock_ready boolean; ready boolean; completed boolean;
begin
 select * into b from public.tenants where id=p_tenant;
 if not found then raise exception using errcode='ST404',message='Business not found'; end if;
 select * into p from settings_private.shop_setup_progress where tenant_id=p_tenant;
 select * into br from public.brands where tenant_id=p_tenant and status='active'
   and id=coalesce(p.brand_id,(select id from public.brands where tenant_id=p_tenant and status='active' order by created_at,id limit 1));
 select * into branch from public.branches where tenant_id=p_tenant and status='active'
   and id=coalesce(p.branch_id,(select id from public.branches where tenant_id=p_tenant and status='active' order by created_at,id limit 1));
 select * into loc from public.inventory_locations where tenant_id=p_tenant and branch_id=branch.id and status='active'
   and id=coalesce(p.location_id,branch.default_inventory_location_id,(select id from public.inventory_locations
     where tenant_id=p_tenant and branch_id=branch.id and status='active' and is_sellable and is_fulfillment_enabled order by created_at,id limit 1));
 select * into wh from public.warehouses where tenant_id=p_tenant and id=p.warehouse_id and status='active';
 select * into wl from public.inventory_locations where tenant_id=p_tenant and warehouse_id=wh.id and id=p.warehouse_location_id and status='active';
 select * into rg from public.registers where tenant_id=p_tenant and branch_id=branch.id and status='active'
   and id=coalesce(p.register_id,(select id from public.registers where tenant_id=p_tenant and branch_id=branch.id and status='active' order by created_at,id limit 1));
 location_ready:=coalesce(loc.id is not null and loc.is_sellable and loc.is_fulfillment_enabled and loc.is_receiving_enabled
   and branch.default_inventory_location_id=loc.id and (not coalesce(p.separate_warehouse,false)
     or (wh.id is not null and wh.is_receiving_enabled and wl.id is not null and wl.is_receiving_enabled and wl.is_transfer_origin_enabled)),false);
 till_ready:=coalesce(location_ready and rg.id is not null and rg.default_inventory_location_id=loc.id,false);
 select coalesce(jsonb_agg(jsonb_build_object('membershipId',q.id,'displayName',q.display_name,'username',q.login_username,
   'role',q.pos_role,'canSignInToTill',q.issue is null,'registerIds',q.register_ids,'issue',q.issue) order by q.display_name,q.id),'[]'::jsonb)
 into accounts from (
   select m.id,coalesce(u.display_name,u.login_username,'POS account') display_name,u.login_username,c.pos_role,
     coalesce(access.ids,'[]'::jsonb) register_ids,
     case when u.status<>'active' then 'inactive_identity'
       when not exists(select 1 from public.user_identity_provider_bindings ib where ib.user_identity_id=u.id and ib.provider='pos_pin' and ib.unlinked_at is null) then 'unlinked_identity'
       when coalesce(jsonb_array_length(access.ids),0)=0 then 'no_usable_till' else null end issue
   from public.staff_pos_pin_credentials c join public.memberships m on m.tenant_id=c.tenant_id and m.id=c.membership_id
   join public.user_identities u on u.id=m.user_identity_id
   left join lateral (select jsonb_agg(r.id) ids from public.registers r
     join public.branches rb on rb.tenant_id=r.tenant_id and rb.id=r.branch_id and rb.status='active'
     join public.inventory_locations l on l.tenant_id=r.tenant_id and l.id=r.default_inventory_location_id and l.branch_id=r.branch_id
       and l.status='active' and l.is_fulfillment_enabled and l.is_sellable
     where r.tenant_id=p_tenant and r.status='active'
       and settings_private.setup_has_grant(p_tenant,m.id,'orders.create','branch',r.branch_id)
       and settings_private.setup_has_grant(p_tenant,m.id,'orders.fulfill','branch',r.branch_id)
       and settings_private.setup_has_grant(p_tenant,m.id,'orders.read','branch',r.branch_id)
       and settings_private.setup_has_grant(p_tenant,m.id,'payments.capture','branch',r.branch_id)
       and settings_private.setup_has_grant(p_tenant,m.id,'inventory.issue','inventory_location',l.id)) access on true
   where c.tenant_id=p_tenant and m.status='active'
 ) q;
 team_ready:=jsonb_array_length(accounts)>0 and not exists(select 1 from jsonb_array_elements(accounts) a where not (a->>'canSignInToTill')::boolean)
   and exists(select 1 from jsonb_array_elements(accounts) a where a->>'role'='admin' and a->'registerIds' ? rg.id::text);
 select count(*) into stock_count from public.inventory_balances ib
   join public.product_variants v on v.tenant_id=ib.tenant_id and v.id=ib.variant_id and v.status='active'
   join public.products pr on pr.tenant_id=v.tenant_id and pr.id=v.product_id and pr.status='active'
   join public.brands brand on brand.tenant_id=pr.tenant_id and brand.id=pr.brand_id and brand.status='active'
   where ib.tenant_id=p_tenant and ib.inventory_location_id=loc.id and ib.on_hand_quantity>0
   and exists(select 1 from public.variant_prices vp where vp.tenant_id=p_tenant and vp.variant_id=v.id and vp.currency=rg.selling_currency and vp.status='active');
 basics:=b.status='active' and btrim(b.display_name)<>'';
 stock_ready:=stock_count>0 or coalesce(p.stock_plan,'pending')='empty';
 ready:=coalesce(basics and br.id is not null and branch.id is not null and location_ready and till_ready and team_ready and stock_ready and p.preferences_reviewed,false);
 completed:=p.completed_at is not null and ready;
 return jsonb_build_object('version',coalesce(p.version,0),'business',settings_private.business_json(b),
   'brands',(select coalesce(jsonb_agg(settings_private.brand_json(x) order by x.created_at,x.id),'[]'::jsonb) from public.brands x where tenant_id=p_tenant and status='active'),
   'branches',(select coalesce(jsonb_agg(settings_private.branch_json(x) order by x.created_at,x.id),'[]'::jsonb) from public.branches x where tenant_id=p_tenant and status='active'),
   'warehouses',(select coalesce(jsonb_agg(settings_private.warehouse_json(x) order by x.created_at,x.id),'[]'::jsonb) from public.warehouses x where tenant_id=p_tenant and status='active'),
   'locations',(select coalesce(jsonb_agg(settings_private.location_json(x) order by x.created_at,x.id),'[]'::jsonb) from public.inventory_locations x where tenant_id=p_tenant and status='active'),
   'registers',(select coalesce(jsonb_agg(settings_private.register_json(x) order by x.created_at,x.id),'[]'::jsonb) from public.registers x where tenant_id=p_tenant and status='active'),
   'returns',settings_private.get_return_settings(p_tenant),
   'selection',jsonb_build_object('brandId',br.id,'branchId',branch.id,'locationId',loc.id,'warehouseId',wh.id,'warehouseLocationId',wl.id,'registerId',rg.id,
     'separateWarehouse',coalesce(p.separate_warehouse,false),'stockPlan',coalesce(p.stock_plan,'pending')),
   'accounts',accounts,'sellableVariantCount',stock_count,'preferencesReviewed',coalesce(p.preferences_reviewed,false),
   'steps',jsonb_build_array(jsonb_build_object('id','business','done',basics),jsonb_build_object('id','brand','done',br.id is not null),
     jsonb_build_object('id','branch','done',branch.id is not null),jsonb_build_object('id','locations','done',location_ready),
     jsonb_build_object('id','till','done',till_ready),jsonb_build_object('id','team','done',coalesce(team_ready,false)),
     jsonb_build_object('id','stock','done',stock_ready),jsonb_build_object('id','preferences','done',coalesce(p.preferences_reviewed,false)),
     jsonb_build_object('id','ready','done',coalesce(completed,false))),
   'readyToFinish',ready,'completed',coalesce(completed,false),'completedAt',p.completed_at);
end $f$;

create function settings_private.save_shop_setup_step(p_tenant uuid,p_actor uuid,p_key text,p_input jsonb) returns jsonb
language plpgsql security definer set search_path='' as $f$
declare p settings_private.shop_setup_progress; state jsonb; result jsonb; replay jsonb; intent jsonb;
  key text:='setup:'||md5(lower(btrim(p_key))); branch uuid; brand uuid; location uuid; warehouse uuid; warehouse_location uuid; till uuid; b public.tenants;
begin
 if p_actor is null or p_tenant is null or jsonb_typeof(p_input)<>'object' then raise exception using errcode='22023',message='Invalid setup command'; end if;
 perform pg_advisory_xact_lock(hashtextextended('shop-setup:'||p_tenant::text,0));
 intent:=jsonb_build_object('op','shop_setup_step','actor',p_actor,'input',p_input);
 replay:=settings_private.replay(p_tenant,p_key,intent); if replay is not null then return replay; end if;
 insert into settings_private.shop_setup_progress(tenant_id) values(p_tenant) on conflict do nothing;
 select * into p from settings_private.shop_setup_progress where tenant_id=p_tenant for update;
 if not (p_input ? 'expectedVersion') or jsonb_typeof(p_input->'expectedVersion')<>'number' then
   raise exception using errcode='22023',message='Setup revision is required'; end if;
 if (p_input->>'expectedVersion')::integer<>p.version then
   raise exception using errcode='SU409',message='Setup changed. Refresh before continuing'; end if;
 p_input:=p_input-'expectedVersion';
 state:=settings_private.shop_setup_status(p_tenant);
 branch:=(state->'selection'->>'branchId')::uuid; brand:=(state->'selection'->>'brandId')::uuid; location:=(state->'selection'->>'locationId')::uuid;
 select * into b from public.tenants where id=p_tenant and status='active';
 if not found then raise exception using errcode='ST404',message='Active business not found'; end if;
 case p_input->>'step'
 when 'business' then
   perform settings_private.only_keys(p_input,array['step','profile']);
   perform settings_private.write_business(p_tenant,p_actor,key||':business',p_input->'profile');
 when 'brand' then
   perform settings_private.only_keys(p_input,array['step','existingId','name']);
   brand:=(p_input->>'existingId')::uuid;
   if brand is null then
     result:=settings_private.write_brand(p_tenant,null,p_actor,key||':brand',jsonb_build_object('code','BR-'||substr(md5(p_key),1,12),'displayName',p_input->>'name'));
     brand:=(result->>'id')::uuid;
   elsif not exists(select 1 from public.brands where tenant_id=p_tenant and id=brand and status='active') then
     raise exception using errcode='ST404',message='Active brand not found'; end if;
   update settings_private.shop_setup_progress set brand_id=brand where tenant_id=p_tenant;
 when 'branch' then
   perform settings_private.only_keys(p_input,array['step','existingId','name','addressLine1','city','contactPhone']);
   branch:=(p_input->>'existingId')::uuid;
   if branch is null then
     result:=settings_private.write_branch(p_tenant,null,p_actor,key||':branch',jsonb_strip_nulls(jsonb_build_object('code','SHOP-'||substr(md5(p_key),1,12),
       'displayName',p_input->>'name','timezone',b.default_timezone,'countryCode',b.country_code,'addressLine1',nullif(p_input->>'addressLine1',''),
       'city',nullif(p_input->>'city',''),'contactPhone',nullif(p_input->>'contactPhone',''))));
     branch:=(result->>'id')::uuid;
   elsif not exists(select 1 from public.branches where tenant_id=p_tenant and id=branch and status='active') then
     raise exception using errcode='ST404',message='Active branch not found'; end if;
   if branch is distinct from (state->'selection'->>'branchId')::uuid then
     update settings_private.shop_setup_progress set location_id=null,register_id=null,stock_plan='pending',preferences_reviewed=false where tenant_id=p_tenant; end if;
   update settings_private.shop_setup_progress set branch_id=branch where tenant_id=p_tenant;
   if brand is not null then
     perform settings_private.set_branch_brands(p_tenant,branch,p_actor,key||':branch-brands',
       (select jsonb_agg(id) from (select brand_id id from public.branch_brands where tenant_id=p_tenant and branch_id=branch union select brand) ids));
   end if;
 when 'locations' then
   perform settings_private.only_keys(p_input,array['step','existingId','name','separateWarehouse','warehouseId','warehouseName','warehouseLocationId','warehouseStockName']);
   if branch is null then raise exception using errcode='SU409',message='Choose a branch first'; end if;
   location:=(p_input->>'existingId')::uuid;
   if location is null then
     result:=settings_private.write_inventory_location(p_tenant,null,p_actor,key||':shop-stock',jsonb_build_object('branchId',branch,
       'code','STOCK-'||substr(md5(p_key),1,12),'displayName',coalesce(p_input->>'name','Shop stock'),'locationType','stockroom',
       'isSellable',true,'isFulfillmentEnabled',true,'isReceivingEnabled',true,'isTransferOriginEnabled',true,'isTransferDestinationEnabled',true));
     location:=(result->>'id')::uuid;
   elsif not exists(select 1 from public.inventory_locations where tenant_id=p_tenant and id=location and branch_id=branch and status='active' and is_sellable and is_fulfillment_enabled and is_receiving_enabled) then
     raise exception using errcode='SU409',message='Choose a sellable, receiving stock location in this branch'; end if;
   if (p_input->>'separateWarehouse')::boolean then
     warehouse:=(p_input->>'warehouseId')::uuid;
     if warehouse is null then
       result:=settings_private.write_warehouse(p_tenant,null,p_actor,key||':warehouse',jsonb_build_object('code','WH-'||substr(md5(p_key),1,12),
         'displayName',coalesce(p_input->>'warehouseName','Main warehouse'),'timezone',b.default_timezone,'isReceivingEnabled',true,'isTransferOriginEnabled',true,'isTransferDestinationEnabled',true));
       warehouse:=(result->>'id')::uuid;
     elsif not exists(select 1 from public.warehouses where tenant_id=p_tenant and id=warehouse and status='active' and is_receiving_enabled) then
       raise exception using errcode='SU409',message='Choose an active receiving warehouse'; end if;
     warehouse_location:=(p_input->>'warehouseLocationId')::uuid;
     if warehouse_location is null then
       result:=settings_private.write_inventory_location(p_tenant,null,p_actor,key||':warehouse-stock',jsonb_build_object('warehouseId',warehouse,
         'code','WH-STOCK-'||substr(md5(p_key),1,12),'displayName',coalesce(p_input->>'warehouseStockName','Warehouse stock'),'locationType','storage',
         'isSellable',false,'isReceivingEnabled',true,'isTransferOriginEnabled',true,'isTransferDestinationEnabled',true));
       warehouse_location:=(result->>'id')::uuid;
     elsif not exists(select 1 from public.inventory_locations where tenant_id=p_tenant and id=warehouse_location and warehouse_id=warehouse and status='active' and is_receiving_enabled and is_transfer_origin_enabled) then
       raise exception using errcode='SU409',message='Warehouse stock must belong to the chosen warehouse'; end if;
   end if;
   perform settings_private.write_branch(p_tenant,branch,p_actor,key||':default-stock',jsonb_build_object('defaultInventoryLocationId',location));
   update settings_private.shop_setup_progress set stock_plan=case when location_id is distinct from location then 'pending' else stock_plan end,
     location_id=location,separate_warehouse=(p_input->>'separateWarehouse')::boolean,
     warehouse_id=warehouse,warehouse_location_id=warehouse_location where tenant_id=p_tenant;
 when 'till' then
   perform settings_private.only_keys(p_input,array['step','existingId','name']);
   if branch is null or location is null then raise exception using errcode='SU409',message='Set up shop stock first'; end if;
   till:=(p_input->>'existingId')::uuid;
   if till is null then
     result:=settings_private.write_register(p_tenant,null,p_actor,key||':till',jsonb_build_object('branchId',branch,'code','TILL-'||substr(md5(p_key),1,12),
       'displayName',p_input->>'name','defaultInventoryLocationId',location,'sellingCurrency',b.default_currency,'status','active'));
     till:=(result->>'id')::uuid;
   elsif not exists(select 1 from public.registers where tenant_id=p_tenant and id=till and branch_id=branch and default_inventory_location_id=location and status='active') then
     raise exception using errcode='SU409',message='Choose an active till using this branch and stock location'; end if;
   update settings_private.shop_setup_progress set register_id=till where tenant_id=p_tenant;
 when 'stock' then
   perform settings_private.only_keys(p_input,array['step','plan']);
   if p_input->>'plan' not in ('stocked','empty') or p_input->>'plan' is null then raise exception using errcode='22023',message='Choose an opening stock plan'; end if;
   if p_input->>'plan'='stocked' and (state->>'sellableVariantCount')::bigint=0 then raise exception using errcode='SU409',message='Add priced stock in the shop first'; end if;
   update settings_private.shop_setup_progress set stock_plan=p_input->>'plan' where tenant_id=p_tenant;
 when 'preferences' then
   perform settings_private.only_keys(p_input,array['step','receiptFooter','returnsEnabled','returnWindowDays','manualRefundsEnabled','lowStockThreshold']);
   if branch is null then raise exception using errcode='SU409',message='Choose a branch first'; end if;
   perform settings_private.write_business(p_tenant,p_actor,key||':stock-alerts',jsonb_build_object('lowStockThreshold',p_input->'lowStockThreshold'));
   perform settings_private.write_branch(p_tenant,branch,p_actor,key||':receipt',jsonb_build_object('receiptFooter',nullif(p_input->>'receiptFooter','')));
   perform settings_private.write_return_settings(p_tenant,p_actor,key||':returns',jsonb_build_object('enabled',p_input->'returnsEnabled','windowDays',p_input->'returnWindowDays','manualRefundsEnabled',p_input->'manualRefundsEnabled'));
   update settings_private.shop_setup_progress set preferences_reviewed=true where tenant_id=p_tenant;
 else raise exception using errcode='22023',message='Unknown setup step';
 end case;
 update settings_private.shop_setup_progress set version=version+1,updated_at=clock_timestamp() where tenant_id=p_tenant;
 return settings_private.record(p_tenant,p_key,intent,jsonb_build_object('saved',true));
end $f$;

create function settings_private.complete_shop_setup(p_tenant uuid,p_actor uuid,p_key text) returns jsonb
language plpgsql security definer set search_path='' as $f$
declare state jsonb; replay jsonb; intent jsonb:=jsonb_build_object('op','complete_shop_setup','actor',p_actor);
begin
 if p_tenant is null or p_actor is null then raise exception using errcode='22023',message='Invalid setup completion'; end if;
 perform pg_advisory_xact_lock(hashtextextended('shop-setup:'||p_tenant::text,0));
 replay:=settings_private.replay(p_tenant,p_key,intent); if replay is not null then return replay; end if;
 state:=settings_private.shop_setup_status(p_tenant);
 if not (state->>'readyToFinish')::boolean then raise exception using errcode='SU409',message='Finish the required shop setup steps first'; end if;
 update settings_private.shop_setup_progress set version=version+1,completed_at=clock_timestamp(),updated_at=clock_timestamp() where tenant_id=p_tenant;
 update public.tenants set onboarding_state='completed',updated_at=clock_timestamp() where id=p_tenant;
 return settings_private.record(p_tenant,p_key,intent,jsonb_build_object('saved',true));
end $f$;

grant create on schema settings_private to settings_writer;
alter function settings_private.setup_has_grant(uuid,uuid,text,text,uuid) owner to settings_writer;
alter function settings_private.shop_setup_status(uuid) owner to settings_writer;
alter function settings_private.save_shop_setup_step(uuid,uuid,text,jsonb) owner to settings_writer;
alter function settings_private.complete_shop_setup(uuid,uuid,text) owner to settings_writer;
revoke create on schema settings_private from settings_writer;
revoke all on function settings_private.setup_has_grant(uuid,uuid,text,text,uuid),settings_private.shop_setup_status(uuid),
  settings_private.save_shop_setup_step(uuid,uuid,text,jsonb),settings_private.complete_shop_setup(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function settings_private.shop_setup_status(uuid),settings_private.save_shop_setup_step(uuid,uuid,text,jsonb),settings_private.complete_shop_setup(uuid,uuid,text) to service_role;
