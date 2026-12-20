begin;

-- Prospective only: prior net/withholding settlements are immutable and unchanged.
create table public.driver_full_payout_settlements (
  payment_id uuid primary key references public.admin_driver_payment_confirmation_events(payment_id),
  order_id uuid not null unique references public.orders(id),
  driver_id uuid not null references public.profiles(id),
  gross_etb numeric(14,2) not null check (gross_etb > 0),
  payout_etb numeric(14,2) not null,
  commission_etb numeric(14,2) not null,
  driver_net_etb numeric(14,2) not null,
  deposit_consumed_etb numeric(14,2) not null check (deposit_consumed_etb >= 0),
  deposit_before_etb numeric(14,2) not null,
  deposit_after_etb numeric(14,2) not null,
  commission_due_after_etb numeric(14,2) not null,
  completed_at timestamptz not null,
  settled_at timestamptz not null default now(),
  check (payout_etb = gross_etb and commission_etb = round(gross_etb * 0.02,2)
    and driver_net_etb = gross_etb - commission_etb)
);
alter table public.driver_full_payout_settlements enable row level security;
revoke all on public.driver_full_payout_settlements from public, anon, authenticated;
grant select on public.driver_full_payout_settlements to authenticated;
create policy driver_full_payout_read on public.driver_full_payout_settlements
for select to authenticated using (driver_id = (select auth.uid()) or (select private.is_admin_or_ceo()));
create function private.reject_full_payout_mutation() returns trigger
language plpgsql set search_path = '' as $$
begin raise exception 'Full payout settlement history is immutable'; end;
$$;
revoke all on function private.reject_full_payout_mutation() from public,anon,authenticated;
create trigger reject_full_payout_mutation before update or delete on public.driver_full_payout_settlements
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

create or replace function public.admin_confirm_driver_payment(
  p_order_id uuid, p_driver_id uuid, p_payment_id uuid, p_custody text,
  p_amount_etb numeric, p_method text, p_transaction_id text, p_receipt_path text, p_reason text
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_order public.orders%rowtype;
  v_payment public.payments%rowtype;
  v_audit public.admin_driver_payment_confirmation_events%rowtype;
  v_method text := lower(btrim(p_method));
  v_reference text := lower(btrim(p_transaction_id));
  v_reason text := btrim(p_reason);
  v_commission numeric := round(p_amount_etb * 0.02, 2);
  v_prefix text;
  v_request_id uuid;
  v_receipt_object_id uuid;
begin
  if private.is_admin_or_ceo() is not true then
    raise exception 'Admin or CEO access required' using errcode = '42501';
  end if;
  if p_custody is null or p_custody not in ('hallo', 'driver')
     or p_amount_etb is null or p_amount_etb not between 0.25 and 999999999999.99
     or p_amount_etb <> round(p_amount_etb, 2)
     or v_method is null or v_method not in ('cash', 'telebirr', 'cbe', 'awash_bank',
       'bank_of_abyssinia', 'dashen_bank', 'coop_bank_oromia', 'mpesa')
     or coalesce(char_length(v_reference), 0) not between 1 and 120
     or coalesce(char_length(v_reason), 0) not between 3 and 500 then
    raise exception 'Invalid confirmation details' using errcode = '22023';
  end if;

  v_prefix := v_actor::text || '/admin-driver-payment/' || p_order_id::text || '/';
  if p_receipt_path is null or left(p_receipt_path, length(v_prefix)) <> v_prefix
     or substr(p_receipt_path, length(v_prefix) + 1) !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|png|webp|pdf)$' then
    raise exception 'Invalid Admin confirmation receipt path';
  end if;
  v_request_id := split_part(substr(p_receipt_path, length(v_prefix) + 1), '.', 1)::uuid;

  -- All payment writers take the order lock before an existing payment lock.
  select * into strict v_order from public.orders where id = p_order_id for update;
  if p_payment_id is not null then
    select * into strict v_payment from public.payments
      where id = p_payment_id and order_id = p_order_id for update;
  end if;
  if v_order.status <> 'delivered' or p_driver_id is null
     or v_order.driver_id is distinct from p_driver_id then
    raise exception 'Delivered order and current driver assignment required';
  end if;

  select * into v_audit from public.admin_driver_payment_confirmation_events
  where request_id = v_request_id or (method = v_method and transaction_id = v_reference);
  if found then
    if v_audit.request_id = v_request_id and v_audit.method = v_method
       and v_audit.transaction_id = v_reference
       and v_audit.order_id = p_order_id and v_audit.driver_id = p_driver_id
       and (p_payment_id is null or v_audit.payment_id = p_payment_id)
       and v_audit.actor_id = v_actor and v_audit.custody = p_custody
       and v_audit.gross_etb = p_amount_etb and v_audit.receipt_path = p_receipt_path
       and v_audit.reason = v_reason then
      return v_audit.payment_id;
    end if;
    raise exception 'Transaction already confirmed' using errcode = '23505';
  end if;

  -- The FK protects committed receipt metadata even if cleanup races a confirmation.
  select object.id into v_receipt_object_id
  from storage.objects object
  where object.bucket_id = 'driver-commission-receipts' and object.name = p_receipt_path
    and object.metadata->>'mimetype' in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')
    and case when object.metadata->>'size' ~ '^[0-9]{1,10}$'
      then (object.metadata->>'size')::numeric between 1 and 5242880 else false end
  for key share;
  if not found then
    raise exception 'Admin confirmation receipt is required';
  end if;

  if exists (
    select 1 from public.driver_trip_payment_results result
    where result.order_id = p_order_id and result.result_type = 'payment_not_received'
      and result.commission_etb > 0
  ) then
    raise exception 'Resolve the unpaid-trip commission before confirming this payment';
  end if;

  if p_payment_id is not null then
    if private.effective_payment_amount(p_payment_id) is distinct from p_amount_etb
       or exists (select 1 from public.driver_payment_confirmations c where c.payment_id = p_payment_id
         and (c.driver_id is distinct from p_driver_id or c.order_id is distinct from p_order_id
           or c.gross_etb is distinct from p_amount_etb or c.released_at is not null
           or c.commission_reversed_at is not null))
       or exists (
      select 1
      from public.driver_payment_confirmation_events e
      where e.payment_id = p_payment_id
        and (
          p_custody is distinct from 'hallo'
          or e.confirmation_type is distinct from 'payment_confirmed'
          or e.order_id is distinct from p_order_id
          or e.assigned_driver_id is distinct from p_driver_id
          or e.actor_id is distinct from p_driver_id
          or e.confirmed_amount_etb is distinct from p_amount_etb
        )
    )
       or exists (select 1 from public.admin_driver_payment_confirmation_events where payment_id = p_payment_id) then
      raise exception 'Payment already confirmed, disputed, or amount changed';
    end if;
  end if;

  if p_payment_id is not null and private.is_external_payment_reference(v_payment.provider, v_payment.provider_ref)
    and (not exists (
      select 1 from private.payment_reference_registry registry
      where registry.provider_key = private.payment_reference_provider_key(v_payment.provider)
        and registry.reference_key = private.payment_reference_key(v_payment.provider_ref)
        and registry.canonical_payment_id = p_payment_id
        and not registry.legacy_conflict
    ) or private.has_generic_bank_reference_conflict(
      private.payment_reference_provider_key(v_payment.provider),
      private.payment_reference_key(v_payment.provider_ref), p_payment_id
    )) then
    raise exception 'Reconcile the existing transaction reference before confirming payment' using errcode = '23505';
  end if;

  if not private.is_admin_or_ceo() then
    raise exception 'Admin or CEO access required' using errcode = '42501';
  end if;

  if p_custody = 'hallo' then
    if p_amount_etb is distinct from v_order.price_etb then
      raise exception 'Full payout must equal the complete order invoice';
    end if;
    if v_method <> 'cash' then
      perform private.lock_finance_reference(v_method, v_reference);
    end if;
    if v_method <> 'cash' and (exists (
      select 1 from private.payment_reference_registry registry
      where registry.provider_key = v_method and registry.reference_key = v_reference
    ) or private.has_generic_bank_reference_conflict(v_method, v_reference, null)) then
      raise exception 'Payout reference already registered for a payment' using errcode = '23505';
    end if;

    if p_payment_id is null or v_payment.event <> 'held_escrow'
       or lower(replace(btrim(v_payment.provider), ' ', '_')) in ('cash', 'driver_cash', 'cash_to_driver')
       or coalesce(v_payment.raw_payload->>'source', '') = 'driver_collection'
       or exists (select 1 from public.driver_commission_charges where payment_id = p_payment_id) then
      raise exception 'A verified HALLO escrow payment is required';
    end if;

    -- Existing deployments may still calculate commission on the original gross.
    -- Leave corrected and unallocated refunds to the reconciliation workflow.
    if exists (
      select 1 from public.financial_corrections where source_payment_id = p_payment_id
    ) or exists (
      select 1 from public.payments refund
      where refund.order_id = p_order_id and refund.event = 'refunded'
        and not exists (
          select 1 from public.financial_corrections correction
          where correction.refund_payment_id = refund.id
        )
    ) then
      raise exception 'Reconcile refunds before confirming this escrow payment';
    end if;

    -- This existing table feeds financial reporting. The separate events table
    -- above records who actually confirmed the payment.
    insert into public.driver_payment_confirmations (payment_id, order_id, driver_id, confirmed_at)
    values (p_payment_id, p_order_id, p_driver_id, now())
    on conflict (payment_id) do nothing;
    perform public.admin_update_payment_event(p_payment_id, 'released');
    -- Gross payout is confirmed here; the audit trigger charges the Driver's
    -- deposit once. Never create an escrow_withholding remittance as well.

  else
    if p_payment_id is null then
      if p_amount_etb is distinct from v_order.price_etb or exists (
        select 1 from public.payments where order_id = p_order_id
      ) then
        raise exception 'A new direct collection must match the full invoice and have no prior payments';
      end if;
      -- The canonical registry trigger arbitrates exact provider/reference races.
      -- Legacy generic Bank entries are ambiguous, so reject a matching reference
      -- before inserting a new bank-specific payment.
      if v_method not in ('cash', 'telebirr', 'mpesa') and exists (
        select 1 from private.payment_reference_registry registry
        where registry.provider_key in ('bank', v_method) and registry.reference_key = v_reference
      ) then
        raise exception 'Transaction already registered for another payment' using errcode = '23505';
      end if;
      insert into public.payments (order_id, provider, provider_ref, amount_etb, event, raw_payload)
      values (p_order_id, case when v_method = 'cash' then 'cash_to_driver' else v_method end,
        v_reference, p_amount_etb, 'released', jsonb_build_object('source', 'admin_driver_collection'))
      returning * into v_payment;
      perform public.recompute_order_payment_status(p_order_id);
    elsif v_payment.event <> 'released'
       or not (case
         when lower(replace(btrim(v_payment.provider), ' ', '_')) in ('cash','cash_to_driver','driver_cash')
           then v_method = 'cash'
         when private.payment_reference_provider_key(v_payment.provider) = 'bank'
           then v_method in ('cbe','awash_bank','bank_of_abyssinia','dashen_bank','coop_bank_oromia')
         else v_method = private.payment_reference_provider_key(v_payment.provider)
       end)
       or (v_method <> 'cash' and private.payment_reference_key(v_payment.provider_ref) is distinct from v_reference)
       or not exists (
         select 1 from public.driver_commission_charges
         where payment_id = p_payment_id and driver_id = p_driver_id and status = 'active'
           and gross_etb = p_amount_etb and commission_etb = v_commission
       ) then
      raise exception 'An existing direct payment must match the active driver commission charge';
    end if;

    if p_payment_id is null then
      -- Cash may already have a charge from the canonical payment trigger.
      insert into public.driver_commission_charges
        (driver_id, order_id, payment_id, gross_etb, commission_etb, source)
      values (p_driver_id, p_order_id, v_payment.id, p_amount_etb, v_commission, 'admin_driver_collection')
      on conflict (payment_id) do nothing;
    end if;
  end if;

  insert into public.admin_driver_payment_confirmation_events
    (payment_id, order_id, driver_id, actor_id, custody, gross_etb, commission_etb, driver_net_etb,
     method, transaction_id, reason, receipt_path, request_id, receipt_object_id, original_provider_reference)
  values (v_payment.id, p_order_id, p_driver_id, v_actor, p_custody, p_amount_etb, v_commission,
    p_amount_etb - v_commission, v_method, v_reference, v_reason, p_receipt_path,
    v_request_id, v_receipt_object_id, v_payment.provider_ref);
  return v_payment.id;
end;
$$;


create function private.charge_admin_full_payout() returns trigger
language plpgsql security definer set search_path = '' as $$
declare before_wallet record; after_wallet record;
begin
  if new.custody <> 'hallo' then return new; end if;
  perform 1 from public.profiles where id = new.driver_id for update;
  if not exists (select 1 from public.payments p
    join public.driver_payment_confirmations c on c.payment_id = p.id
    where p.id = new.payment_id and p.order_id = new.order_id and p.event = 'released'
      and c.driver_id = new.driver_id and c.released_at is not null
      and c.commission_reversed_at is null and c.gross_etb = new.gross_etb)
    or exists (select 1 from public.driver_commission_payments
      where withholding_payment_id = new.payment_id)
    or exists (select 1 from public.driver_commission_charges where payment_id = new.payment_id) then
    raise exception 'Full payout requires one released payment and no prior commission settlement';
  end if;
  select * into before_wallet from private.driver_cash_wallet_state(new.driver_id);
  insert into public.driver_commission_charges
    (driver_id,order_id,payment_id,gross_etb,commission_etb,source)
  values (new.driver_id,new.order_id,new.payment_id,new.gross_etb,new.commission_etb,'admin_hallo_full_payout');
  select * into after_wallet from private.driver_cash_wallet_state(new.driver_id);
  insert into public.driver_full_payout_settlements
    (payment_id,order_id,driver_id,gross_etb,payout_etb,commission_etb,driver_net_etb,
     deposit_consumed_etb,deposit_before_etb,deposit_after_etb,commission_due_after_etb,completed_at)
  values (new.payment_id,new.order_id,new.driver_id,new.gross_etb,new.gross_etb,
    new.commission_etb,new.driver_net_etb,
    greatest(before_wallet.available_deposit_etb-after_wallet.available_deposit_etb,0),
    before_wallet.available_deposit_etb,after_wallet.available_deposit_etb,after_wallet.commission_due_etb,
    coalesce((select delivered_at from public.orders where id=new.order_id),new.confirmed_at));
  insert into public.driver_commission_audit(driver_id,action,actor_id,details)
  values (new.driver_id,'admin_full_payout_deposit_commission',new.actor_id,
    jsonb_build_object('payment_id',new.payment_id,'order_id',new.order_id,
      'gross_payout_etb',new.gross_etb,'commission_etb',new.commission_etb,
      'deposit_before_etb',before_wallet.available_deposit_etb,
      'deposit_after_etb',after_wallet.available_deposit_etb,
      'commission_due_after_etb',after_wallet.commission_due_etb));
  return new;
end;
$$;
revoke all on function private.charge_admin_full_payout() from public,anon,authenticated;
create trigger charge_admin_full_payout after insert on public.admin_driver_payment_confirmation_events
for each row execute function private.charge_admin_full_payout();

create or replace function public.admin_subject_trip_finance(
  p_driver_id uuid, p_truck_id uuid, p_from date, p_through date
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_start timestamptz := p_from::timestamp at time zone 'Africa/Addis_Ababa';
  v_end timestamptz := (p_through + 1)::timestamp at time zone 'Africa/Addis_Ababa';
  v_result jsonb;
  v_subject jsonb;
begin
  perform private.require_active_leadership('admin_subject_trip_finance');
  if (p_driver_id is null) = (p_truck_id is null)
     or (p_from is null) <> (p_through is null) or p_from > p_through then
    raise exception 'Select one subject and a valid date range' using errcode = '22023';
  end if;
  if p_driver_id is not null then
    select jsonb_build_object('name', p.full_name, 'registration', p.created_at,
      'approval', case when registration.status = 'approved' then registration.reviewed_at end,
      'approval_status', p.driver_status, 'ownership', org.name)
    into v_subject
    from public.profiles p
    left join public.partner_driver_ownership owner on owner.driver_id = p.id
    left join public.partner_organizations org on org.id = owner.partner_id
    left join public.partner_driver_registrations registration on registration.id = owner.registration_id
    where p.id = p_driver_id and p.role::text = 'driver';
  else
    select jsonb_build_object('name', plate_number, 'registration', created_at)
    into v_subject from public.trucks where id = p_truck_id;
  end if;
  if v_subject is null then raise exception 'Subject not found'; end if;

  with linked_orders as materialized (
    select o.*, (p_driver_id is not null and o.driver_id = p_driver_id
                or p_truck_id is not null and o.truck_id = p_truck_id) as current_match,
           exists (
             select 1 from public.order_assignment_history h where h.order_id = o.id and h.action = 'reassign'
               and ((p_driver_id is not null and h.old_driver_id is distinct from h.new_driver_id)
                 or (p_truck_id is not null and h.old_truck_id is distinct from h.new_truck_id))
           ) as changed_assignment
    from public.orders o
    where (p_driver_id is not null and o.driver_id = p_driver_id)
       or (p_truck_id is not null and o.truck_id = p_truck_id)
       or exists (select 1 from public.order_assignment_history h where h.order_id = o.id
         and (p_driver_id in (h.old_driver_id, h.new_driver_id) or p_truck_id in (h.old_truck_id, h.new_truck_id)))
  ), trip_dates as (
    select *, case status::text when 'delivered' then delivered_at
        when 'cancelled' then cancelled_at else accepted_at end as period_date
    from linked_orders
  ), trip_totals as (
    select count(*) as trips,
      count(*) filter (where status::text = 'delivered' and current_match) as completed,
      count(*) filter (where status::text in ('accepted', 'in_transit') and current_match) as active,
      count(*) filter (where status::text = 'cancelled') as cancelled,
      sum(price_etb) filter (where status::text = 'delivered' and current_match and not changed_assignment) as completed_freight_etb
    from trip_dates where p_from is null or (period_date >= v_start and period_date < v_end)
  ), ledger_rows as (
    select p.event::text as event, p.amount_etb, p.id
    from public.payments p join linked_orders o on o.id = p.order_id
    where (o.current_match and not o.changed_assignment or (
      p_driver_id is not null and exists (
        select 1 from public.driver_trip_payment_results r
        where r.payment_id = p.id and r.assigned_driver_id = p_driver_id
      )
    ))
      and (p_from is null or (coalesce(p.reviewed_at, p.created_at) >= v_start
        and coalesce(p.reviewed_at, p.created_at) < v_end))
  ), ledger_totals as (
    select sum(amount_etb) filter (where event in ('held_escrow', 'released')) as collected_etb,
      sum(amount_etb) filter (where event = 'held_escrow') as held_etb,
      sum(amount_etb) filter (where event = 'released') as released_etb,
      sum(amount_etb) filter (where event = 'refunded') as refund_etb
    from ledger_rows
  ), driver_result_rows as (
    select r.order_id,r.assigned_driver_id,r.result_type,r.amount_collected,
      r.driver_net_etb,r.deposit_consumed_etb,r.collected_at
    from public.driver_trip_payment_results r
    where not exists (select 1 from public.driver_full_payout_settlements s where s.order_id=r.order_id)
    union all
    select s.order_id,s.driver_id,'bank_telebirr',0,s.driver_net_etb,s.deposit_consumed_etb,s.settled_at
    from public.driver_full_payout_settlements s
  ), driver_results as (
    select sum(r.amount_collected) filter (where r.result_type = 'cash_received') as confirmed_driver_cash_etb,
      sum(r.driver_net_etb) as recorded_driver_net_etb,
      sum(r.deposit_consumed_etb) as recorded_deposit_applied_etb
    from driver_result_rows r join linked_orders o on o.id = r.order_id
    where r.result_type in ('cash_received', 'bank_telebirr')
      and (r.assigned_driver_id = p_driver_id or (p_truck_id is not null and o.current_match and not o.changed_assignment))
      and (p_from is null or (r.collected_at >= v_start and r.collected_at < v_end))
  ), accruals as (
    select sum(a.commission_etb) filter (
        where p_from is null or (a.commission_accrued_at >= v_start and a.commission_accrued_at < v_end)
      ) as effective_commission_etb,
      sum(a.driver_net_etb) filter (where a.released_at is not null and
        (p_from is null or (a.released_at >= v_start and a.released_at < v_end))
      ) as recorded_net_released_etb,
      sum(a.driver_net_etb) filter (where a.released_at is null and
        (p_from is null or (a.commission_accrued_at >= v_start and a.commission_accrued_at < v_end))
      ) as recorded_net_awaiting_release_etb
    from public.admin_platform_commission_accruals() a join linked_orders o on o.id = a.order_id
    where a.driver_id = p_driver_id or (p_truck_id is not null and o.current_match and not o.changed_assignment)
  ), commission_submissions as (
    select sum(amount_etb) filter (where status = 'approved'
        and (p_from is null or (reviewed_at >= v_start and reviewed_at < v_end))) as verified_commission_paid_etb,
      sum(amount_etb) filter (where status = 'pending'
        and (p_from is null or (submitted_at >= v_start and submitted_at < v_end))) as pending_commission_etb
    from public.driver_commission_payments where driver_id = p_driver_id
  ), reconciliation as (
    select sum(c.amount_etb) filter (where c.correction_type = 'legacy_refund_restoration') as refund_restored_etb,
      sum(c.driver_commission_reversal_etb) as commission_reversals_etb
    from public.financial_corrections c join linked_orders o on o.id = c.order_id
    where o.current_match and not o.changed_assignment
      and (p_from is null or (c.created_at >= v_start and c.created_at < v_end))
  )
  select jsonb_build_object('subject', v_subject, 'trips', to_jsonb(t), 'ledger', to_jsonb(l),
    'driver', to_jsonb(d), 'commission', to_jsonb(a) || to_jsonb(s) || to_jsonb(r),
    'lifetime_commission_outstanding_etb',
      case when p_driver_id is not null then (select summary.commission_due_etb from public.driver_financial_summary(p_driver_id) summary) end,
    'unresolved_attribution', (select count(*) from linked_orders where not current_match or changed_assignment))
  into v_result
  from trip_totals t cross join ledger_totals l cross join driver_results d
  cross join accruals a cross join commission_submissions s cross join reconciliation r;
  return v_result;
end;
$$;

revoke all on function public.admin_subject_trip_finance(uuid,uuid,date,date) from public, anon;
grant execute on function public.admin_subject_trip_finance(uuid,uuid,date,date) to authenticated;

notify pgrst,'reload schema';
commit;
