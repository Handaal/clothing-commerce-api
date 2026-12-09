create function pg_temp.ok(v boolean,label text) returns void language plpgsql as $$begin if v is distinct from true then raise exception 'FAILED: %',label; end if; end $$;
create function pg_temp.raises(q text,expected text) returns void language plpgsql as $$begin
 begin execute q; exception when others then if sqlstate=expected then return; end if; raise exception 'Expected %, got %: %',expected,sqlstate,sqlerrm; end;
 raise exception 'Expected %',expected; end $$;
create function pg_temp.save(t uuid,a uuid,k text,body jsonb) returns jsonb language sql as $$
 select settings_private.save_shop_setup_step(t,a,k,body||jsonb_build_object('expectedVersion',(settings_private.shop_setup_status(t)->>'version')::int)) $$;
create function pg_temp.done(t uuid,step text) returns boolean language sql as $$
 select (s->>'done')::boolean from jsonb_array_elements(settings_private.shop_setup_status(t)->'steps') s where s->>'id'=step $$;

select pg_temp.ok(settings_private.installation_phase()='new','an empty installation asks for setup');
create temp table shop as select (x->>'tenantId')::uuid t, null::uuid a from
 (select settings_private.create_installation('business-key','{"businessName":"Guided shop","ownerName":"Owner","username":"owner","currency":"EGP","timezone":"Africa/Cairo","locale":"en","countryCode":"EG"}',
   'test-owner-subject-1','{"salt":"c2FsdA==","hash":"aGFzaA==","n":2,"r":1,"p":1,"keyLength":32}','{"salt":"c2FsdA==","hash":"aGFzaA==","n":2,"r":1,"p":1,"keyLength":32}') x) q;
update shop set a=(select id from public.memberships where tenant_id=t);
select pg_temp.ok(settings_private.installation_phase()='in_progress','setup continues on either app');
select pg_temp.ok(pg_temp.done(t,'business') and not pg_temp.done(t,'shop') and not pg_temp.done(t,'team'),'only business is done') from shop;
select pg_temp.raises(format('select settings_private.complete_shop_setup(%L,%L,%L)',t,a,'too-early'),'SU409') from shop;
select pg_temp.raises(format('select pg_temp.save(%L,%L,%L,%L::jsonb)',t,a,'tills-early','{"step":"tills","tills":[{"name":"Till 1"}],"receiptFooter":"","returnsEnabled":true,"returnWindowDays":14,"manualRefundsEnabled":false,"lowStockThreshold":5}'),'SU409') from shop;

-- Shop: one transaction, exact replay, stale revisions rejected, saving again edits instead of duplicating.
select pg_temp.save(t,a,'shop-key','{"step":"shop","brandName":"Zee","shopName":"First shop","addressLine1":"Street","city":"Cairo","stockName":"Shop stock","warehouseName":"Warehouse","warehouseStockName":"Warehouse stock"}') from shop;
select settings_private.save_shop_setup_step(t,a,'shop-key','{"step":"shop","brandName":"Zee","shopName":"First shop","addressLine1":"Street","city":"Cairo","stockName":"Shop stock","warehouseName":"Warehouse","warehouseStockName":"Warehouse stock","expectedVersion":0}') from shop;
select pg_temp.raises(format('select settings_private.save_shop_setup_step(%L,%L,%L,%L::jsonb)',t,a,'stale-key','{"step":"shop","brandName":"Zee","shopName":"Other device","stockName":"Shop stock","expectedVersion":0}'),'SU409') from shop;
select pg_temp.ok(pg_temp.done(t,'shop'),'shop is usable') from shop;
select pg_temp.save(t,a,'shop-edit','{"step":"shop","brandName":"Zee Store","shopName":"Nasr City","stockName":"Shop stock"}') from shop;
select pg_temp.ok(pg_temp.done(t,'shop') and settings_private.shop_setup_status(t)->'warehouse'='null'::jsonb,'the warehouse can be removed again') from shop;
select pg_temp.save(t,a,'shop-edit-2','{"step":"shop","brandName":"Zee Store","shopName":"Nasr City","stockName":"Shop stock","warehouseName":"Big store"}') from shop;
select pg_temp.ok(settings_private.shop_setup_status(t)->'warehouse'->>'displayName'='Big store','and brought back with its new name') from shop;
select pg_temp.ok((select count(*)=1 from public.brands) and (select count(*)=1 from public.branches) and (select count(*)=1 from public.warehouses)
  and (select count(*)=2 from public.inventory_locations),'editing never duplicates records');
select pg_temp.ok((select display_name='Nasr City' from public.branches) and (select display_name='Zee Store' from public.brands),'edits are applied');

-- Tills: several at once, rename, remove, order kept.
select pg_temp.save(t,a,'tills-key','{"step":"tills","tills":[{"name":"Front"},{"name":"Back"},{"name":"Upstairs"}],"receiptFooter":"Thank you","returnsEnabled":true,"returnWindowDays":14,"manualRefundsEnabled":false,"lowStockThreshold":5}') from shop;
select pg_temp.ok((select string_agg(x->>'displayName',',' order by n) from jsonb_array_elements(settings_private.shop_setup_status(t)->'tills') with ordinality q(x,n))='Front,Back,Upstairs','tills keep their order') from shop;
select pg_temp.save(t,a,'tills-edit',jsonb_build_object('step','tills','tills',jsonb_build_array(
  jsonb_build_object('id',settings_private.shop_setup_status(t)->'tills'->0->>'id','name','Main'),jsonb_build_object('name','New')),
  'receiptFooter','','returnsEnabled',false,'returnWindowDays',0,'manualRefundsEnabled',false,'lowStockThreshold',3)) from shop;
select pg_temp.ok((select string_agg(x->>'displayName',',' order by n) from jsonb_array_elements(settings_private.shop_setup_status(t)->'tills') with ordinality q(x,n))='Main,New','tills can be renamed, removed and added') from shop;
select pg_temp.raises(format('select pg_temp.save(%L,%L,%L,%L::jsonb)',t,a,'foreign-till',jsonb_build_object('step','tills','tills',jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'name','X')),
  'receiptFooter','','returnsEnabled',false,'returnWindowDays',0,'manualRefundsEnabled',false,'lowStockThreshold',3)::text),'ST404') from shop;
select pg_temp.ok((select count(*)=0 from public.inventory_balances) and (select count(*)=0 from public.orders),'setup never invents stock or sales');

-- Team: the owner account already works; the owner still confirms the list.
select pg_temp.ok((settings_private.shop_setup_status(t)->'accounts'->0->>'canSignInToTill')::boolean and (settings_private.shop_setup_status(t)->'accounts'->0->>'isOwner')::boolean,'owner can use the till') from shop;
select pg_temp.ok((settings_private.shop_setup_status(t)->>'teamReady')::boolean and not pg_temp.done(t,'team'),'team waits for the owner') from shop;
-- Branch-only coverage cannot authorize inventory issues; adding the exact location restores readiness.
create temp table scoped as select gen_random_uuid() id;
create temp table old_scope as select access_scope_id id from public.membership_role_assignments limit 1;
insert into public.access_scopes(id,tenant_id,name,scope_mode) select x.id,s.t,'Specific shop','explicit' from shop s,scoped x;
insert into public.access_scope_targets(tenant_id,access_scope_id,branch_id)
 select s.t,x.id,(settings_private.shop_setup_status(s.t)->'shop'->>'id')::uuid from shop s,scoped x;
update public.membership_role_assignments set access_scope_id=(select id from scoped);
select pg_temp.ok(not (settings_private.shop_setup_status(t)->'accounts'->0->>'canSignInToTill')::boolean,'branch scope does not imply stock-location scope') from shop;
select pg_temp.raises(format('select pg_temp.save(%L,%L,%L,%L::jsonb)',t,a,'team-blocked','{"step":"team"}'),'SU409') from shop;
insert into public.access_scope_targets(tenant_id,access_scope_id,inventory_location_id)
 select s.t,x.id,(settings_private.shop_setup_status(s.t)->'shopStock'->>'id')::uuid from shop s,scoped x;
select pg_temp.ok((settings_private.shop_setup_status(t)->'accounts'->0->>'canSignInToTill')::boolean,'exact branch and location permission coupling matches POS') from shop;
select pg_temp.save(t,a,'team-key','{"step":"team"}') from shop;
select pg_temp.ok((settings_private.shop_setup_status(t)->>'readyToFinish')::boolean,'ready without any stock') from shop;

select settings_private.complete_shop_setup(t,a,'finish-key') from shop;
select pg_temp.ok((settings_private.shop_setup_status(t)->>'completed')::boolean and settings_private.installation_phase()='completed','completion is persisted') from shop;
select settings_private.complete_shop_setup(t,a,'finish-from-other-app') from shop;
select pg_temp.raises(format('select pg_temp.save(%L,%L,%L,%L::jsonb)',t,a,'after-finish','{"step":"team"}'),'SU410') from shop;
update public.registers set status='inactive';
select pg_temp.ok((settings_private.shop_setup_status(t)->>'completed')::boolean,'later changes never reopen setup') from shop;

select pg_temp.ok(not has_function_privilege('anon','settings_private.save_shop_setup_step(uuid,uuid,text,jsonb)','EXECUTE'),'anon cannot configure');
select pg_temp.ok(not has_function_privilege('authenticated','settings_private.complete_shop_setup(uuid,uuid,text)','EXECUTE'),'direct client cannot complete');
select pg_temp.ok(not has_function_privilege('anon','settings_private.installation_phase()','EXECUTE'),'phase is read through the API');
select pg_temp.ok(not has_column_privilege('settings_writer','public.staff_pos_pin_credentials','hash_base64','SELECT'),'readiness cannot read PIN verifier');
-- Website link: completing setup connects the website by itself.
select pg_temp.ok(settings_private.storefront_site_context()=jsonb_build_object('tenantId',s.t,'brandId',(settings_private.shop_setup_status(s.t)->'brand'->>'id')::uuid),'completed setup links the website') from shop s;
update public.tenants set status='suspended',suspended_at=now() where id=(select t from shop);
select pg_temp.ok(settings_private.storefront_site_context() is null,'an inactive business is not served');
select pg_temp.ok(not has_function_privilege('anon','settings_private.storefront_site_context()','EXECUTE'),'anon reads the link only through the API');
select pg_temp.ok(not has_table_privilege('service_role','settings_private.storefront_site','UPDATE'),'the API cannot rewrite the link');

-- Changing a person between cashier and manager moves their server role too (20261203120000).
update public.tenants set status='active',suspended_at=null where id=(select t from shop);
update public.membership_role_assignments set access_scope_id=(select id from old_scope);
create function pg_temp.roles_of(m uuid) returns text language sql as $$
 select coalesce(string_agg(r.name,',' order by r.name),'') from public.membership_role_assignments a join public.roles r on r.id=a.role_id where a.membership_id=m and a.unassigned_at is null $$;
create function pg_temp.change(actor uuid,m uuid,k text,pos_role text) returns jsonb language sql as $$
 select staff_private.update_pos_login((select t from shop),actor,k,m,null,pos_role,'{}') $$;
create temp table person as select (staff_private.create_pos_login(p_tenant=>t,p_actor=>a,p_key=>'role-mariam',p_subject=>'role-subject-1',p_username=>'mariam',p_display_name=>'Mariam',
  p_role=>(select id from public.roles where name='Cashier'),p_scope=>(select id from old_scope),p_pos_role=>'cashier',p_pos_permissions=>'{}',
  p_salt=>'c2FsdA==',p_hash=>'aGFzaA==',p_n=>2,p_r=>1,p_p=>1,p_key_length=>32)->>'membershipId')::uuid m from shop;
select pg_temp.change(a,m,'role-same','cashier') from shop,person;
select pg_temp.ok((select count(*)=1 from public.membership_role_assignments where membership_id=m),'saving without a role change leaves assignments alone') from person;
select pg_temp.change(a,m,'role-up','admin') from shop,person;
select pg_temp.ok(pg_temp.roles_of(m)='Manager','a promoted cashier becomes Manager, never Owner') from person;
select pg_temp.ok('staff.manage'=any(staff_private.tenant_permission_keys(t,m)),'and can manage staff') from shop,person;
select pg_temp.change(a,m,'role-up','admin') from shop,person;
select pg_temp.ok((select count(*)=2 from public.membership_role_assignments where membership_id=m),'exact replay changes nothing and history is kept') from person;
select pg_temp.raises(format('select pg_temp.change(%L,%L,%L,%L)',m,a,'role-owner','cashier'),'ST403') from shop,person;
select pg_temp.ok(pg_temp.roles_of(a)='Owner' and (select pos_role='admin' from public.staff_pos_pin_credentials where membership_id=a),'a manager cannot demote the owner, and nothing is half-changed') from shop;
select pg_temp.change(a,m,'role-down','cashier') from shop,person;
select pg_temp.ok(pg_temp.roles_of(m)='Cashier' and not 'staff.manage'=any(staff_private.tenant_permission_keys(t,m)),'a demoted manager loses manager rights') from shop,person;
select pg_temp.raises(format('select pg_temp.change(%L,%L,%L,%L)',m,m,'role-self','admin'),'ST415') from person;
select pg_temp.ok(pg_temp.roles_of(m)='Cashier','nobody can give rights they do not hold') from person;
update public.membership_role_assignments set unassigned_at=now() where membership_id=(select m from person) and unassigned_at is null;
select pg_temp.raises(format('select pg_temp.change(%L,%L,%L,%L)',a,m,'role-none','admin'),'ST415') from shop,person;
select pg_temp.ok(not has_function_privilege('anon','staff_private.update_pos_login(uuid,uuid,text,uuid,text,text,text[])','EXECUTE'),'anon cannot change roles');

-- Assigning or removing roles directly (Admin Mobile) moves the POS role too (20261203130000).
create function pg_temp.pos_role_of(m uuid) returns text language sql as $$
 select pos_role from public.staff_pos_pin_credentials where membership_id=m $$;
create function pg_temp.give(actor uuid,m uuid,k text,role_name text) returns jsonb language sql as $$
 select staff_private.assign_role((select t from shop),actor,k,m,(select id from public.roles where name=role_name),(select id from old_scope),null) $$;
create function pg_temp.take(actor uuid,m uuid,k text,role_name text) returns jsonb language sql as $$
 select staff_private.unassign_role((select t from shop),actor,k,m,(select a.id from public.membership_role_assignments a join public.roles r on r.id=a.role_id
  where a.membership_id=m and r.name=role_name order by a.unassigned_at desc nulls first,a.id limit 1),null) $$;
update public.staff_pos_pin_credentials set pos_permissions='{reports}' where membership_id=(select m from person);
select pg_temp.give(a,m,'give-cashier','Cashier') from shop,person;
select pg_temp.ok(pg_temp.pos_role_of(m)='cashier','a selling role leaves a cashier a cashier') from person;
select pg_temp.give(a,m,'give-manager','Manager') from shop,person;
select pg_temp.ok(pg_temp.pos_role_of(m)='admin','assigning a managing role makes a POS manager') from person;
select pg_temp.take(a,m,'take-cashier','Cashier') from shop,person;
select pg_temp.ok(pg_temp.pos_role_of(m)='admin','removing an unrelated role keeps the POS manager') from person;
select pg_temp.take(a,m,'take-manager','Manager') from shop,person;
select pg_temp.ok(pg_temp.pos_role_of(m)='cashier' and (select pos_permissions='{reports}' from public.staff_pos_pin_credentials where membership_id=m),
 'removing the last managing role makes a cashier and keeps the saved sections') from person;
-- The Owner role can never be removed, by a manager or by the owner (20261203170000).
select pg_temp.give(a,m,'give-manager-2','Manager') from shop,person;
select pg_temp.raises(format('select pg_temp.take(%L,%L,%L,%L)',m,a,'take-owner','Owner'),'ST403') from shop,person;
select pg_temp.raises(format('select pg_temp.take(%L,%L,%L,%L)',a,a,'take-own-owner','Owner'),'ST403') from shop;
select pg_temp.ok(pg_temp.roles_of(a)='Owner' and pg_temp.pos_role_of(a)='admin','and a refused removal changes nothing') from shop;
-- The last POS manager cannot be lost: the owner is still a staff administrator, but only a POS cashier here.
update public.staff_pos_pin_credentials set pos_role='cashier' where membership_id=(select a from shop);
select pg_temp.raises(format('select pg_temp.take(%L,%L,%L,%L)',a,m,'take-last','Manager'),'ST414') from shop,person;
select pg_temp.ok(pg_temp.roles_of(m)='Manager' and pg_temp.pos_role_of(m)='admin','and the last POS manager keeps both') from person;
update public.staff_pos_pin_credentials set pos_role='admin' where membership_id=(select a from shop);
select pg_temp.ok(not has_function_privilege('anon','staff_private.assign_role(uuid,uuid,text,uuid,uuid,uuid,text)','EXECUTE')
 and not has_function_privilege('authenticated','staff_private.unassign_role(uuid,uuid,text,uuid,uuid,text)','EXECUTE')
 and (select bool_and(pg_get_userbyid(proowner)='staff_writer') from pg_proc where proname in ('assign_role','unassign_role') and pronamespace='staff_private'::regnamespace),
 'the replaced functions keep their owner and grants');

-- Only an owner can act on owners (20261203180000). Here m is a Manager (every permission) and a is the owner.
create function pg_temp.set_status(actor uuid,m uuid,k text,s text) returns jsonb language sql as $$
 select staff_private.set_staff_status((select t from shop),actor,k,m,s,null) $$;
create function pg_temp.new_login(actor uuid,k text,role_name text) returns jsonb language sql as $$
 select staff_private.create_pos_login(p_tenant=>(select t from shop),p_actor=>actor,p_key=>k,p_subject=>k||'-subject',p_username=>k,p_display_name=>k,
  p_role=>(select id from public.roles where name=role_name),p_scope=>(select id from old_scope),p_pos_role=>'admin',p_pos_permissions=>'{}',
  p_salt=>'c2FsdA==',p_hash=>'aGFzaA==',p_n=>2,p_r=>1,p_p=>1,p_key_length=>32) $$;
create function pg_temp.offers_owner(actor uuid) returns boolean language sql as $$
 select exists(select 1 from jsonb_array_elements(staff_private.list_assignable_roles((select t from shop),actor,null,100)) r where r->>'roleName'='Owner') $$;
select pg_temp.raises(format('select pg_temp.give(%L,%L,%L,%L)',m,m,'own-self','Owner'),'ST416') from person;
select pg_temp.raises(format('select pg_temp.new_login(%L,%L,%L)',m,'own-new','Owner'),'ST416') from person;
select pg_temp.raises(format('select staff_private.create_staff_login(%L,%L,%L,%L,%L,%L,%L,%L)',t,m,'own-login','own-subject','own-login','X',(select id from public.roles where name='Owner'),(select id from old_scope)),'ST416') from shop,person;
select pg_temp.ok(not exists(select 1 from public.user_identities where login_username in ('own-new','own-login')),'a refused login leaves nothing behind');
select pg_temp.ok(pg_temp.offers_owner(a) and not pg_temp.offers_owner(m),'only an owner is offered the Owner role') from shop,person;
select pg_temp.new_login(m,'second-manager','Manager') from person;
select pg_temp.raises(format('select pg_temp.set_status(%L,%L,%L,%L)',m,a,'own-'||s,s),'ST416') from shop,person,unnest(array['suspended','deactivated']) s;
select pg_temp.raises(format('select pg_temp.set_status(%L,%L,%L,%L)',a,a,'own-last-'||s,s),'ST417') from shop,unnest(array['suspended','deactivated']) s;
select pg_temp.ok((select status='active' from public.memberships where id=a),'the owner stays active') from shop;
create temp table second_owner as select (pg_temp.new_login(a,'second-owner','Owner')->>'membershipId')::uuid m2 from shop;
select pg_temp.set_status(a,m2,'own-suspend','suspended') from shop,second_owner;
select pg_temp.raises(format('select pg_temp.set_status(%L,%L,%L,%L)',a,a,'own-last-again','suspended'),'ST417') from shop;
select pg_temp.set_status(m,m2,'own-back','active') from person,second_owner;
select pg_temp.set_status(m2,a,'own-other','suspended') from shop,second_owner;
select pg_temp.ok((select status='suspended' from public.memberships where id=a),'one owner can suspend another while one stays active') from shop;
select pg_temp.set_status(m2,a,'own-restore','active') from shop,second_owner;
select pg_temp.set_status(a,m,'manager-off','suspended') from shop,person;
select pg_temp.ok((select status='suspended' from public.memberships where id=m),'managers can still be suspended') from person;
select pg_temp.ok((select bool_and(pg_get_userbyid(proowner)='staff_writer' and not has_function_privilege('authenticated',oid,'EXECUTE')) from pg_proc
 where pronamespace='staff_private'::regnamespace and proname in ('holds_owner_role','assert_may_grant_role','assign_role','create_staff_login','create_pos_login','list_assignable_roles','set_staff_status')),
 'owner functions keep their owner and grants');

-- Only an owner can reset another owner's PIN or app password (20261203190000).
create function pg_temp.set_pin(actor uuid,m uuid,k text) returns jsonb language sql as $$
 select staff_private.set_pos_login_pin((select t from shop),actor,k,m,'bmV3','bmV3',2,1,1,32) $$;
create function pg_temp.set_password(actor uuid,m uuid,v jsonb) returns void language sql as $$
 select staff_private.account_password_set((select t from shop),actor,m,v,null) $$;
select pg_temp.set_status(a,m,'manager-on','active') from shop,person;
select pg_temp.raises(format('select pg_temp.set_pin(%L,%L,%L)',m,a,'pin-takeover'),'ST416') from shop,person;
select pg_temp.raises(format('select pg_temp.set_password(%L,%L,%L)',m,a,'{"hash":"stolen"}'),'ST416') from shop,person;
select pg_temp.raises(format('select pg_temp.set_password(%L,%L,null)',m,a),'ST416') from shop,person;
select pg_temp.ok((select hash_base64<>'bmV3' from public.staff_pos_pin_credentials where membership_id=a)
 and (select verifier->>'hash'='aGFzaA==' from staff_private.account_passwords where membership_id=a),'a refused reset changes nothing') from shop;
select pg_temp.set_pin(a,a,'pin-own') from shop;
select pg_temp.ok((select hash_base64='bmV3' from public.staff_pos_pin_credentials where membership_id=a),'an owner sets their own PIN') from shop;
select pg_temp.set_pin(m2,a,'pin-other-owner') from shop,second_owner;
select pg_temp.set_password(m2,a,'{"hash":"new"}') from shop,second_owner;
select pg_temp.set_pin(m,(select id from public.memberships where user_identity_id=(select id from public.user_identities where login_username='second-manager')),'pin-manager') from person;
select pg_temp.ok((select pg_get_userbyid(proowner)='staff_writer' and not has_function_privilege('service_role',oid,'EXECUTE') from pg_proc where proname='assert_may_reset_sign_in'),'the check is internal');
