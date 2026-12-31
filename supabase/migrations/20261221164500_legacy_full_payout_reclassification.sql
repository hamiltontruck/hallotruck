begin;
-- Append-only owner-attested accounting correction. This does not transfer money,
-- change payment events, rewrite original approvals or create a refund.
create table private.driver_withholding_reclassifications (
  payment_id uuid primary key references public.payments(id),
  withholding_id uuid not null unique references public.driver_commission_payments(id),
  driver_id uuid not null references public.profiles(id),
  gross_etb numeric(14,2) not null check (gross_etb > 0),
  commission_etb numeric(14,2) not null check (commission_etb=round(gross_etb*0.02,2)),
  deposit_before_etb numeric(14,2) not null,
  deposit_after_etb numeric(14,2) not null,
  owner_authorization text not null check (char_length(owner_authorization) between 20 and 1000),
  recorded_by text not null default session_user,
  recorded_at timestamptz not null default now()
);
alter table private.driver_withholding_reclassifications enable row level security;
revoke all on private.driver_withholding_reclassifications from public,anon,authenticated,service_role;
create trigger reject_withholding_reclassification_mutation
before update or delete on private.driver_withholding_reclassifications
for each row execute function private.reject_full_payout_mutation();

create or replace function private.driver_commission_position(p_driver_id uuid)
returns table (
  direct_liability numeric, manual_paid numeric, retained_withholding numeric,
  refund_credit numeric, pending numeric, deposits numeric, earned numeric
)
language sql stable set search_path = ''
as $$
  with direct as (
    select coalesce(sum(greatest(c.commission_etb - coalesce((
      select sum(f.driver_commission_reversal_etb) from public.financial_corrections f
      where f.source_payment_id = c.payment_id
    ), 0), 0)), 0) as liability
    from public.driver_commission_charges c
    join public.payments p on p.id = c.payment_id
    where c.driver_id = p_driver_id and c.status = 'active'
      and p.event = 'released'
      and (lower(replace(btrim(p.provider), ' ', '_')) in ('cash','cash_to_driver','driver_cash')
        or p.raw_payload->>'source' in ('driver_collection','admin_driver_collection')
        or c.source = 'admin_hallo_full_payout')
      and (c.source = 'admin_hallo_full_payout' or not exists (
        select 1 from public.driver_payment_confirmations z where z.payment_id = c.payment_id
      ))
  ), unpaid as (
    select coalesce(sum(t.commission_etb), 0) as liability
    from public.driver_trip_payment_results t
    where t.assigned_driver_id = p_driver_id and t.result_type = 'payment_not_received'
      and not exists (select 1 from public.driver_trip_payment_results r
        where r.order_id = t.order_id and r.result_type in ('cash_received','bank_telebirr'))
      and not exists (select 1 from public.admin_driver_payment_confirmation_events a
        where a.order_id = t.order_id)
  ), settlements as (
    select coalesce(sum(p.amount_etb) filter (where p.status = 'approved' and p.withholding_payment_id is null), 0) as manual,
      coalesce(sum(p.amount_etb) filter (where p.status = 'approved' and p.withholding_payment_id is not null
        and not exists (select 1 from private.driver_withholding_reclassifications r where r.withholding_id=p.id)), 0) as withheld,
      coalesce(sum(p.amount_etb) filter (where p.status = 'pending'), 0) as pending
    from public.driver_commission_payments p where p.driver_id = p_driver_id
  ), credits as (
    select coalesce(sum(c.amount_etb), 0) total from public.driver_commission_withholding_credits c
    where c.driver_id = p_driver_id
  )
  select direct.liability + unpaid.liability, settlements.manual,
    greatest(settlements.withheld - credits.total, 0), credits.total, settlements.pending,
    coalesce((select sum(d.amount_etb) from public.driver_commission_deposits d
      where d.driver_id = p_driver_id and d.status = 'active'), 0),
    private.driver_commission_charged_total(p_driver_id)
  from direct cross join unpaid cross join settlements cross join credits;
$$;
revoke all on function private.driver_commission_position(uuid) from public, anon, authenticated;

create or replace function private.credit_refunded_driver_withholding()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_withholding public.driver_commission_payments%rowtype;
  v_credit numeric;
begin
  if new.source_payment_id is null or new.driver_commission_reversal_etb <= 0 then
    return new;
  end if;
  if new.driver_id is not null and exists (
    select 1 from public.admin_driver_payment_confirmation_events where payment_id = new.source_payment_id
  ) then
    insert into public.driver_commission_audit(driver_id, action, actor_id, details)
    values (new.driver_id, 'commission_reversed', new.actor_id, jsonb_build_object(
      'correction_id', new.id, 'source_payment_id', new.source_payment_id,
      'refund_payment_id', new.refund_payment_id, 'amount_etb', new.driver_commission_reversal_etb,
      'correction_type', new.correction_type, 'reason', new.reason, 'calculation', 'cumulative_2_percent'));
  end if;
  select * into v_withholding from public.driver_commission_payments
    where withholding_payment_id = new.source_payment_id and status = 'approved'
      and not exists (select 1 from private.driver_withholding_reclassifications r
        where r.withholding_id=public.driver_commission_payments.id)
    for update;
  if not found then return new; end if;
  select least(new.driver_commission_reversal_etb,
    greatest(v_withholding.amount_etb - coalesce(sum(c.amount_etb), 0), 0))
  into v_credit
  from public.driver_commission_withholding_credits c
  where c.source_payment_id = new.source_payment_id;

  if v_credit > 0 then
    insert into public.driver_commission_withholding_credits
      (correction_id, source_payment_id, withholding_id, driver_id, actor_id, amount_etb)
    values (new.id, new.source_payment_id, v_withholding.id, v_withholding.driver_id, new.actor_id, v_credit);
  end if;
  return new;
end;
$$;
revoke all on function private.credit_refunded_driver_withholding() from public, anon, authenticated;

-- Maintenance only. No exposed RPC, forged Auth identity, or client EXECUTE grant.
create function private.reclassify_owner_confirmed_full_payout(
  p_tracking_id text,p_expected_gross numeric,p_expected_commission numeric,p_owner_authorization text
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  o public.orders%rowtype; p public.payments%rowtype;
  a public.admin_driver_payment_confirmation_events%rowtype;
  w public.driver_commission_payments%rowtype;
  before_wallet record; after_wallet record;
  r private.driver_withholding_reclassifications%rowtype;
begin
  if coalesce(char_length(btrim(p_owner_authorization)),0) not between 20 and 1000
     or p_expected_gross<=0 or p_expected_commission is distinct from round(p_expected_gross*0.02,2) then
    raise exception 'Explicit full-gross owner attestation and exact commission required';
  end if;
  select * into strict o from public.orders where tracking_id=p_tracking_id for update;
  select pay.* into strict p from public.payments pay
    join public.admin_driver_payment_confirmation_events e on e.payment_id=pay.id
    where pay.order_id=o.id and e.custody='hallo' for update of pay;
  select * into strict a from public.admin_driver_payment_confirmation_events where payment_id=p.id;
  select * into strict w from public.driver_commission_payments where withholding_payment_id=p.id for update;
  perform 1 from public.profiles where id=o.driver_id for update;
  if o.status<>'delivered' or p.event<>'released' or a.driver_id is distinct from o.driver_id
     or w.driver_id is distinct from o.driver_id or w.status<>'approved' or w.provider<>'escrow_withholding'
     or p.amount_etb is distinct from p_expected_gross or a.gross_etb is distinct from p_expected_gross
     or a.commission_etb is distinct from p_expected_commission or w.amount_etb is distinct from p_expected_commission
     or a.driver_net_etb is distinct from p_expected_gross-p_expected_commission
     or not exists (select 1 from public.driver_payment_confirmations c where c.payment_id=p.id
       and c.driver_id=o.driver_id and c.order_id=o.id and c.released_at is not null
       and c.commission_reversed_at is null and c.gross_etb=p_expected_gross)
  then raise exception 'Legacy payment, driver, withholding or financial evidence mismatch'; end if;
  select * into r from private.driver_withholding_reclassifications where payment_id=p.id;
  if found then
    if r.driver_id=o.driver_id and r.gross_etb=p_expected_gross and r.commission_etb=p_expected_commission
      and exists(select 1 from public.driver_full_payout_settlements s where s.payment_id=p.id
        and s.payout_etb=p_expected_gross and s.commission_etb=p_expected_commission)
      and exists(select 1 from public.driver_commission_charges c where c.payment_id=p.id
        and c.status='active' and c.source='admin_hallo_full_payout' and c.commission_etb=p_expected_commission)
    then return jsonb_build_object('tracking',p_tracking_id,'status','already_reclassified'); end if;
    raise exception 'Existing reclassification evidence mismatch';
  end if;
  if exists(select 1 from public.financial_corrections where source_payment_id=p.id)
     or exists(select 1 from public.driver_commission_withholding_credits where source_payment_id=p.id)
     or exists(select 1 from public.driver_commission_charges where payment_id=p.id)
     or exists(select 1 from public.driver_full_payout_settlements where payment_id=p.id)
  then raise exception 'Resolve prior corrections, credits or charges before reclassification'; end if;
  select * into before_wallet from private.driver_cash_wallet_state(o.driver_id);
  if before_wallet.available_deposit_etb<p_expected_commission then
    raise exception 'Insufficient available deposit for this exact reclassification';
  end if;
  insert into private.driver_withholding_reclassifications
    (payment_id,withholding_id,driver_id,gross_etb,commission_etb,deposit_before_etb,deposit_after_etb,owner_authorization)
  values(p.id,w.id,o.driver_id,p_expected_gross,p_expected_commission,before_wallet.available_deposit_etb,
    before_wallet.available_deposit_etb-p_expected_commission,btrim(p_owner_authorization));
  insert into public.driver_commission_charges(driver_id,order_id,payment_id,gross_etb,commission_etb,source)
  values(o.driver_id,o.id,p.id,p_expected_gross,p_expected_commission,'admin_hallo_full_payout');
  select * into after_wallet from private.driver_cash_wallet_state(o.driver_id);
  if after_wallet.available_deposit_etb is distinct from before_wallet.available_deposit_etb-p_expected_commission
     or after_wallet.commission_due_etb is distinct from before_wallet.commission_due_etb then
    raise exception 'Legacy full payout deposit reconciliation failed';
  end if;
  insert into public.driver_full_payout_settlements
    (payment_id,order_id,driver_id,gross_etb,payout_etb,commission_etb,driver_net_etb,
     deposit_consumed_etb,deposit_before_etb,deposit_after_etb,commission_due_after_etb,completed_at)
  values(p.id,o.id,o.driver_id,p_expected_gross,p_expected_gross,p_expected_commission,a.driver_net_etb,
    p_expected_commission,before_wallet.available_deposit_etb,after_wallet.available_deposit_etb,
    after_wallet.commission_due_etb,coalesce(o.delivered_at,a.confirmed_at));
  insert into public.driver_commission_audit(driver_id,action,actor_id,details)
  values(o.driver_id,'legacy_withholding_reclassified_to_deposit',null,
    jsonb_build_object('payment_id',p.id,'withholding_id',w.id,'order_id',o.id,
      'gross_payout_etb',p_expected_gross,'commission_etb',p_expected_commission,
      'deposit_before_etb',before_wallet.available_deposit_etb,'deposit_after_etb',after_wallet.available_deposit_etb,
      'owner_authorization',btrim(p_owner_authorization),'maintenance_executor',session_user,
      'original_approval_preserved',true,'new_bank_transfer',false));
  return jsonb_build_object('tracking',p_tracking_id,'status','reclassified','commission_etb',p_expected_commission,
    'deposit_before_etb',before_wallet.available_deposit_etb,'deposit_after_etb',after_wallet.available_deposit_etb);
end;
$$;
revoke all on function private.reclassify_owner_confirmed_full_payout(text,numeric,numeric,text)
from public,anon,authenticated,service_role;
notify pgrst,'reload schema';
commit;
