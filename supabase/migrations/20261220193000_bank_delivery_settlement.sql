begin;

-- Fail closed if the protected Admin reconciliation baseline is absent.
do $baseline$
declare signature text;
begin
  foreach signature in array array[
    'public.driver_record_trip_payment_result_before_592(uuid,text,numeric,text)',
    'public.admin_review_customer_payment_before_592(uuid,boolean,text)',
    'public.driver_confirm_verified_payment_before_592(uuid)',
    'public.admin_release_confirmed_driver_payment_before_592(uuid)'
  ] loop
    if pg_catalog.to_regprocedure(signature) is null then
      raise exception 'Required Admin reconciliation baseline is missing: %', signature;
    end if;
  end loop;
end;
$baseline$;

-- Only cash receivables create a driver debt. Bank reports use the existing
-- immutable outstanding -> positive history and never overwrite payment status.
-- Some deployed installations no longer have the legacy unpaid-debt triggers.
-- Narrow triggers only where they already exist; never resurrect removed debt logic.
do $triggers$
declare trigger_name text;
begin
  foreach trigger_name in array array['prepare_unpaid_trip_commission','audit_unpaid_trip_commission'] loop
    if exists (select 1 from pg_catalog.pg_trigger
      where tgrelid = 'public.driver_trip_payment_results'::regclass
        and tgname = trigger_name and not tgisinternal) then
      execute format('drop trigger %I on public.driver_trip_payment_results', trigger_name);
      execute format('create trigger %I %s insert on public.driver_trip_payment_results '
        'for each row when (new.payment_method <> ''bank_telebirr'') '
        'execute function private.%I()', trigger_name,
        case when trigger_name = 'prepare_unpaid_trip_commission' then 'before' else 'after' end,
        trigger_name);
    end if;
  end loop;
end;
$triggers$;

-- A report can attest only to the specific payment the driver saw. A new
-- payment created after delivery needs its own driver confirmation.
create table private.pending_bank_reports (
  payment_id uuid primary key references public.payments(id) on delete cascade,
  order_id uuid not null,
  actor_id uuid not null,
  amount_etb numeric not null,
  provider text not null,
  provider_ref text,
  note text,
  reported_at timestamptz not null default now()
);
revoke all on private.pending_bank_reports from public, anon, authenticated;

-- Project a driver's payment-specific confirmation onto the trip ledger.
-- Release remains an explicit Admin action through the existing guarded RPC.
create function private.record_bank_entitlement() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  trip public.orders%rowtype;
  fee numeric := round(new.confirmed_amount_etb * 0.02, 2);
begin
  select * into trip from public.orders where id = new.order_id for update;
  if trip.selected_payment_method is distinct from 'bank_telebirr'
     or trip.status <> 'delivered' or trip.driver_id is distinct from new.actor_id
     or new.confirmed_amount_etb <> trip.price_etb
     or not exists (
       select 1 from public.payments p where p.id = new.payment_id
         and p.order_id = trip.id and p.event = 'held_escrow'
         and private.effective_payment_amount(p.id) = trip.price_etb
         and lower(replace(btrim(p.provider),' ','_')) not in ('cash','driver_cash','cash_to_driver','')
     ) then return new;
  end if;

  -- The accrual trigger calculates the canonical split. The release RPC
  -- reuses this row by payment_id and stamps released_at only on release.
  insert into public.driver_payment_confirmations(payment_id, order_id, driver_id, confirmed_at)
  values (new.payment_id, trip.id, trip.driver_id, new.confirmed_at)
  on conflict (payment_id) do nothing;

  insert into public.driver_trip_payment_results(
    order_id, assigned_driver_id, actor_id, payment_id, result_type, payment_method,
    amount_collected, collected_at, completed_at, commission_etb, driver_gross_etb,
    driver_net_etb, deposit_before_etb, deposit_after_etb, commission_due_after_etb, note
  )
  select trip.id, trip.driver_id, new.actor_id, new.payment_id, 'bank_telebirr', 'bank_telebirr',
    trip.price_etb, new.confirmed_at, trip.delivered_at, fee, trip.price_etb,
    trip.price_etb - fee, w.available_deposit_etb, w.available_deposit_etb, w.commission_due_etb,
    coalesce(r.note, pending.note)
  from private.driver_cash_wallet_state(trip.driver_id) w
  left join public.driver_trip_payment_results r on r.order_id = trip.id
    and r.result_type = 'payment_not_received' and r.payment_method = 'bank_telebirr'
    and r.assigned_driver_id = trip.driver_id
  left join private.pending_bank_reports pending on pending.payment_id = new.payment_id
  where r.id is not null or pending.payment_id is not null
  on conflict (order_id) where result_type in ('cash_received','bank_telebirr') do nothing;
  return new;
end;
$$;
revoke all on function private.record_bank_entitlement() from public, anon, authenticated;
create trigger record_bank_entitlement after insert on public.driver_payment_confirmation_events
for each row when (new.confirmation_type = 'payment_confirmed')
execute function private.record_bank_entitlement();

create function private.save_bank_report(p_id uuid, p_note text default null) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  insert into private.pending_bank_reports(payment_id,order_id,actor_id,amount_etb,provider,provider_ref,note)
  select p.id, o.id, auth.uid(), p.amount_etb, p.provider, p.provider_ref, nullif(btrim(p_note),'')
  from public.payments p join public.orders o on o.id = p.order_id
  where p.id = p_id and p.event in ('initiated','held_escrow')
    and o.status = 'delivered' and o.driver_id = auth.uid()
    and o.selected_payment_method = 'bank_telebirr' and o.price_etb > 0
    and p.amount_etb = o.price_etb and private.effective_payment_amount(p.id) = o.price_etb
    and lower(replace(btrim(p.provider),' ','_')) not in ('cash','driver_cash','cash_to_driver','')
  on conflict (payment_id) do update set
    order_id = excluded.order_id, actor_id = excluded.actor_id, amount_etb = excluded.amount_etb,
    provider = excluded.provider, provider_ref = excluded.provider_ref, reported_at = now();
  return found;
end;
$$;
revoke all on function private.save_bank_report(uuid,text) from public, anon, authenticated;

create function private.match_bank_report(p_id uuid) returns void
language sql security definer set search_path = '' as $$
  insert into public.driver_payment_confirmation_events(
    order_id, assigned_driver_id, payment_id, confirmation_type, confirmed_amount_etb,
    provider, provider_ref, actor_id
  )
  select o.id, o.driver_id, p.id, 'payment_confirmed', o.price_etb,
    p.provider, p.provider_ref, r.actor_id
  from public.payments p
  join public.orders o on o.id = p.order_id
  join private.pending_bank_reports r on r.order_id = o.id and r.payment_id = p.id
  where p.id = p_id and p.event = 'held_escrow' and o.status = 'delivered'
    and o.selected_payment_method = 'bank_telebirr' and r.actor_id = o.driver_id
    and r.amount_etb = p.amount_etb and r.provider = p.provider
    and r.provider_ref is not distinct from p.provider_ref
    and lower(replace(btrim(p.provider),' ','_')) not in ('cash','driver_cash','cash_to_driver','')
    and private.effective_payment_amount(p.id) = o.price_etb and o.price_etb > 0
  on conflict (payment_id, confirmation_type) do nothing;

  delete from private.pending_bank_reports r using public.payments p
  where p.id = p_id and r.payment_id = p.id and p.event <> 'initiated';
$$;
revoke all on function private.match_bank_report(uuid) from public, anon, authenticated;

create function private.match_verified_bank_payment() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.match_bank_report(new.id);
  return new;
end;
$$;
revoke all on function private.match_verified_bank_payment() from public, anon, authenticated;
create trigger match_verified_bank_payment after update of event on public.payments
for each row when (new.event <> 'initiated' and old.event = 'initiated')
execute function private.match_verified_bank_payment();

-- Preserve the public #592/#593 authorization and Admin-settlement wrapper.
create or replace function public.driver_record_trip_payment_result_before_592(
  p_order_id uuid,
  p_result_type text,
  p_amount_collected numeric default null,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_driver uuid;
  v_status public.order_status;
  v_total numeric;
  v_method text;
  v_delivered_at timestamptz;
  v_payment uuid;
  v_commission numeric := 0;
  v_available_before numeric := 0;
  v_available_after numeric := 0;
  v_consumed numeric := 0;
  v_due_before numeric := 0;
  v_due_after numeric := 0;
  v_verified_available numeric := 0;
  v_verified_due numeric := 0;
  v_id uuid;
begin
  perform private.require_driver_workspace_access(p_order_id,null,auth.uid());
  if v_actor is null then
    raise exception 'Driver sign-in required';
  end if;

  select
    trip_order.driver_id,
    trip_order.status,
    coalesce(trip_order.price_etb, 0),
    trip_order.selected_payment_method,
    trip_order.delivered_at
  into
    v_driver,
    v_status,
    v_total,
    v_method,
    v_delivered_at
  from public.orders trip_order
  where trip_order.id = p_order_id
  for update;

  if not found then raise exception 'Order not found'; end if;
  if v_driver is distinct from v_actor then
    raise exception 'Only the database-assigned driver may report this trip';
  end if;
  if not exists (
    select 1
    from public.profiles profile
    where profile.id = v_actor
      and profile.role::text = 'driver'
  ) then
    raise exception 'Driver role required';
  end if;
  if v_status <> 'delivered' or v_delivered_at is null then
    raise exception 'Finish the trip before reporting payment';
  end if;
  if p_result_type is null or p_result_type not in ('cash_received','bank_telebirr','payment_not_received') then
    raise exception 'Unsupported payment result';
  end if;
  if v_method = 'bank_telebirr' then
    if p_result_type = 'cash_received' then
      raise exception 'Customer selected Bank / Telebirr for this order';
    end if;
    select id into v_id from public.driver_trip_payment_results
      where order_id = p_order_id and assigned_driver_id = v_actor
      order by created_at, result_type desc limit 1;
    if found then return v_id; end if;

    if p_result_type = 'bank_telebirr' and v_total > 0
       and coalesce(p_amount_collected, v_total) = v_total then
      -- Do not guess between multiple pending receipts.
      select (array_agg(p.id))[1] into v_payment
      from public.payments p
      where p.order_id = p_order_id and p.event in ('initiated','held_escrow')
        and lower(replace(btrim(p.provider),' ','_')) not in ('cash','driver_cash','cash_to_driver','')
        and private.effective_payment_amount(p.id) = v_total
      having count(*) = 1;
    end if;

    -- Already verified receipts need only a positive result. Pending reports
    -- retain the outstanding snapshot even after a later verification.
    if v_payment is not null and private.save_bank_report(v_payment, p_note) then
      perform private.match_bank_report(v_payment);
      select id into v_id from public.driver_trip_payment_results
      where order_id = p_order_id and payment_id = v_payment and result_type = 'bank_telebirr';
      if found then return v_id; end if;
    end if;

    insert into public.driver_trip_payment_results(
      order_id, assigned_driver_id, actor_id, payment_id, result_type, payment_method,
      completed_at, note, deposit_before_etb, deposit_after_etb, commission_due_after_etb
    )
    select p_order_id, v_driver, v_actor, v_payment, 'payment_not_received', 'bank_telebirr',
      v_delivered_at, nullif(btrim(p_note), ''), w.available_deposit_etb,
      w.available_deposit_etb, w.commission_due_etb
    from private.driver_cash_wallet_state(v_driver) w
    returning id into v_id;

    return v_id;
  end if;
  if exists (
    select 1
    from public.driver_trip_payment_results result
    where result.order_id = p_order_id
      and result.result_type in ('cash_received', 'bank_telebirr')
  ) then
    raise exception 'Payment result already confirmed for this order';
  end if;

  select wallet.available_deposit_etb, wallet.commission_due_etb
  into v_available_before, v_due_before
  from private.driver_cash_wallet_state(v_driver) wallet;

  v_available_before := coalesce(v_available_before, 0);
  v_due_before := coalesce(v_due_before, 0);

  if p_result_type = 'payment_not_received' then
    if exists (
      select 1
      from public.driver_trip_payment_results result
      where result.order_id = p_order_id
        and result.result_type = 'payment_not_received'
    ) then
      raise exception 'Payment not received was already recorded';
    end if;

    insert into public.driver_trip_payment_results (
      order_id,
      assigned_driver_id,
      result_type,
      amount_collected,
      payment_method,
      completed_at,
      actor_id,
      note,
      deposit_before_etb,
      deposit_after_etb,
      commission_due_after_etb
    ) values (
      p_order_id,
      v_driver,
      'payment_not_received',
      0,
      'none',
      v_delivered_at,
      v_actor,
      nullif(btrim(coalesce(p_note, '')), ''),
      v_available_before,
      v_available_before,
      v_due_before
    )
    returning id into v_id;

    update public.orders
    set payment_status = 'unpaid'
    where id = p_order_id;

    insert into public.driver_commission_audit (
      driver_id,
      action,
      actor_id,
      details
    ) values (
      v_driver,
      'trip_completed_payment_outstanding',
      v_actor,
      jsonb_build_object(
        'order_id', p_order_id,
        'result_id', v_id,
        'completed_at', v_delivered_at,
        'payment_status', 'outstanding',
        'available_deposit_etb', v_available_before,
        'commission_due_etb', v_due_before
      )
    );

    return v_id;
  end if;

  if p_result_type = 'cash_received' then
    if v_method <> 'cash' then
      raise exception 'Customer selected Bank / Telebirr for this order';
    end if;
    if p_amount_collected is null or abs(p_amount_collected - v_total) > 0.005 then
      raise exception 'Exact collected amount must be ETB %', v_total;
    end if;

    insert into public.payments (
      order_id,
      provider,
      amount_etb,
      event,
      raw_payload
    ) values (
      p_order_id,
      'cash_to_driver',
      v_total,
      'released',
      jsonb_build_object(
        'source', 'driver_finish_trip',
        'collection_method', 'cash',
        'collected_by', v_actor,
        'collected_at', now()
      )
    )
    returning id into v_payment;

    v_commission := round(v_total * 0.02, 2);
    v_consumed := least(v_available_before, v_commission);
    v_available_after := greatest(0, v_available_before - v_commission);
    v_due_after := v_due_before + greatest(0, v_commission - v_available_before);

    select wallet.available_deposit_etb, wallet.commission_due_etb
    into v_verified_available, v_verified_due
    from private.driver_cash_wallet_state(v_driver) wallet;

    if abs(coalesce(v_verified_available, 0) - v_available_after) > 0.005
      or abs(coalesce(v_verified_due, 0) - v_due_after) > 0.005
    then
      raise exception 'Driver commission reconciliation failed';
    end if;

    insert into public.driver_trip_payment_results (
      order_id,
      assigned_driver_id,
      payment_id,
      result_type,
      amount_collected,
      payment_method,
      collected_at,
      completed_at,
      actor_id,
      note,
      commission_etb,
      driver_gross_etb,
      driver_net_etb,
      deposit_before_etb,
      deposit_consumed_etb,
      deposit_after_etb,
      commission_due_after_etb
    ) values (
      p_order_id,
      v_driver,
      v_payment,
      'cash_received',
      v_total,
      'cash',
      now(),
      v_delivered_at,
      v_actor,
      nullif(btrim(coalesce(p_note, '')), ''),
      v_commission,
      v_total,
      v_total - v_commission,
      v_available_before,
      v_consumed,
      v_available_after,
      v_due_after
    )
    returning id into v_id;

    insert into public.driver_commission_audit (
      driver_id,
      action,
      actor_id,
      details
    ) values (
      v_driver,
      'trip_completed_cash_received',
      v_actor,
      jsonb_build_object(
        'order_id', p_order_id,
        'payment_id', v_payment,
        'result_id', v_id,
        'gross_etb', v_total,
        'commission_etb', v_commission,
        'deposit_before_etb', v_available_before,
        'deposit_consumed_etb', v_consumed,
        'available_deposit_etb', v_available_after,
        'commission_due_etb', v_due_after
      )
    );

    perform public.recompute_order_payment_status(p_order_id);
    return v_id;
  end if;

  raise exception 'Customer selected Cash for this order';
end;
$function$;

create or replace function public.driver_finish_trip(
  p_order_id uuid,
  p_recipient_name text,
  p_delivery_note text,
  p_photo_path text,
  p_signature_path text,
  p_result_type text,
  p_amount_collected numeric default null,
  p_payment_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_driver uuid;
  v_status public.order_status;
  v_result_id uuid;
begin
  perform private.require_driver_workspace_access(p_order_id,null,auth.uid());
  if v_actor is null then raise exception 'Driver sign-in required'; end if;

  select driver_id, status
  into v_driver, v_status
  from public.orders
  where id = p_order_id
  for update;

  if not found then raise exception 'Order not found'; end if;
  if v_driver is distinct from v_actor then
    raise exception 'Only the database-assigned driver may finish this trip';
  end if;
  if not exists (
    select 1 from public.profiles
    where id = v_actor and role::text = 'driver'
  ) then raise exception 'Driver role required'; end if;

  if v_status = 'delivered' then
    select r.id into v_result_id from public.driver_trip_payment_results r
    join public.delivery_proofs d on d.order_id = r.order_id
    where r.order_id = p_order_id and r.actor_id = v_actor
      and d.recipient_name = btrim(p_recipient_name) and d.photo_path = p_photo_path
      and d.signature_path = p_signature_path
      and d.delivery_note is not distinct from nullif(btrim(p_delivery_note),'')
      and r.note is not distinct from nullif(btrim(p_payment_note),'')
      and (r.result_type = p_result_type or
           (r.payment_method = 'bank_telebirr' and p_result_type = 'bank_telebirr'))
      and (r.result_type <> 'cash_received' or r.amount_collected = p_amount_collected)
    order by r.created_at, r.result_type desc limit 1;
    if found then return v_result_id; end if;
  end if;
  if nullif(btrim(p_recipient_name), '') is null or p_photo_path = p_signature_path then
    raise exception 'Invalid delivery proof';
  end if;
  if v_status = 'delivered'
    or exists (select 1 from public.delivery_proofs where order_id = p_order_id)
    or exists (select 1 from public.driver_trip_payment_results where order_id = p_order_id)
  then
    raise exception 'This trip was already completed';
  end if;
  if v_status <> 'in_transit' then raise exception 'Trip must be in transit'; end if;

  perform public.submit_delivery_proof(
    p_order_id,
    p_recipient_name,
    p_delivery_note,
    p_photo_path,
    p_signature_path
  );

  select public.driver_record_trip_payment_result(
    p_order_id,
    p_result_type,
    p_amount_collected,
    p_payment_note
  ) into v_result_id;

  return v_result_id;
end;
$function$;

-- Preserve the public #592/#593 authorization and Admin-settlement wrapper.
create or replace function public.admin_review_customer_payment_before_592(
  p_payment_id uuid,
  p_approve boolean,
  p_rejection_reason text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_event public.payment_event;
  v_order_id uuid;
  v_order_status public.order_status;
  v_order_total numeric;
  v_payment_amount numeric;
  v_source text;
  v_collection_method text;
  v_receipt_path text;
  v_reason text := nullif(btrim(coalesce(p_rejection_reason, '')), '');
  v_driver_collection boolean;
  v_committed_excluding_current numeric;
begin
  if not (select private.is_admin_or_ceo()) then
    raise exception 'Admin or CEO access required';
  end if;

  -- Same order-first lock as driver_finish_trip, including concurrent retries.
  perform 1 from public.orders o
  where o.id = (select p.order_id from public.payments p where p.id = p_payment_id)
  for update;

  select payment.event, payment.order_id, payment.amount_etb,
         coalesce(payment.raw_payload ->> 'source', ''),
         lower(coalesce(payment.raw_payload ->> 'collection_method', '')),
         payment.receipt_path,
         driver_order.status, coalesce(driver_order.price_etb, 0)
    into v_event, v_order_id, v_payment_amount, v_source,
         v_collection_method, v_receipt_path, v_order_status, v_order_total
  from public.payments payment
  join public.orders driver_order on driver_order.id = payment.order_id
  where payment.id = p_payment_id
  for update of payment, driver_order;

  if not found then raise exception 'Payment not found'; end if;
  if p_approve and v_event in ('held_escrow','released') then return; end if;
  if v_event <> 'initiated' then raise exception 'Only initiated payments can be reviewed'; end if;

  v_driver_collection := v_source = 'driver_collection';

  if p_approve then
    if v_driver_collection and v_order_status <> 'delivered' then
      raise exception 'Driver-reported payment can only be verified after delivery';
    end if;

    if not v_driver_collection
      and nullif(btrim(coalesce(v_receipt_path, '')), '') is null then
      raise exception 'Payment evidence is required before approval';
    end if;

    select coalesce(sum(
      case
        when payment.event in ('held_escrow', 'released') then payment.amount_etb
        when payment.event = 'refunded' then -payment.amount_etb
        else 0
      end
    ), 0)
    into v_committed_excluding_current
    from public.payments payment
    where payment.order_id = v_order_id
      and payment.id <> p_payment_id;

    if v_committed_excluding_current + v_payment_amount > v_order_total + 0.005 then
      raise exception 'Approval exceeds the remaining invoice balance by ETB %',
        round(v_committed_excluding_current + v_payment_amount - v_order_total, 2);
    end if;

    update public.payments
    set event = case
          when v_driver_collection and v_collection_method = 'cash'
            then 'released'::public.payment_event
          else 'held_escrow'::public.payment_event
        end,
        reviewed_by = v_actor,
        reviewed_at = now(),
        rejection_reason = null
    where id = p_payment_id;
  else
    if v_reason is null or char_length(v_reason) < 5 then
      raise exception 'Write a rejection reason of at least 5 characters';
    end if;
    if char_length(v_reason) > 500 then
      raise exception 'Rejection reason must be 500 characters or fewer';
    end if;

    update public.payments
    set event = 'failed', reviewed_by = v_actor, reviewed_at = now(), rejection_reason = v_reason
    where id = p_payment_id;

    update public.customer_dispatch_requests
    set status = 'expired', updated_at = now()
    where order_id = v_order_id and status = 'requested';
  end if;

  perform public.recompute_order_payment_status(v_order_id);
end;
$function$;

-- Preserve the public #592/#593 authorization and Admin-settlement wrapper.
create or replace function public.driver_confirm_verified_payment_before_592(p_payment_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_order_id uuid;
  v_assigned_driver uuid;
  v_event public.payment_event;
  v_provider text;
  v_provider_ref text;
  v_effective_amount numeric;
  v_order_status public.order_status;
begin
  if v_actor is null then raise exception 'Driver sign-in required'; end if;

  -- Same order-first lock as driver_finish_trip, including concurrent retries.
  perform 1 from public.orders o
  where o.id = (select p.order_id from public.payments p where p.id = p_payment_id)
  and o.driver_id = v_actor for update;

  select
    payment.order_id,
    driver_order.driver_id,
    payment.event,
    payment.provider,
    payment.provider_ref,
    private.effective_payment_amount(payment.id),
    driver_order.status
  into
    v_order_id,
    v_assigned_driver,
    v_event,
    v_provider,
    v_provider_ref,
    v_effective_amount,
    v_order_status
  from public.payments payment
  join public.orders driver_order on driver_order.id = payment.order_id
  where payment.id = p_payment_id
  for update of payment, driver_order;

  if not found then raise exception 'Payment not found'; end if;
  if v_assigned_driver is distinct from v_actor then
    raise exception 'Only the database-assigned driver can confirm this payment';
  end if;
  if not exists (
    select 1
    from public.profiles profile
    where profile.id = v_actor and profile.role::text = 'driver'
  ) then
    raise exception 'Driver role required';
  end if;
  if v_order_status <> 'delivered' then
    raise exception 'Finish the trip before confirming payment';
  end if;
  perform private.require_driver_workspace_access(v_order_id,null,v_actor);
  if v_event = 'initiated' then
    if private.save_bank_report(p_payment_id) then
      return 'reported_waiting_admin_verification';
    end if;
  end if;
  if v_event in ('released','held_escrow') and exists (
    select 1 from public.driver_payment_confirmation_events e
    where e.payment_id = p_payment_id and e.actor_id = v_actor
      and e.confirmation_type = 'payment_confirmed'
  ) then
    if v_event = 'released' then
      if not exists (
        select 1 from public.driver_payment_confirmations c
        where c.payment_id = p_payment_id and c.driver_id = v_actor
          and c.released_at is not null and c.commission_reversed_at is null
      ) then raise exception 'Missing driver settlement evidence'; end if;
      return 'already_released';
    end if;
    return 'confirmed_waiting_admin_release';
  end if;
  if v_event <> 'held_escrow' then
    raise exception 'Only a Held Escrow payment can be confirmed';
  end if;
  if coalesce(v_effective_amount, 0) <= 0 then
    raise exception 'Corrected payment has no remaining value to confirm';
  end if;
  if lower(btrim(coalesce(v_provider, ''))) in (
    'cash', 'cash_to_driver', 'driver_cash'
  ) then
    raise exception 'Cash received by the driver must use the cash collection workflow';
  end if;
  if exists (
    select 1
    from public.driver_payment_confirmation_events event
    where event.payment_id = p_payment_id
      and event.confirmation_type = 'payment_confirmed'
  ) then
    raise exception 'This payment was already confirmed by the assigned driver';
  end if;

  begin
    insert into public.driver_payment_confirmation_events (
      order_id, assigned_driver_id, payment_id, confirmation_type,
      confirmed_amount_etb, provider, provider_ref, actor_id
    ) values (
      v_order_id, v_assigned_driver, p_payment_id, 'payment_confirmed',
      round(v_effective_amount, 2), v_provider, v_provider_ref, v_actor
    );
  exception when unique_violation then
    raise exception 'This payment was already confirmed by the assigned driver';
  end;

  return 'confirmed_waiting_admin_release';
end;
$function$;

-- Preserve the public #592/#593 authorization and Admin-settlement wrapper.
create or replace function public.admin_release_confirmed_driver_payment_before_592(p_payment_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_result text;
  v_event public.payment_event;
  v_order_status public.order_status;
  v_has_confirmation boolean;
begin
  if not (select private.is_admin_or_ceo()) then
    raise exception 'Admin or CEO access required';
  end if;

  -- Same order-first lock as driver_finish_trip, including concurrent retries.
  perform 1 from public.orders o
  where o.id = (select p.order_id from public.payments p where p.id = p_payment_id)
  for update;

  select payment.event, driver_order.status,
         exists (
           select 1 from public.driver_payment_confirmation_events confirmation
           where confirmation.payment_id = payment.id
             and confirmation.order_id = payment.order_id
             and confirmation.assigned_driver_id = driver_order.driver_id
             and confirmation.actor_id = driver_order.driver_id
             and confirmation.confirmation_type = 'payment_confirmed'
         )
    into v_event, v_order_status, v_has_confirmation
  from public.payments payment
  join public.orders driver_order on driver_order.id = payment.order_id
  where payment.id = p_payment_id;

  if not found then raise exception 'Payment not found'; end if;
  if v_event = 'released' then
    v_result := 'already_released';
  else
    if v_order_status <> 'delivered' then
      raise exception 'Payment can only be released after the order is delivered';
    end if;
    if v_event <> 'held_escrow' then
      raise exception 'Only a Held Escrow payment can be released';
    end if;
    if not v_has_confirmation then
      raise exception 'Assigned driver confirmation is required before releasing this payment';
    end if;
    if not public.release_confirmed_driver_payment_internal(p_payment_id) then
      raise exception 'Payment release failed invoice or state validation';
    end if;

    v_result := 'released';
  end if;

  if not v_has_confirmation or not exists (
    select 1 from public.payments p
    join public.driver_payment_confirmations c on c.payment_id = p.id and c.order_id = p.order_id
    join public.orders o on o.id = p.order_id and o.driver_id = c.driver_id
    where p.id = p_payment_id and p.event = 'released' and c.released_at is not null
      and c.commission_reversed_at is null and c.gross_etb > 0
      and c.gross_etb = c.commission_etb + c.driver_net_etb
  ) then raise exception 'Missing driver settlement evidence'; end if;
  return v_result;
end;
$function$;


create or replace function public.sync_cash_driver_commission_charge()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  order_driver uuid;
  v_driver_collection boolean := coalesce(new.raw_payload ->> 'source', '') = 'driver_collection';
  v_cash_provider boolean := lower(replace(btrim(new.provider), ' ', '_')) in ('cash', 'cash_to_driver', 'driver_cash');
begin
  if v_driver_collection and not v_cash_provider and new.event = 'released'
     and exists (select 1 from public.orders o where o.id = new.order_id
                 and o.selected_payment_method = 'bank_telebirr') then
    return new;
  end if;
  if v_driver_collection or v_cash_provider then
    select o.driver_id into order_driver
    from public.orders o
    where o.id = new.order_id;

    if new.event = 'released' and order_driver is not null then
      insert into public.driver_commission_charges(
        driver_id, order_id, payment_id, gross_etb, commission_etb, status, source, updated_at
      ) values (
        order_driver,
        new.order_id,
        new.id,
        new.amount_etb,
        round(new.amount_etb * 0.02, 2),
        'active',
        case when v_driver_collection then 'driver_collection' else 'cash_to_driver' end,
        now()
      )
      on conflict(payment_id) do update set
        driver_id = excluded.driver_id,
        gross_etb = excluded.gross_etb,
        commission_etb = excluded.commission_etb,
        status = 'active',
        source = excluded.source,
        updated_at = now();
    elsif new.event in ('refunded', 'failed') then
      update public.driver_commission_charges
      set status = 'reversed', updated_at = now()
      where payment_id = new.id;
    end if;
  end if;
  return new;
end;
$$;

notify pgrst, 'reload schema';
commit;
