-- ADR-049: a forgotten till PIN through the recovery code, and the owner rescue (20261223120000).
create function pg_temp.ok(v boolean,label text) returns void language plpgsql as $$begin if v is distinct from true then raise exception 'FAILED: %',label; end if; end $$;
create function pg_temp.v(x text) returns jsonb language sql as $$ select jsonb_build_object('salt',x,'hash',x,'n',2,'r',1,'p',1,'keyLength',32) $$;
create temp table shop as select (settings_private.create_installation('pin-recovery',
  '{"businessName":"Zee","ownerName":"Owner","username":"owner","currency":"EGP","timezone":"Africa/Cairo","locale":"en","countryCode":"EG"}',
  'owner-subject-0001',pg_temp.v('pin'),pg_temp.v('pw'))->>'tenantId')::uuid t,
  (select id from public.memberships limit 1) m;
create temp table shop2 as select t,(select id from public.memberships where tenant_id=t) m from shop;
create function pg_temp.pin_salt() returns text language sql as $$ select salt_base64 from public.staff_pos_pin_credentials $$;
create function pg_temp.recovery() returns jsonb language sql as $$ select recovery_verifier from staff_private.account_passwords $$;

-- The recovery code sets the PIN, is used up and replaced, and clears the PIN lockout.
select staff_private.account_recovery_set(t,m,pg_temp.v('code1')) from shop2;
insert into public.pos_login_attempts(username,failed_count,locked_until,updated_at) values('owner',5,now()+interval '1 minute',now());
select pg_temp.ok(staff_private.account_recovery_use_pin(t,m,pg_temp.v('code1'),pg_temp.v('pin2'),pg_temp.v('code2')),'code sets a PIN') from shop2;
select pg_temp.ok(pg_temp.pin_salt()='pin2' and pg_temp.recovery()=pg_temp.v('code2'),'new PIN and new code');
select pg_temp.ok((select set_by_membership_id=m from public.staff_pos_pin_credentials, shop2),'set by the person');
select pg_temp.ok(not exists(select 1 from public.pos_login_attempts where username='owner'),'PIN lockout cleared');
select pg_temp.ok(not staff_private.account_recovery_use_pin(t,m,pg_temp.v('code1'),pg_temp.v('pin3'),pg_temp.v('code3')),'a used code fails') from shop2;
select pg_temp.ok(pg_temp.pin_salt()='pin2' and pg_temp.recovery()=pg_temp.v('code2'),'and changes nothing');

-- Rescue state: only an active owner; the marker follows every secret.
select pg_temp.ok(staff_private.account_rescue_state('nobody') is null,'unknown name has no state');
create temp table st as select staff_private.account_rescue_state(' OWNER ') s;
select pg_temp.ok((s->>'membershipId')::uuid=m and s->>'marker' ~ '^[0-9a-f]{64}$','owner state') from st,shop2;
select pg_temp.ok(not staff_private.account_rescue_apply(t,m,repeat('0',64),pg_temp.v('pin4'),pg_temp.v('code4'),pg_temp.v('x')),'wrong marker refused') from shop2;
select pg_temp.ok(pg_temp.pin_salt()='pin2','refused rescue changes nothing');
insert into staff_private.account_attempts(attempt_key,failed_count,locked_until) values('recovery:owner',5,now()+interval '1 minute');
select pg_temp.ok(staff_private.account_rescue_apply(t,m,s->>'marker',pg_temp.v('pin4'),pg_temp.v('code4'),pg_temp.v('x')),'rescue applies') from shop2,st;
select pg_temp.ok(pg_temp.pin_salt()='pin4' and pg_temp.recovery()=pg_temp.v('code4'),'rescue sets PIN and code');
select pg_temp.ok((select verifier=pg_temp.v('pw') from staff_private.account_passwords),'an existing password is kept');
select pg_temp.ok(not exists(select 1 from staff_private.account_attempts where attempt_key='recovery:owner'),'recovery lockout cleared');
select pg_temp.ok(not staff_private.account_rescue_apply(t,m,s->>'marker',pg_temp.v('pin5'),pg_temp.v('code5'),pg_temp.v('x')),'a rescue key works once') from shop2,st;
select pg_temp.ok(staff_private.account_rescue_state('owner')->>'marker'<>s->>'marker','marker changed') from st;

-- An owner without an app password gets an unknown one plus the code.
delete from staff_private.account_passwords;
select pg_temp.ok(staff_private.account_rescue_apply(t,m,staff_private.account_rescue_state('owner')->>'marker',
  pg_temp.v('pin6'),pg_temp.v('code6'),pg_temp.v('unknown')),'rescue without a password') from shop2;
select pg_temp.ok((select verifier=pg_temp.v('unknown') and recovery_verifier=pg_temp.v('code6') from staff_private.account_passwords),'password row made');

-- A manager (not an owner) is never rescued.
set session_replication_role=replica; -- the Owner role can never be removed normally
update public.membership_role_assignments set unassigned_at=now() where membership_id=(select m from shop2)
  and role_id=(select id from public.roles where name='Owner');
set session_replication_role=origin;
select pg_temp.ok(staff_private.account_rescue_state('owner') is null,'no longer an owner, no rescue');

-- Only the API may call these.
select pg_temp.ok(not has_function_privilege('anon','staff_private.account_rescue_state(text)','execute')
  and not has_function_privilege('authenticated','staff_private.account_recovery_use_pin(uuid,uuid,jsonb,jsonb,jsonb)','execute')
  and has_function_privilege('service_role','staff_private.account_rescue_apply(uuid,uuid,text,jsonb,jsonb,jsonb)','execute')
  and not has_function_privilege('service_role','staff_private.account_rescue_marker(uuid,uuid)','execute'),'grants');
