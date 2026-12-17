-- ADR-049: a forgotten till PIN, and the owner who has lost every way back in.
--
-- 1. account_recovery_use_pin: the person's recovery code sets a new till PIN. The code is used up and a new
--    one replaces it in the same step (the API shows it once), so the person is never left without one.
-- 2. account_rescue_state / account_rescue_apply: the last resort for an OWNER who has lost the password, the
--    PIN and the recovery code. The till shows a request code made from this account's current secrets;
--    Shifted signs it (Ed25519, the licence key pair) and the owner types the signed rescue key back. The API
--    checks the signature; this function checks the account is still in the state the request was made for,
--    under a row lock, so a rescue key works once and only for the account it was made for.
-- Every PIN change here goes through staff_pos_pin_credentials, so the existing trigger revokes the person's
-- offline PIN enrolments (20261118120000) exactly as a manager's reset does.
-- A manager resetting a PIN at the sign-in screen needs no SQL: it is set_pos_login_pin with the manager as actor.

grant create on schema staff_private to staff_writer;

-- The state a rescue key is bound to: changes whenever the PIN, the password or the recovery code changes.
create function staff_private.account_rescue_marker(p_tenant uuid,p_membership uuid) returns text
language sql stable security definer set search_path='' as $f$
  select encode(sha256(convert_to(concat_ws('|',c.salt_base64,c.hash_base64,
      coalesce(p.verifier::text,'-'),coalesce(p.recovery_verifier::text,'-')),'UTF8')),'hex')
    from public.staff_pos_pin_credentials c
    left join staff_private.account_passwords p on p.tenant_id=c.tenant_id and p.membership_id=c.membership_id
    where c.tenant_id=p_tenant and c.membership_id=p_membership
$f$;

create function staff_private.account_recovery_use_pin(p_tenant uuid,p_membership uuid,p_checked jsonb,p_pin jsonb,p_recovery jsonb)
returns boolean language plpgsql security definer set search_path='' as $f$
declare v_username text;
begin
  if p_pin is null or p_recovery is null then raise exception using errcode='22023',message='Invalid PIN recovery'; end if;
  -- Single use: the code must still be the one that was just checked.
  update staff_private.account_passwords set recovery_verifier=p_recovery
    where tenant_id=p_tenant and membership_id=p_membership and recovery_verifier=p_checked;
  if not found then return false; end if;
  update public.staff_pos_pin_credentials
    set salt_base64=p_pin->>'salt',hash_base64=p_pin->>'hash',scrypt_n=(p_pin->>'n')::int,scrypt_r=(p_pin->>'r')::int,
        scrypt_p=(p_pin->>'p')::int,key_length=(p_pin->>'keyLength')::int,set_by_membership_id=p_membership,updated_at=now()
    where tenant_id=p_tenant and membership_id=p_membership;
  if not found then raise exception using errcode='ST404',message='Account not found'; end if;
  -- Wrong PINs typed before the person remembered they had forgotten it must not keep them out.
  select u.login_username into v_username from public.memberships m join public.user_identities u on u.id=m.user_identity_id
    where m.tenant_id=p_tenant and m.id=p_membership;
  delete from public.pos_login_attempts where username=v_username;
  return true;
end $f$;

-- An active owner's account for a rescue request, or null for anyone else (the API answers the same either way).
create function staff_private.account_rescue_state(p_username text) returns jsonb
language plpgsql stable security definer set search_path='' as $f$
declare v_name text:=lower(btrim(coalesce(p_username,''))); v_tenant uuid; v_membership uuid;
begin
  if length(v_name) not between 1 and 64 then return null; end if;
  select m.tenant_id,m.id into v_tenant,v_membership
    from public.user_identities u
    join public.user_identity_provider_bindings b on b.user_identity_id=u.id and b.provider='pos_pin' and b.unlinked_at is null
    join public.memberships m on m.user_identity_id=u.id and m.status='active'
    join public.staff_pos_pin_credentials c on c.tenant_id=m.tenant_id and c.membership_id=m.id
    where u.login_username=v_name and u.status='active' limit 1;
  if v_membership is null or not staff_private.holds_owner_role(v_tenant,v_membership) then return null; end if;
  return jsonb_build_object('tenantId',v_tenant,'membershipId',v_membership,
    'marker',staff_private.account_rescue_marker(v_tenant,v_membership));
end $f$;

-- Sets the owner's new PIN and a new recovery code. An owner without an app password gets one nobody knows
-- (p_password), which the new recovery code then replaces from Admin Mobile.
create function staff_private.account_rescue_apply(p_tenant uuid,p_membership uuid,p_marker text,p_pin jsonb,p_recovery jsonb,p_password jsonb)
returns boolean language plpgsql security definer set search_path='' as $f$
declare v_username text;
begin
  if p_marker is null or p_pin is null or p_recovery is null or p_password is null then
    raise exception using errcode='22023',message='Invalid owner rescue'; end if;
  perform 1 from public.staff_pos_pin_credentials where tenant_id=p_tenant and membership_id=p_membership for update;
  if not found or not staff_private.holds_owner_role(p_tenant,p_membership)
    or staff_private.account_rescue_marker(p_tenant,p_membership) is distinct from p_marker then return false; end if;
  update public.staff_pos_pin_credentials
    set salt_base64=p_pin->>'salt',hash_base64=p_pin->>'hash',scrypt_n=(p_pin->>'n')::int,scrypt_r=(p_pin->>'r')::int,
        scrypt_p=(p_pin->>'p')::int,key_length=(p_pin->>'keyLength')::int,set_by_membership_id=p_membership,updated_at=now()
    where tenant_id=p_tenant and membership_id=p_membership;
  insert into staff_private.account_passwords as ap (tenant_id,membership_id,verifier,recovery_verifier)
    values(p_tenant,p_membership,p_password,p_recovery)
    on conflict (tenant_id,membership_id) do update set recovery_verifier=excluded.recovery_verifier;
  select u.login_username into v_username from public.memberships m join public.user_identities u on u.id=m.user_identity_id
    where m.tenant_id=p_tenant and m.id=p_membership;
  delete from public.pos_login_attempts where username=v_username;
  delete from staff_private.account_attempts where attempt_key in ('password:'||v_username,'recovery:'||v_username);
  return true;
end $f$;

do $b$ declare f text; begin
  foreach f in array array['account_rescue_marker(uuid,uuid)','account_recovery_use_pin(uuid,uuid,jsonb,jsonb,jsonb)',
    'account_rescue_state(text)','account_rescue_apply(uuid,uuid,text,jsonb,jsonb,jsonb)'] loop
    execute 'alter function staff_private.'||f||' owner to staff_writer';
    execute 'revoke all on function staff_private.'||f||' from public,anon,authenticated';
    if f<>'account_rescue_marker(uuid,uuid)' then execute 'grant execute on function staff_private.'||f||' to service_role'; end if;
  end loop;
end $b$;
revoke create on schema staff_private from staff_writer;
