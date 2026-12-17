-- Every till can work offline out of the box (owner report, 2026-12-17). On the first real shop PC the POS
-- said offline "is not ready": offline selling needs an offline_pos_policies row for the register, and only
-- seeded development databases ever had one. Nothing created it for a shop set up from the POS or Admin
-- Mobile, so the offline bootstrap answered OP403 (offline selling disabled) and the till never got its
-- offline window.
--
-- This adds the policy for every register that has none, and for every register made from now on. A register
-- that already has a policy (enabled or not) is left exactly as it is: its settings are the owner's.
--
-- The limits are the bounds of one emergency offline window (ADR-042 §13), in the register's minor units:
--   12 h sign-in lease and 12 h catalog (the maximum the lease bounds allow is 24 h),
--   20,000 per sale, 100,000 in total until the till syncs, 20 of one item per line, 200 waiting sales,
--   3,000 of installment credit offline.
-- Sales over a limit simply wait for the connection; nothing is lost.

create function offline_pos_private.add_default_offline_policy(p_tenant uuid, p_register uuid)
returns void language sql security definer set search_path = '' as $f$
  insert into public.offline_pos_policies (tenant_id, register_id, enabled, operator_lease_seconds,
    catalog_grant_seconds, max_sale_amount_minor, max_cumulative_exposure_minor, max_quantity_per_line,
    max_pending_offline_sales, max_offline_credit_exposure_minor)
  values (p_tenant, p_register, true, 43200, 43200, 2000000, 10000000, 20, 200, 300000)
  on conflict (tenant_id, register_id) do nothing;
$f$;
revoke all on function offline_pos_private.add_default_offline_policy(uuid, uuid) from public;

create function offline_pos_private.default_offline_policy_on_register()
returns trigger language plpgsql security definer set search_path = '' as $f$
begin
  perform offline_pos_private.add_default_offline_policy(new.tenant_id, new.id);
  return new;
end;
$f$;
revoke all on function offline_pos_private.default_offline_policy_on_register() from public;

create trigger registers_default_offline_policy
  after insert on public.registers
  for each row execute function offline_pos_private.default_offline_policy_on_register();

select offline_pos_private.add_default_offline_policy(r.tenant_id, r.id)
  from public.registers r
 where not exists (select 1 from public.offline_pos_policies p
                    where p.tenant_id = r.tenant_id and p.register_id = r.id);
