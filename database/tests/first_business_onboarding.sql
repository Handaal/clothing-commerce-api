-- ADR-045: one business per installation, and the platform's own account passwords/sessions.
create function pg_temp.ok(v boolean,label text) returns void language plpgsql as $$begin if v is distinct from true then raise exception 'FAILED: %',label; end if; end $$;
create function pg_temp.raises(q text,expected text) returns void language plpgsql as $$begin
 begin execute q; exception when others then if sqlstate=expected then return; end if; raise exception 'Expected %, got %: %',expected,sqlstate,sqlerrm; end;
 raise exception 'Expected %',expected; end $$;
create function pg_temp.v(x text) returns jsonb language sql as $$ select jsonb_build_object('salt',x,'hash',x,'n',2,'r',1,'p',1,'keyLength',32) $$;
create function pg_temp.create_it(k text,extra jsonb default '{}') returns jsonb language sql as $$
 select settings_private.create_installation(k,'{"businessName":" Zee ","ownerName":"Owner","username":"owner","currency":"EGP","timezone":"Africa/Cairo","locale":"en","countryCode":"EG"}'::jsonb||extra,
   'owner-subject-0001',pg_temp.v('pin'),pg_temp.v('pw')) $$;

-- Rejected input writes nothing.
select pg_temp.raises($$select pg_temp.create_it('k','{"role":"Owner"}')$$,'22023');
select pg_temp.raises($$select pg_temp.create_it('k','{"username":"Bad Name"}')$$,'22023');
select pg_temp.raises($$select pg_temp.create_it('k','{"timezone":"Nowhere/Zone"}')$$,'22023');
select pg_temp.ok((select count(*)=0 from public.tenants) and (select count(*)=0 from public.user_identities),'nothing partial remains');

create temp table made as select pg_temp.create_it('first-key') r;
select pg_temp.ok(pg_temp.create_it('FIRST-KEY ')=r,'exact replay returns the original business') from made;
select pg_temp.raises($$select pg_temp.create_it('first-key','{"businessName":"Changed"}')$$,'ID409');
select pg_temp.raises($$select pg_temp.create_it('other-key')$$,'OB409');
select pg_temp.ok((select count(*)=1 from public.tenants) and (select display_name='Zee' from public.tenants),'exactly one business');
select pg_temp.ok((select string_agg(name,',' order by name)='Cashier,Manager,Owner' from public.roles),'role templates');
select pg_temp.ok((select count(*)=0 from public.brands) and (select count(*)=0 from public.registers),'no invented shop records');
select pg_temp.ok((select count(*)=1 from public.staff_pos_pin_credentials where pos_role='admin'),'owner has a till PIN');
select pg_temp.ok((select intent::text not like '%pw%' and intent::text not like '%salt%' from settings_private.installation_setup),'no secrets in the ledger');

-- Password sign-in resolves only the matching verifier, counts attempts first and locks with growing delays.
create temp table acct as select staff_private.account_sign_in_begin('password',' OWNER ')->'account' a;
select pg_temp.ok(a->'verifier'=pg_temp.v('pw') and a->>'subject'='owner-subject-0001','password verifier') from acct;
select staff_private.account_attempt_succeeded('password','owner');
select pg_temp.ok(staff_private.account_sign_in_begin('recovery','owner')->'account'='null'::jsonb,'no recovery code yet');
select pg_temp.ok(staff_private.account_sign_in_begin('password','nobody')->'account'='null'::jsonb,'unknown name');
select count(staff_private.account_sign_in_begin('password','owner')) from generate_series(1,5);
select pg_temp.ok((staff_private.account_sign_in_begin('password','owner')->>'locked')::boolean,'locked after five attempts');
select pg_temp.ok((select locked_until between now()+interval '20 seconds' and now()+interval '40 seconds' from staff_private.account_attempts where attempt_key='password:owner'),'first lock is 30 seconds');
update staff_private.account_attempts set locked_until=now()-interval '1 second' where attempt_key='password:owner';
select count(staff_private.account_sign_in_begin('password','owner')) from generate_series(1,5);
select pg_temp.ok((select locked_until>now()+interval '50 seconds' from staff_private.account_attempts where attempt_key='password:owner'),'the next lock is longer');

-- Sessions: live, revoked, expired.
create temp table s as select (a->>'tenantId')::uuid t,(a->>'membershipId')::uuid m,repeat('a',64) h1,repeat('b',64) h2 from acct;
select staff_private.account_session_create(t,m,'owner-subject-0001',h1,3600),staff_private.account_session_create(t,m,'owner-subject-0001',h2,3600) from s;
select pg_temp.ok(staff_private.account_session_resolve(h1,3600)='owner-subject-0001','live session') from s;
select pg_temp.ok(staff_private.account_session_resolve(repeat('c',64),3600) is null,'unknown session');
select staff_private.account_password_set(t,m,m,pg_temp.v('pw2'),h1) from s;
select pg_temp.ok(staff_private.account_session_resolve(h1,3600) is not null and staff_private.account_session_resolve(h2,3600) is null,'changing a password signs out the other phones') from s;
select staff_private.account_session_revoke(h1) from s;
select pg_temp.ok(staff_private.account_session_resolve(h1,3600) is null,'signed out') from s;
select staff_private.account_session_create(t,m,'owner-subject-0001',h1||'',3600) from (select t,m,repeat('d',64) h1 from s) q;
update staff_private.account_sessions set expires_at=now()-interval '1 second' where token_hash=repeat('d',64);
select pg_temp.ok(staff_private.account_session_resolve(repeat('d',64),3600) is null,'expired');

-- Recovery codes work once and sign everything out.
select staff_private.account_recovery_set(t,m,pg_temp.v('code')) from s;
select staff_private.account_session_create(t,m,'owner-subject-0001',repeat('e',64),3600) from s;
select pg_temp.ok(staff_private.account_recovery_use(t,m,pg_temp.v('code'),pg_temp.v('pw3')),'recovery accepted') from s;
select pg_temp.ok(not staff_private.account_recovery_use(t,m,pg_temp.v('code'),pg_temp.v('pw4')),'recovery is single use') from s;
select pg_temp.ok(staff_private.account_session_resolve(repeat('e',64),3600) is null,'recovery signs out every phone');

-- Nobody reaches these except through the API's functions.
do $$ declare r text; t text; begin
 foreach r in array array['anon','authenticated','service_role'] loop
  foreach t in array array['staff_private.account_passwords','staff_private.account_sessions','staff_private.account_attempts','settings_private.installation_setup'] loop
   perform pg_temp.ok(not has_table_privilege(r,t,'SELECT,INSERT,UPDATE,DELETE'),r||' cannot touch '||t);
  end loop;
 end loop;
 foreach r in array array['anon','authenticated'] loop
  perform pg_temp.ok(not has_function_privilege(r,'settings_private.create_installation(text,jsonb,text,jsonb,jsonb)','EXECUTE'),r||' cannot create');
  perform pg_temp.ok(not has_function_privilege(r,'staff_private.account_sign_in_begin(text,text)','EXECUTE'),r||' cannot read verifiers');
  perform pg_temp.ok(not has_function_privilege(r,'staff_private.account_session_create(uuid,uuid,text,text,integer)','EXECUTE'),r||' cannot mint sessions');
 end loop;
end $$;
