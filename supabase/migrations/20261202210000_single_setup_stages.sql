-- ADR-045: shorter guided setup shared by the POS and Admin Mobile. Business -> shop -> tills -> team -> review.
-- Stock is no longer part of setup, one shop can have many tills, and finishing is permanent.
alter table settings_private.shop_setup_progress add column team_reviewed boolean not null default false;
alter table settings_private.shop_setup_progress drop column stock_plan;

-- Businesses that were already trading before guided setup existed have nothing left to set up.
insert into settings_private.shop_setup_progress(tenant_id,brand_id,preferences_reviewed,team_reviewed,completed_at)
  select t.id,(select b.id from public.brands b where b.tenant_id=t.id and b.status='active' order by b.created_at,b.id limit 1),
    true,true,now()
  from public.tenants t where t.status='active'
    and exists(select 1 from public.registers r where r.tenant_id=t.id and r.status='active')
  on conflict (tenant_id) do nothing;

-- What an app should show before anybody is signed in. Reveals nothing about the business.
create function settings_private.installation_phase() returns text
language sql stable security definer set search_path='' as $f$
  select case when not exists(select 1 from public.tenants) then 'new'
    when exists(select 1 from settings_private.shop_setup_progress where completed_at is not null) then 'completed'
    else 'in_progress' end
$f$;

create or replace function settings_private.shop_setup_status(p_tenant uuid) returns jsonb
language plpgsql security definer set search_path='' as $f$
declare
 p settings_private.shop_setup_progress; b public.tenants; br public.brands; branch public.branches;
 loc public.inventory_locations; wh public.warehouses; wl public.inventory_locations;
 accounts jsonb; tills jsonb; team_ready boolean; shop_ready boolean; tills_ready boolean; ready boolean;
begin
 select * into b from public.tenants where id=p_tenant;
 if not found then raise exception using errcode='ST404',message='Business not found'; end if;
 select * into p from settings_private.shop_setup_progress where tenant_id=p_tenant;
 select * into br from public.brands where tenant_id=p_tenant and status='active'
   and id=coalesce(p.brand_id,(select id from public.brands where tenant_id=p_tenant and status='active' order by created_at,id limit 1));
 select * into branch from public.branches where tenant_id=p_tenant and status='active'
   and id=coalesce(p.branch_id,(select id from public.branches where tenant_id=p_tenant and status='active' order by created_at,id limit 1));
 select * into loc from public.inventory_locations where tenant_id=p_tenant and branch_id=branch.id and status='active'
   and id=coalesce(p.location_id,branch.default_inventory_location_id);
 select * into wh from public.warehouses where tenant_id=p_tenant and id=p.warehouse_id and status='active';
 select * into wl from public.inventory_locations where tenant_id=p_tenant and warehouse_id=wh.id and id=p.warehouse_location_id and status='active';
 shop_ready:=coalesce(br.id is not null and branch.id is not null and loc.id is not null and loc.is_sellable and loc.is_fulfillment_enabled
   and loc.is_receiving_enabled and branch.default_inventory_location_id=loc.id and (not coalesce(p.separate_warehouse,false)
     or (wh.id is not null and wh.is_receiving_enabled and wl.id is not null and wl.is_receiving_enabled and wl.is_transfer_origin_enabled)),false);
 -- The setup's tills: every active register of the shop that sells from its stock.
 select coalesce(jsonb_agg(settings_private.register_json(r) order by r.code,r.id),'[]'::jsonb) into tills
   from public.registers r where r.tenant_id=p_tenant and r.branch_id=branch.id and r.status='active' and r.default_inventory_location_id=loc.id;
 tills_ready:=shop_ready and jsonb_array_length(tills)>0 and coalesce(p.preferences_reviewed,false);
 select coalesce(jsonb_agg(jsonb_build_object('membershipId',q.id,'displayName',q.display_name,'username',q.login_username,
   'role',q.pos_role,'isOwner',q.is_owner,'canSignInToTill',q.issue is null,'registerIds',q.register_ids,'issue',q.issue)
   order by q.is_owner desc,q.display_name,q.id),'[]'::jsonb)
 into accounts from (
   select m.id,coalesce(u.display_name,u.login_username,'POS account') display_name,u.login_username,c.pos_role,
     exists(select 1 from public.membership_role_assignments ra join public.roles ro on ro.tenant_id=ra.tenant_id and ro.id=ra.role_id
       where ra.tenant_id=p_tenant and ra.membership_id=m.id and ra.unassigned_at is null and ro.normalized_name='owner' and ro.is_protected) is_owner,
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
 team_ready:=coalesce(tills_ready and jsonb_array_length(accounts)>0
   and not exists(select 1 from jsonb_array_elements(accounts) a where not (a->>'canSignInToTill')::boolean)
   and exists(select 1 from jsonb_array_elements(accounts) a where a->>'role'='admin' and a->'registerIds' ? (tills->0->>'id')),false);
 ready:=coalesce(b.status='active' and team_ready and p.team_reviewed,false);
 return jsonb_build_object('version',coalesce(p.version,0),'business',settings_private.business_json(b),
   'brand',case when br.id is null then null else settings_private.brand_json(br) end,
   'shop',case when branch.id is null then null else settings_private.branch_json(branch) end,
   'shopStock',case when loc.id is null then null else settings_private.location_json(loc) end,
   'warehouse',case when wh.id is null or not p.separate_warehouse then null else settings_private.warehouse_json(wh) end,
   'tills',tills,'returns',settings_private.get_return_settings(p_tenant),'accounts',accounts,
   'steps',jsonb_build_array(jsonb_build_object('id','business','done',b.status='active'),
     jsonb_build_object('id','shop','done',shop_ready),jsonb_build_object('id','tills','done',tills_ready),
     jsonb_build_object('id','team','done',team_ready and coalesce(p.team_reviewed,false)),
     jsonb_build_object('id','review','done',p.completed_at is not null)),
   'teamReady',team_ready,'readyToFinish',ready,
   -- Setup happens once. Later changes belong to Settings and never send anybody back here.
   'completed',p.completed_at is not null,'completedAt',p.completed_at);
end $f$;

create or replace function settings_private.save_shop_setup_step(p_tenant uuid,p_actor uuid,p_key text,p_input jsonb) returns jsonb
language plpgsql security definer set search_path='' as $f$
declare p settings_private.shop_setup_progress; state jsonb; replay jsonb; intent jsonb;
  key text:='setup:'||md5(lower(btrim(p_key))); branch uuid; brand uuid; location uuid; warehouse uuid; wh_location uuid; till uuid;
  b public.tenants; item jsonb; n integer:=0; kept uuid[]:='{}'; address jsonb;
begin
 if p_actor is null or p_tenant is null or jsonb_typeof(p_input)<>'object' then
   raise exception using errcode='22023',message='Invalid setup command'; end if;
 perform pg_advisory_xact_lock(hashtextextended('shop-setup:'||p_tenant::text,0));
 intent:=jsonb_build_object('op','shop_setup_step','actor',p_actor,'input',p_input);
 replay:=settings_private.replay(p_tenant,p_key,intent); if replay is not null then return replay; end if;
 insert into settings_private.shop_setup_progress(tenant_id) values(p_tenant) on conflict do nothing;
 select * into p from settings_private.shop_setup_progress where tenant_id=p_tenant for update;
 if p.completed_at is not null then raise exception using errcode='SU410',message='Setup is already finished'; end if;
 if not (p_input ? 'expectedVersion') or jsonb_typeof(p_input->'expectedVersion')<>'number' then
   raise exception using errcode='22023',message='Setup revision is required'; end if;
 if (p_input->>'expectedVersion')::integer<>p.version then
   raise exception using errcode='SU409',message='Setup changed. Refresh before continuing'; end if;
 p_input:=p_input-'expectedVersion';
 state:=settings_private.shop_setup_status(p_tenant);
 brand:=(state->'brand'->>'id')::uuid; branch:=(state->'shop'->>'id')::uuid; location:=(state->'shopStock'->>'id')::uuid;
 select * into b from public.tenants where id=p_tenant and status='active';
 if not found then raise exception using errcode='ST404',message='Active business not found'; end if;
 case p_input->>'step'
 when 'business' then
   perform settings_private.only_keys(p_input,array['step','profile']);
   perform settings_private.write_business(p_tenant,p_actor,key||':business',p_input->'profile');
 when 'shop' then
   -- One form, one transaction: brand, shop, its stock and the optional warehouse. Saving again edits them.
   perform settings_private.only_keys(p_input,array['step','brandName','shopName','addressLine1','city','contactPhone',
     'stockName','warehouseName','warehouseStockName']);
   if brand is null then
     brand:=(settings_private.write_brand(p_tenant,null,p_actor,key||':brand',jsonb_build_object(
       'code','BR-'||substr(md5(p_key),1,12),'displayName',p_input->>'brandName'))->>'id')::uuid;
   else
     perform settings_private.write_brand(p_tenant,brand,p_actor,key||':brand',jsonb_build_object('displayName',p_input->>'brandName'));
   end if;
   address:=jsonb_build_object('displayName',p_input->>'shopName','addressLine1',nullif(p_input->>'addressLine1',''),
     'city',nullif(p_input->>'city',''),'contactPhone',nullif(p_input->>'contactPhone',''));
   if branch is null then
     branch:=(settings_private.write_branch(p_tenant,null,p_actor,key||':branch',address||jsonb_build_object(
       'code','SHOP-'||substr(md5(p_key),1,12),'timezone',b.default_timezone,'countryCode',b.country_code))->>'id')::uuid;
   else
     perform settings_private.write_branch(p_tenant,branch,p_actor,key||':branch',address);
   end if;
   perform settings_private.set_branch_brands(p_tenant,branch,p_actor,key||':branch-brands',
     (select jsonb_agg(id) from (select brand_id id from public.branch_brands where tenant_id=p_tenant and branch_id=branch union select brand) ids));
   if location is null then
     location:=(settings_private.write_inventory_location(p_tenant,null,p_actor,key||':shop-stock',jsonb_build_object('branchId',branch,
       'code','STOCK-'||substr(md5(p_key),1,12),'displayName',p_input->>'stockName','locationType','stockroom','isSellable',true,
       'isFulfillmentEnabled',true,'isReceivingEnabled',true,'isTransferOriginEnabled',true,'isTransferDestinationEnabled',true))->>'id')::uuid;
     perform settings_private.write_branch(p_tenant,branch,p_actor,key||':default-stock',jsonb_build_object('defaultInventoryLocationId',location));
   end if;
   warehouse:=p.warehouse_id; wh_location:=p.warehouse_location_id;
   if p_input ? 'warehouseName' then
     if warehouse is null then
       warehouse:=(settings_private.write_warehouse(p_tenant,null,p_actor,key||':warehouse',jsonb_build_object(
         'code','WH-'||substr(md5(p_key),1,12),'displayName',p_input->>'warehouseName','timezone',b.default_timezone,
         'isReceivingEnabled',true,'isTransferOriginEnabled',true,'isTransferDestinationEnabled',true))->>'id')::uuid;
       wh_location:=(settings_private.write_inventory_location(p_tenant,null,p_actor,key||':warehouse-stock',jsonb_build_object(
         'warehouseId',warehouse,'code','WH-STOCK-'||substr(md5(p_key),1,12),
         'displayName',coalesce(p_input->>'warehouseStockName',p_input->>'warehouseName'),'locationType','storage',
         'isSellable',false,'isReceivingEnabled',true,'isTransferOriginEnabled',true,'isTransferDestinationEnabled',true))->>'id')::uuid;
     else
       perform settings_private.write_warehouse(p_tenant,warehouse,p_actor,key||':warehouse',
         jsonb_build_object('displayName',p_input->>'warehouseName','status','active'));
       perform settings_private.write_inventory_location(p_tenant,wh_location,p_actor,key||':warehouse-stock',jsonb_build_object('status','active'));
     end if;
   elsif warehouse is not null then
     -- Changed their mind: keep the records but take them out of use. Ticking it again brings them back.
     perform settings_private.write_inventory_location(p_tenant,wh_location,p_actor,key||':warehouse-stock',jsonb_build_object('status','inactive'));
     perform settings_private.write_warehouse(p_tenant,warehouse,p_actor,key||':warehouse',jsonb_build_object('status','inactive'));
   end if;
   update settings_private.shop_setup_progress set brand_id=brand,branch_id=branch,location_id=location,
     separate_warehouse=p_input ? 'warehouseName',warehouse_id=warehouse,warehouse_location_id=wh_location where tenant_id=p_tenant;
 when 'tills' then
   perform settings_private.only_keys(p_input,array['step','tills','receiptFooter','returnsEnabled','returnWindowDays',
     'manualRefundsEnabled','lowStockThreshold']);
   if branch is null or location is null then raise exception using errcode='SU409',message='Set up the shop first'; end if;
   if jsonb_typeof(p_input->'tills')<>'array' then raise exception using errcode='22023',message='Add at least one till'; end if;
   if jsonb_array_length(p_input->'tills') not between 1 and 20 then
     raise exception using errcode='22023',message='Add at least one till'; end if;
   for item in select value from jsonb_array_elements(p_input->'tills') loop
     n:=n+1; till:=(item->>'id')::uuid;
     if till is null then
       -- The padded number in the code keeps the owner's order when the tills are listed.
       till:=(settings_private.write_register(p_tenant,null,p_actor,key||':till-'||n,jsonb_build_object('branchId',branch,
         'code','TILL-'||lpad((p.version*20+n)::text,6,'0')||'-'||substr(md5(p_key),1,6),'displayName',item->>'name',
         'defaultInventoryLocationId',location,'sellingCurrency',b.default_currency,'status','active'))->>'id')::uuid;
     elsif exists(select 1 from jsonb_array_elements(state->'tills') x where x->>'id'=till::text) then
       perform settings_private.write_register(p_tenant,till,p_actor,key||':till-'||n,jsonb_build_object('displayName',item->>'name'));
     else raise exception using errcode='ST404',message='Till not found'; end if;
     kept:=kept||till;
   end loop;
   for till in select (x->>'id')::uuid from jsonb_array_elements(state->'tills') x where not ((x->>'id')::uuid=any(kept)) loop
     perform settings_private.write_register(p_tenant,till,p_actor,key||':remove-'||till,jsonb_build_object('status','inactive'));
   end loop;
   perform settings_private.write_business(p_tenant,p_actor,key||':stock-alerts',jsonb_build_object('lowStockThreshold',p_input->'lowStockThreshold'));
   perform settings_private.write_branch(p_tenant,branch,p_actor,key||':receipt',jsonb_build_object('receiptFooter',nullif(p_input->>'receiptFooter','')));
   perform settings_private.write_return_settings(p_tenant,p_actor,key||':returns',jsonb_build_object('enabled',p_input->'returnsEnabled',
     'windowDays',p_input->'returnWindowDays','manualRefundsEnabled',p_input->'manualRefundsEnabled'));
   update settings_private.shop_setup_progress set register_id=kept[1],preferences_reviewed=true where tenant_id=p_tenant;
 when 'team' then
   perform settings_private.only_keys(p_input,array['step']);
   if not (state->>'teamReady')::boolean then raise exception using errcode='SU409',message='Every account needs a till it can use'; end if;
   update settings_private.shop_setup_progress set team_reviewed=true where tenant_id=p_tenant;
 else raise exception using errcode='22023',message='Unknown setup step';
 end case;
 update settings_private.shop_setup_progress set version=version+1,updated_at=clock_timestamp() where tenant_id=p_tenant;
 return settings_private.record(p_tenant,p_key,intent,jsonb_build_object('saved',true));
end $f$;

create or replace function settings_private.complete_shop_setup(p_tenant uuid,p_actor uuid,p_key text) returns jsonb
language plpgsql security definer set search_path='' as $f$
declare state jsonb; replay jsonb; intent jsonb:=jsonb_build_object('op','complete_shop_setup','actor',p_actor);
begin
 if p_tenant is null or p_actor is null then raise exception using errcode='22023',message='Invalid setup completion'; end if;
 perform pg_advisory_xact_lock(hashtextextended('shop-setup:'||p_tenant::text,0));
 replay:=settings_private.replay(p_tenant,p_key,intent); if replay is not null then return replay; end if;
 state:=settings_private.shop_setup_status(p_tenant);
 if not (state->>'completed')::boolean then
   if not (state->>'readyToFinish')::boolean then
     raise exception using errcode='SU409',message='Finish the required shop setup steps first'; end if;
   update settings_private.shop_setup_progress set version=version+1,completed_at=clock_timestamp(),updated_at=clock_timestamp()
     where tenant_id=p_tenant;
   update public.tenants set onboarding_state='completed',updated_at=clock_timestamp() where id=p_tenant;
 end if;
 return settings_private.record(p_tenant,p_key,intent,jsonb_build_object('saved',true));
end $f$;

grant create on schema settings_private to settings_writer;
alter function settings_private.installation_phase() owner to settings_writer;
alter function settings_private.shop_setup_status(uuid) owner to settings_writer;
alter function settings_private.save_shop_setup_step(uuid,uuid,text,jsonb) owner to settings_writer;
alter function settings_private.complete_shop_setup(uuid,uuid,text) owner to settings_writer;
revoke create on schema settings_private from settings_writer;
revoke all on function settings_private.installation_phase() from public,anon,authenticated;
grant execute on function settings_private.installation_phase() to service_role;
