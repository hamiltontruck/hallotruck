begin;

-- An adjustment is an outstanding credit to the driver, not an external payout.
create table public.driver_commission_withholding_credits (
  correction_id uuid primary key references public.financial_corrections(id),
  source_payment_id uuid not null references public.payments(id),
  withholding_id uuid not null references public.driver_commission_payments(id),
  driver_id uuid not null references public.profiles(id),
  actor_id uuid not null references public.profiles(id),
  amount_etb numeric(14,2) not null check (amount_etb > 0),
  credited_at timestamptz not null default now()
);
create index driver_commission_withholding_credits_source_idx
  on public.driver_commission_withholding_credits(source_payment_id);
alter table public.driver_commission_withholding_credits enable row level security;
revoke all on public.driver_commission_withholding_credits from public, anon, authenticated;
grant select on public.driver_commission_withholding_credits to authenticated;
create policy driver_commission_withholding_credit_read
on public.driver_commission_withholding_credits for select to authenticated
using (driver_id = (select auth.uid()) or (select private.is_admin_or_ceo()));

-- Use one rounded cumulative commission target for Admin-confirmed payments.
-- Existing corrections and reversals on legacy payments retain their semantics.
create function private.set_confirmed_payment_commission_reversal()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_event public.admin_driver_payment_confirmation_events%rowtype;
  v_refunded numeric;
  v_reversed numeric;
begin
  select * into v_event from public.admin_driver_payment_confirmation_events
    where payment_id = new.source_payment_id;
  if not found then return new; end if;
  select coalesce(sum(amount_etb),0), coalesce(sum(driver_commission_reversal_etb),0)
    into v_refunded, v_reversed
    from public.financial_corrections where source_payment_id = new.source_payment_id;
  new.driver_commission_reversal_etb := greatest(0, v_event.commission_etb - v_reversed
    - round(greatest(0, v_event.gross_etb - v_refunded - new.amount_etb) * 0.02, 2));
  return new;
end;
$$;
revoke all on function private.set_confirmed_payment_commission_reversal() from public, anon, authenticated;
create trigger set_confirmed_payment_commission_reversal before insert on public.financial_corrections
for each row execute function private.set_confirmed_payment_commission_reversal();

-- The legacy correction routine also writes its independently rounded audit.
-- Suppress just that redundant row for new Admin confirmations. Keep the
-- separate Driver dispute audit below, with its settled order status and zero charge.
create function private.reconcile_confirmed_payment_commission_audit()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.action = 'commission_reversed' and new.details->>'calculation' is distinct from 'cumulative_2_percent' and exists (
    select 1 from public.financial_corrections c
    join public.admin_driver_payment_confirmation_events a on a.payment_id = c.source_payment_id
    where c.id::text = new.details->>'correction_id'
  ) then return null; end if;

  if new.action = 'trip_completed_unpaid_commission_accrued' and exists (
    select 1 from public.admin_driver_payment_confirmation_events a
    where a.order_id = (new.details->>'order_id')::uuid
  ) then return null; end if;
  return new;
end;
$$;
revoke all on function private.reconcile_confirmed_payment_commission_audit() from public, anon, authenticated;
create trigger reconcile_confirmed_payment_commission_audit before insert on public.driver_commission_audit
for each row execute function private.reconcile_confirmed_payment_commission_audit();

create function private.credit_refunded_driver_withholding()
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
create trigger credit_refunded_driver_withholding
after insert on public.financial_corrections
for each row execute function private.credit_refunded_driver_withholding();

create function private.driver_commission_position(p_driver_id uuid)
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
        or p.raw_payload->>'source' in ('driver_collection','admin_driver_collection'))
      and not exists (
        select 1 from public.driver_payment_confirmations z where z.payment_id = c.payment_id
      )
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
      coalesce(sum(p.amount_etb) filter (where p.status = 'approved' and p.withholding_payment_id is not null), 0) as withheld,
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

-- Preserve the existing response shapes. Only manual remittances pay direct liabilities.
create or replace function private.driver_cash_wallet_state(p_driver_id uuid)
returns table (
  deposit_total_etb numeric, approved_paid_etb numeric, cash_liability_etb numeric,
  available_deposit_etb numeric, commission_due_etb numeric
)
language sql stable set search_path = ''
as $$
  select p.deposits, p.manual_paid, p.direct_liability,
    greatest(0, p.deposits - greatest(0, p.direct_liability - p.manual_paid)),
    greatest(0, p.direct_liability - p.manual_paid - p.deposits)
  from private.driver_commission_position(p_driver_id) p;
$$;

create or replace function public.my_driver_commission_summary()
returns table(balance_etb numeric, charged_etb numeric, approved_paid_etb numeric, pending_etb numeric, blocked boolean)
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  return query select w.commission_due_etb, p.earned, p.manual_paid + p.retained_withholding,
    p.pending, w.commission_due_etb > 0.005
  from private.driver_commission_position(v_actor) p
  cross join private.driver_cash_wallet_state(v_actor) w;
end;
$$;

create or replace function public.driver_commission_balance(p_driver_id uuid)
returns numeric language plpgsql security definer set search_path = ''
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' and p_driver_id is distinct from auth.uid() then
    perform private.require_active_leadership('driver_commission_balance');
  end if;
  return (select w.commission_due_etb from private.driver_cash_wallet_state(p_driver_id) w);
end;
$$;

create or replace function public.driver_financial_summary(p_driver_id uuid)
returns table(completed_trips bigint, gross_released_etb numeric, commission_charged_etb numeric,
  commission_paid_etb numeric, admin_deposit_etb numeric, available_deposit_etb numeric, commission_due_etb numeric)
language plpgsql security definer set search_path = ''
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' and p_driver_id is distinct from auth.uid() then
    perform private.require_active_leadership('driver_financial_summary');
  end if;
  return query select
    (select count(*) from public.orders o where o.driver_id = p_driver_id and o.status = 'delivered'),
    greatest(coalesce((select sum(case when t.event = 'released' then t.amount_etb
      when t.event = 'refunded' then -t.amount_etb else 0 end)
      from public.payments t join public.orders o on o.id = t.order_id
      where o.driver_id = p_driver_id), 0), 0),
    p.earned, p.manual_paid + p.retained_withholding, p.deposits,
    w.available_deposit_etb, w.commission_due_etb
  from private.driver_commission_position(p_driver_id) p
  cross join private.driver_cash_wallet_state(p_driver_id) w;
end;
$$;

revoke all on function public.my_driver_commission_summary() from public, anon;
grant execute on function public.my_driver_commission_summary() to authenticated, service_role;
revoke all on function public.driver_commission_balance(uuid) from public, anon;
grant execute on function public.driver_commission_balance(uuid) to authenticated, service_role;
revoke all on function public.driver_financial_summary(uuid) from public, anon;
grant execute on function public.driver_financial_summary(uuid) to authenticated, service_role;

alter function public.admin_finance_v3_report(text,text,text,text,text,text,text,text,integer,integer)
  rename to admin_finance_v3_report_before_592;
revoke all on function public.admin_finance_v3_report_before_592(text,text,text,text,text,text,text,text,integer,integer)
  from public, anon, authenticated;

create function public.admin_finance_v3_report(
  p_range text default '30d', p_provider text default null,
  p_driver_query text default null, p_customer_query text default null,
  p_route_query text default null, p_truck_query text default null,
  p_search text default null, p_event text default null, p_page integer default 1, p_page_size integer default 50
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_report jsonb;
  v_balances jsonb;
begin
  if private.is_admin_or_ceo() is not true then
    raise exception 'Admin or CEO access required' using errcode = '42501';
  end if;
  v_report := public.admin_finance_v3_report_before_592(p_range, p_provider, p_driver_query, p_customer_query,
    p_route_query, p_truck_query, p_search, p_event, p_page, p_page_size);
  with drivers as (
    select driver_id from public.driver_commission_charges
    union select driver_id from public.driver_payment_confirmations
    union select driver_id from public.driver_commission_payments
    union select driver_id from public.driver_commission_deposits
    union select assigned_driver_id from public.driver_trip_payment_results where commission_etb > 0
  )
  select jsonb_build_object(
    'commissionEarned', coalesce(sum(p.earned), 0),
    'commissionPaid', coalesce(sum(p.manual_paid + p.retained_withholding), 0),
    'commissionCredited', coalesce(sum(p.refund_credit), 0),
    'outstandingCommission', coalesce(sum(greatest(0, p.direct_liability - p.manual_paid - p.deposits)), 0),
    'availableDriverDeposits', coalesce(sum(greatest(0, p.deposits - greatest(0, p.direct_liability - p.manual_paid))), 0)
  ) into v_balances
  from drivers d cross join lateral private.driver_commission_position(d.driver_id) p;
  return jsonb_set(
    jsonb_set(v_report, '{summary}', (v_report->'summary') || v_balances),
    '{signals,depositMismatch}', to_jsonb((v_balances->>'outstandingCommission')::numeric > 0)
  );
end;
$$;
revoke all on function public.admin_finance_v3_report(text,text,text,text,text,text,text,text,integer,integer) from public, anon;
grant execute on function public.admin_finance_v3_report(text,text,text,text,text,text,text,text,integer,integer) to authenticated;

-- Keep the established reversal and release implementations. The wrappers
-- align their locks with creation and confirmation before calling them.
create function private.lock_order_for_admin_payment(p_payment_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if private.is_admin_or_ceo() is not true then
    raise exception 'Admin or CEO access required' using errcode = '42501';
  end if;
  perform 1 from public.orders o
    where o.id = (select p.order_id from public.payments p where p.id = p_payment_id)
    for update;
end;
$$;
revoke all on function private.lock_order_for_admin_payment(uuid) from public, anon, authenticated;

alter function public.admin_reverse_payment(uuid,numeric,text,text,uuid) rename to admin_reverse_payment_before_592;
revoke all on function public.admin_reverse_payment_before_592(uuid,numeric,text,text,uuid) from public, anon, authenticated;
create function public.admin_reverse_payment(p_payment_id uuid, p_amount_etb numeric, p_reason text,
  p_correction_type text, p_request_key uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
begin
  perform private.lock_order_for_admin_payment(p_payment_id);
  return public.admin_reverse_payment_before_592(p_payment_id, p_amount_etb, p_reason, p_correction_type, p_request_key);
end;
$$;
revoke all on function public.admin_reverse_payment(uuid,numeric,text,text,uuid) from public, anon;
grant execute on function public.admin_reverse_payment(uuid,numeric,text,text,uuid) to authenticated;

alter function public.admin_update_payment_event(uuid,public.payment_event) rename to admin_update_payment_event_before_592;
revoke all on function public.admin_update_payment_event_before_592(uuid,public.payment_event) from public, anon, authenticated;
create function public.admin_update_payment_event(p_payment_id uuid, p_event public.payment_event)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform private.lock_order_for_admin_payment(p_payment_id);
  perform public.admin_update_payment_event_before_592(p_payment_id, p_event);
end;
$$;
revoke all on function public.admin_update_payment_event(uuid,public.payment_event) from public, anon;
grant execute on function public.admin_update_payment_event(uuid,public.payment_event) to authenticated;

alter function public.admin_release_confirmed_driver_payment(uuid) rename to admin_release_confirmed_driver_payment_before_592;
revoke all on function public.admin_release_confirmed_driver_payment_before_592(uuid) from public, anon, authenticated;
create function public.admin_release_confirmed_driver_payment(p_payment_id uuid)
returns text language plpgsql security definer set search_path = ''
as $$
begin
  perform private.lock_order_for_admin_payment(p_payment_id);
  return public.admin_release_confirmed_driver_payment_before_592(p_payment_id);
end;
$$;
revoke all on function public.admin_release_confirmed_driver_payment(uuid) from public, anon;
grant execute on function public.admin_release_confirmed_driver_payment(uuid) to authenticated;

alter function public.admin_review_customer_payment(uuid,boolean,text) rename to admin_review_customer_payment_before_592;
revoke all on function public.admin_review_customer_payment_before_592(uuid,boolean,text) from public, anon, authenticated;
create function public.admin_review_customer_payment(p_payment_id uuid, p_approve boolean, p_rejection_reason text default null)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform private.lock_order_for_admin_payment(p_payment_id);
  perform public.admin_review_customer_payment_before_592(p_payment_id, p_approve, p_rejection_reason);
end;
$$;
revoke all on function public.admin_review_customer_payment(uuid,boolean,text) from public, anon;
grant execute on function public.admin_review_customer_payment(uuid,boolean,text) to authenticated;

-- A Driver can dispute an Admin confirmation, but cannot create a second
-- positive result or turn that dispute into another payment or commission.
alter function public.driver_record_trip_payment_result(uuid,text,numeric,text) rename to driver_record_trip_payment_result_before_592;
revoke all on function public.driver_record_trip_payment_result_before_592(uuid,text,numeric,text) from public, anon, authenticated;
create function public.driver_record_trip_payment_result(
  p_order_id uuid, p_result_type text, p_amount_collected numeric default null, p_note text default null
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_order public.orders%rowtype;
  v_result uuid;
begin
  if v_actor is null then raise exception 'Driver sign-in required' using errcode = '42501'; end if;
  select * into v_order from public.orders where id = p_order_id and driver_id = v_actor for update;
  if not found then raise exception 'Only the assigned driver may report this trip' using errcode = '42501'; end if;
  if not exists (select 1 from public.admin_driver_payment_confirmation_events e where e.order_id = p_order_id) then
    return public.driver_record_trip_payment_result_before_592(p_order_id, p_result_type, p_amount_collected, p_note);
  end if;

  perform private.require_driver_workspace_access(p_order_id, null, v_actor);
  if v_order.status <> 'delivered' or v_order.delivered_at is null
     or not exists (select 1 from public.profiles p where p.id = v_actor and p.role::text = 'driver') then
    raise exception 'An assigned driver and completed delivery are required' using errcode = '42501';
  end if;
  if p_result_type is distinct from 'payment_not_received' then
    raise exception 'Admin already confirmed payment; report a dispute instead';
  end if;
  if exists (select 1 from public.driver_trip_payment_results t
    where t.order_id = p_order_id and t.result_type = 'payment_not_received') then
    raise exception 'Payment dispute was already recorded';
  end if;
  insert into public.driver_trip_payment_results (order_id, assigned_driver_id, result_type,
    amount_collected, payment_method, completed_at, actor_id, note)
  values (p_order_id, v_actor, 'payment_not_received', 0, 'none', v_order.delivered_at, v_actor,
    nullif(btrim(coalesce(p_note, '')), '')) returning id into v_result;
  return v_result;
end;
$$;
revoke all on function public.driver_record_trip_payment_result(uuid,text,numeric,text) from public, anon;
grant execute on function public.driver_record_trip_payment_result(uuid,text,numeric,text) to authenticated;

create function private.clear_admin_settled_dispute_commission()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.result_type = 'payment_not_received' and exists (
    select 1 from public.admin_driver_payment_confirmation_events e where e.order_id = new.order_id
  ) then
    new.commission_etb := 0;
    new.driver_gross_etb := 0;
    new.driver_net_etb := 0;
    new.deposit_consumed_etb := 0;
    select w.available_deposit_etb, w.available_deposit_etb, w.commission_due_etb
    into new.deposit_before_etb, new.deposit_after_etb, new.commission_due_after_etb
    from private.driver_cash_wallet_state(new.assigned_driver_id) w;
  end if;
  return new;
end;
$$;
revoke all on function private.clear_admin_settled_dispute_commission() from public, anon, authenticated;
-- Alphabetical order makes this run after the legacy unpaid commission trigger.
create trigger zz_clear_admin_settled_dispute_commission
before insert on public.driver_trip_payment_results
for each row execute function private.clear_admin_settled_dispute_commission();

-- The legacy per-payment Driver endpoints also acquire the order first.
create function private.lock_order_for_driver_payment(p_payment_id uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_order_id uuid;
begin
  select o.id into v_order_id from public.orders o
    where o.id = (select p.order_id from public.payments p where p.id = p_payment_id)
      and o.driver_id = auth.uid()
    for update;
  if not found then
    raise exception 'Only the assigned driver may report this payment' using errcode = '42501';
  end if;
  return v_order_id;
end;
$$;
revoke all on function private.lock_order_for_driver_payment(uuid) from public, anon, authenticated;

alter function public.driver_confirm_verified_payment(uuid) rename to driver_confirm_verified_payment_before_592;
revoke all on function public.driver_confirm_verified_payment_before_592(uuid) from public, anon, authenticated;
create function public.driver_confirm_verified_payment(p_payment_id uuid)
returns text language plpgsql security definer set search_path = ''
as $$
begin
  perform private.lock_order_for_driver_payment(p_payment_id);
  return public.driver_confirm_verified_payment_before_592(p_payment_id);
end;
$$;
revoke all on function public.driver_confirm_verified_payment(uuid) from public, anon;
grant execute on function public.driver_confirm_verified_payment(uuid) to authenticated;

alter function public.driver_report_payment_not_received(uuid,text) rename to driver_report_payment_not_received_before_592;
revoke all on function public.driver_report_payment_not_received_before_592(uuid,text) from public, anon, authenticated;
create function public.driver_report_payment_not_received(
  p_payment_id uuid,
  p_reason text default 'Payment not received or could not be confirmed by the assigned driver'
) returns text language plpgsql security definer set search_path = ''
as $$
declare
  v_order_id uuid := private.lock_order_for_driver_payment(p_payment_id);
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if char_length(v_reason) not between 3 and 500 then
    raise exception 'Give a reason of 3 to 500 characters for the unconfirmed payment';
  end if;
  if exists (select 1 from public.admin_driver_payment_confirmation_events a where a.payment_id = p_payment_id) then
    perform public.driver_record_trip_payment_result(v_order_id, 'payment_not_received', null, v_reason);
    return 'payment_not_received';
  end if;
  return public.driver_report_payment_not_received_before_592(p_payment_id, p_reason);
end;
$$;
revoke all on function public.driver_report_payment_not_received(uuid,text) from public, anon;
grant execute on function public.driver_report_payment_not_received(uuid,text) to authenticated;

-- Some existing schemas lack the legacy trip commission audit trigger.
-- Record the settled dispute explicitly regardless of that installation history.
create function private.audit_confirmed_payment_dispute()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.result_type = 'payment_not_received' and exists (
    select 1 from public.admin_driver_payment_confirmation_events a where a.order_id = new.order_id
  ) then
    insert into public.driver_commission_audit (driver_id, action, actor_id, details)
    values (new.assigned_driver_id, 'admin_settled_payment_disputed', new.actor_id, jsonb_build_object(
      'order_id', new.order_id, 'result_id', new.id, 'commission_etb', new.commission_etb,
      'payment_status', (select o.payment_status from public.orders o where o.id = new.order_id)));
  end if;
  return new;
end;
$$;
revoke all on function private.audit_confirmed_payment_dispute() from public, anon, authenticated;
create trigger audit_confirmed_payment_dispute after insert on public.driver_trip_payment_results
for each row execute function private.audit_confirmed_payment_dispute();

notify pgrst, 'reload schema';
commit;
