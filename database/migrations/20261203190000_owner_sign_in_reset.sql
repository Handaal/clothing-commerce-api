-- Only an owner can reset another owner's sign-in (ST416). Follows 20261203180000.
-- The built-in Manager role holds every permission, so assert_covers_target alone let a manager set the owner's
-- till PIN or Admin Mobile password and then sign in as the owner. People still change their own.
-- Both functions are otherwise unchanged (owner and grants are preserved).

grant create on schema staff_private to staff_writer;

create function staff_private.assert_may_reset_sign_in(p_tenant uuid,p_actor uuid,p_membership uuid) returns void
language plpgsql stable security definer set search_path='' as $f$
begin
 if p_actor is distinct from p_membership
   and staff_private.holds_owner_role(p_tenant,p_membership)
   and not staff_private.holds_owner_role(p_tenant,p_actor) then
   raise exception using errcode='ST416',message='Only an owner can reset an owner''s sign-in'; end if;
end $f$;

alter function staff_private.assert_may_reset_sign_in(uuid,uuid,uuid) owner to staff_writer;
revoke create on schema staff_private from staff_writer;
revoke all on function staff_private.assert_may_reset_sign_in(uuid,uuid,uuid) from public,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION staff_private.set_pos_login_pin(p_tenant uuid, p_actor uuid, p_key text, p_membership uuid, p_salt text, p_hash text, p_n integer, p_r integer, p_p integer, p_key_length integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_intent jsonb; v_replay jsonb; v_updated timestamptz;
begin
  if p_tenant is null or p_actor is null or p_membership is null or p_salt is null or p_hash is null then
    raise exception using errcode='22023', message='Invalid set-pos-login-pin command'; end if;

  v_intent := jsonb_build_object('op','set_pos_login_pin','actor',p_actor,'membership',p_membership);
  v_replay := staff_private.begin_command(p_tenant,p_key,v_intent);
  if v_replay is not null then return v_replay; end if;

  if not exists(select 1 from public.staff_pos_pin_credentials
      where tenant_id=p_tenant and membership_id=p_membership) then
    raise exception using errcode='ST404', message='POS login not found'; end if;
  perform staff_private.assert_covers_target(p_tenant,p_actor,p_membership);
  perform staff_private.assert_may_reset_sign_in(p_tenant,p_actor,p_membership);

  update public.staff_pos_pin_credentials
    set salt_base64=p_salt, hash_base64=p_hash, scrypt_n=p_n, scrypt_r=p_r, scrypt_p=p_p,
        key_length=p_key_length, set_by_membership_id=p_actor, updated_at=now()
    where tenant_id=p_tenant and membership_id=p_membership
    returning updated_at into v_updated;

  return staff_private.finish_command(p_tenant,p_key,v_intent,
    jsonb_build_object('membershipId',p_membership,'updatedAt',v_updated));
end $function$;

CREATE OR REPLACE FUNCTION staff_private.account_password_set(p_tenant uuid, p_actor uuid, p_membership uuid, p_verifier jsonb, p_keep_token_hash text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not exists(select 1 from public.staff_pos_pin_credentials c
      join public.memberships m on m.tenant_id=c.tenant_id and m.id=c.membership_id
      where c.tenant_id=p_tenant and c.membership_id=p_membership and m.status='active') then
    raise exception using errcode='ST404',message='Account not found'; end if;
  if p_actor is distinct from p_membership then
    perform staff_private.assert_covers_target(p_tenant,p_actor,p_membership); end if;
  perform staff_private.assert_may_reset_sign_in(p_tenant,p_actor,p_membership);
  if p_verifier is null then
    delete from staff_private.account_passwords where tenant_id=p_tenant and membership_id=p_membership;
  else
    insert into staff_private.account_passwords as ap (tenant_id,membership_id,verifier) values(p_tenant,p_membership,p_verifier)
      on conflict (tenant_id,membership_id) do update set verifier=excluded.verifier,updated_at=now(),
        -- Someone else resetting the password also cancels the old recovery code.
        recovery_verifier=case when p_actor=p_membership then ap.recovery_verifier end;
  end if;
  update staff_private.account_sessions set revoked_at=clock_timestamp()
    where tenant_id=p_tenant and membership_id=p_membership and revoked_at is null
      and (p_keep_token_hash is null or token_hash<>p_keep_token_hash);
end $function$;
