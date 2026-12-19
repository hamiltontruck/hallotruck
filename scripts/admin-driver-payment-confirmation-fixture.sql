\set ON_ERROR_STOP on
-- Run only in a fresh disposable database. Existing dependencies are represented
-- by minimal fixtures, with the actual financial routines loaded below.
create role anon;
create role authenticated;
create schema private;
create schema auth;
create schema storage;
create role service_role;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as
  $$ select current_setting('fixture.actor', true)::uuid $$;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (bucket_id text, name text, metadata jsonb,
  id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now());
create function auth.role() returns text language sql stable as $$ select 'authenticated'::text $$;
\ir admin-driver-payment-confirmation-schema.sql

-- The fixture runner loads the existing transition and financial trigger before
-- loading the candidate migration and executing the cases below.
\i :transition_sql
\ir ../supabase/migrations/20261203211722_admin_delivery_completion_exception.sql
do $$
begin
  assert to_regprocedure('private.effective_payment_amount(uuid)') is null;
end;
$$;
\ir ../supabase/migrations/20261215190000_admin_driver_payment_confirmation.sql
\ir ../supabase/migrations/20261215190100_admin_driver_payment_reconciliation.sql

create temporary table qa593_before as
select oid, pg_get_functiondef(oid) as definition, proacl
from pg_proc
where oid in (
  to_regprocedure('public.admin_confirm_driver_payment(uuid,uuid,uuid,text,numeric,text,text,text,text)'),
  to_regprocedure('public.admin_delivery_reconciliation_report(integer,integer)')
);

begin;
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
       or exists (select 1 from public.driver_payment_confirmations where payment_id = p_payment_id)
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
    values (p_payment_id, p_order_id, p_driver_id, now());
    perform public.admin_update_payment_event(p_payment_id, 'released');
    insert into public.driver_commission_payments
      (driver_id, provider, transaction_id, amount_etb, receipt_path, status, reviewed_by, reviewed_at, withholding_payment_id)
    values (p_driver_id, 'escrow_withholding', 'admin-withholding:' || p_payment_id::text,
      v_commission, p_receipt_path, 'approved', v_actor, now(), p_payment_id);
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

notify pgrst, 'reload schema';
create or replace function public.admin_delivery_reconciliation_report(
  p_page integer default 1,
  p_page_size integer default 50
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_page integer := greatest(coalesce(p_page, 1), 1);
  v_page_size integer := case when coalesce(p_page_size, 50) = 100 then 100 else 50 end;
  v_total bigint := 0;
  v_total_pages integer := 1;
  v_summary jsonb := '{}'::jsonb;
  v_rows jsonb := '[]'::jsonb;
begin
  if auth.uid() is null or not (select private.is_admin_or_ceo()) then
    raise exception 'Admin or CEO access required';
  end if;

  with classified as (
    select
      o.id,
      o.tracking_id,
      o.pickup_address,
      o.dropoff_address,
      o.delivered_at,
      (
        exists (
          select 1 from public.delivery_proofs dp
          where dp.order_id = o.id
        )
        or exists (
          select 1
          from public.admin_delivery_completions adc
          where adc.order_id = o.id
            and nullif(btrim(adc.photo_path), '') is not null
            and nullif(btrim(adc.signature_path), '') is not null
        )
      ) as has_proof,
      exists(select 1 from public.driver_trip_payment_results pr where pr.order_id = o.id) as has_trip_payment_result
    from public.orders o
    where o.status = 'delivered'
  ), labeled as (
    select *,
      (not has_proof) as missing_proof,
      (not has_trip_payment_result) as missing_trip_payment_result,
      ((not has_proof) and (delivered_at is null or delivered_at >= timestamptz '2026-08-16T18:17:11.000Z')) as current_missing_proof,
      ((not has_trip_payment_result) and (delivered_at is null or delivered_at >= timestamptz '2026-08-28T18:15:40.000Z')) as current_missing_trip_payment_result
    from classified
  ), final as (
    select *,
      (missing_proof or missing_trip_payment_result) as anomaly,
      (current_missing_proof or current_missing_trip_payment_result) as current_workflow_defect,
      ((missing_proof or missing_trip_payment_result) and not (current_missing_proof or current_missing_trip_payment_result)) as legitimate_legacy
    from labeled
  )
  select jsonb_build_object(
    'deliveredTotal', count(*),
    'anomalyTotal', count(*) filter (where anomaly),
    'deliveredWithoutProof', count(*) filter (where missing_proof),
    'deliveredWithoutTripPaymentResult', count(*) filter (where missing_trip_payment_result),
    'currentWithoutProof', count(*) filter (where current_missing_proof),
    'currentWithoutTripPaymentResult', count(*) filter (where current_missing_trip_payment_result),
    'legitimateLegacy', count(*) filter (where legitimate_legacy),
    'currentWorkflowDefects', count(*) filter (where current_workflow_defect)
  ), count(*) filter (where anomaly)
  into v_summary, v_total
  from final;

  v_total_pages := greatest(1, ceil(v_total::numeric / v_page_size)::integer);
  v_page := least(v_page, v_total_pages);

  with classified as (
    select
      o.id,
      o.tracking_id,
      o.pickup_address,
      o.dropoff_address,
      o.delivered_at,
      (
        exists (
          select 1 from public.delivery_proofs dp
          where dp.order_id = o.id
        )
        or exists (
          select 1
          from public.admin_delivery_completions adc
          where adc.order_id = o.id
            and nullif(btrim(adc.photo_path), '') is not null
            and nullif(btrim(adc.signature_path), '') is not null
        )
      ) as has_proof,
      exists(select 1 from public.driver_trip_payment_results pr where pr.order_id = o.id) as has_trip_payment_result
    from public.orders o
    where o.status = 'delivered'
  ), labeled as (
    select *,
      (not has_proof) as missing_proof,
      (not has_trip_payment_result) as missing_trip_payment_result,
      ((not has_proof) and (delivered_at is null or delivered_at >= timestamptz '2026-08-16T18:17:11.000Z')) as current_missing_proof,
      ((not has_trip_payment_result) and (delivered_at is null or delivered_at >= timestamptz '2026-08-28T18:15:40.000Z')) as current_missing_trip_payment_result
    from classified
  ), final as (
    select *,
      (missing_proof or missing_trip_payment_result) as anomaly,
      (current_missing_proof or current_missing_trip_payment_result) as current_workflow_defect,
      ((missing_proof or missing_trip_payment_result) and not (current_missing_proof or current_missing_trip_payment_result)) as legitimate_legacy
    from labeled
  ), page_rows as (
    select *
    from final
    where anomaly
    order by delivered_at desc nulls last, id desc
    offset (v_page - 1) * v_page_size
    limit v_page_size
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id,
    'tracking_id', tracking_id,
    'pickup_address', pickup_address,
    'dropoff_address', dropoff_address,
    'delivered_at', delivered_at,
    'hasProof', has_proof,
    'hasTripPaymentResult', has_trip_payment_result,
    'missingProof', missing_proof,
    'missingTripPaymentResult', missing_trip_payment_result,
    'currentWorkflowDefect', current_workflow_defect,
    'legitimateLegacy', legitimate_legacy
  ) order by delivered_at desc nulls last, id desc), '[]'::jsonb)
  into v_rows
  from page_rows;

  return jsonb_build_object(
    'summary', v_summary,
    'page', v_page,
    'pageSize', v_page_size,
    'total', v_total,
    'totalPages', v_total_pages,
    'rows', v_rows
  );
end;
$$;

revoke all on function public.admin_delivery_reconciliation_report(integer, integer) from public, anon;
grant execute on function public.admin_delivery_reconciliation_report(integer, integer) to authenticated;
rollback;

do $qa$
begin
  assert not exists (
    select 1 from qa593_before b
    left join pg_proc p on p.oid = b.oid
    where p.oid is null
       or pg_get_functiondef(p.oid) is distinct from b.definition
       or p.proacl is distinct from b.proacl
  ), 'PR 593 rollback changed baseline functions';
  assert to_regprocedure(
    'public.admin_delivery_reconciliation_report(integer,integer)'
  ) is not distinct from (
    select oid::regprocedure from qa593_before
    where definition like '%FUNCTION public.admin_delivery_reconciliation_report(%'
  ), 'Delivery report rollback mismatch';
  raise notice 'PASS PR 593 atomic rollback';
end;
$qa$;
drop table qa593_before;

begin;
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
       or exists (select 1 from public.driver_payment_confirmations where payment_id = p_payment_id)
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
    values (p_payment_id, p_order_id, p_driver_id, now());
    perform public.admin_update_payment_event(p_payment_id, 'released');
    insert into public.driver_commission_payments
      (driver_id, provider, transaction_id, amount_etb, receipt_path, status, reviewed_by, reviewed_at, withholding_payment_id)
    values (p_driver_id, 'escrow_withholding', 'admin-withholding:' || p_payment_id::text,
      v_commission, p_receipt_path, 'approved', v_actor, now(), p_payment_id);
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

notify pgrst, 'reload schema';
create or replace function public.admin_delivery_reconciliation_report(
  p_page integer default 1,
  p_page_size integer default 50
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_page integer := greatest(coalesce(p_page, 1), 1);
  v_page_size integer := case when coalesce(p_page_size, 50) = 100 then 100 else 50 end;
  v_total bigint := 0;
  v_total_pages integer := 1;
  v_summary jsonb := '{}'::jsonb;
  v_rows jsonb := '[]'::jsonb;
begin
  if auth.uid() is null or not (select private.is_admin_or_ceo()) then
    raise exception 'Admin or CEO access required';
  end if;

  with classified as (
    select
      o.id,
      o.tracking_id,
      o.pickup_address,
      o.dropoff_address,
      o.delivered_at,
      (
        exists (
          select 1 from public.delivery_proofs dp
          where dp.order_id = o.id
        )
        or exists (
          select 1
          from public.admin_delivery_completions adc
          where adc.order_id = o.id
            and nullif(btrim(adc.photo_path), '') is not null
            and nullif(btrim(adc.signature_path), '') is not null
        )
      ) as has_proof,
      exists(select 1 from public.driver_trip_payment_results pr where pr.order_id = o.id) as has_trip_payment_result
    from public.orders o
    where o.status = 'delivered'
  ), labeled as (
    select *,
      (not has_proof) as missing_proof,
      (not has_trip_payment_result) as missing_trip_payment_result,
      ((not has_proof) and (delivered_at is null or delivered_at >= timestamptz '2026-08-16T18:17:11.000Z')) as current_missing_proof,
      ((not has_trip_payment_result) and (delivered_at is null or delivered_at >= timestamptz '2026-08-28T18:15:40.000Z')) as current_missing_trip_payment_result
    from classified
  ), final as (
    select *,
      (missing_proof or missing_trip_payment_result) as anomaly,
      (current_missing_proof or current_missing_trip_payment_result) as current_workflow_defect,
      ((missing_proof or missing_trip_payment_result) and not (current_missing_proof or current_missing_trip_payment_result)) as legitimate_legacy
    from labeled
  )
  select jsonb_build_object(
    'deliveredTotal', count(*),
    'anomalyTotal', count(*) filter (where anomaly),
    'deliveredWithoutProof', count(*) filter (where missing_proof),
    'deliveredWithoutTripPaymentResult', count(*) filter (where missing_trip_payment_result),
    'currentWithoutProof', count(*) filter (where current_missing_proof),
    'currentWithoutTripPaymentResult', count(*) filter (where current_missing_trip_payment_result),
    'legitimateLegacy', count(*) filter (where legitimate_legacy),
    'currentWorkflowDefects', count(*) filter (where current_workflow_defect)
  ), count(*) filter (where anomaly)
  into v_summary, v_total
  from final;

  v_total_pages := greatest(1, ceil(v_total::numeric / v_page_size)::integer);
  v_page := least(v_page, v_total_pages);

  with classified as (
    select
      o.id,
      o.tracking_id,
      o.pickup_address,
      o.dropoff_address,
      o.delivered_at,
      (
        exists (
          select 1 from public.delivery_proofs dp
          where dp.order_id = o.id
        )
        or exists (
          select 1
          from public.admin_delivery_completions adc
          where adc.order_id = o.id
            and nullif(btrim(adc.photo_path), '') is not null
            and nullif(btrim(adc.signature_path), '') is not null
        )
      ) as has_proof,
      exists(select 1 from public.driver_trip_payment_results pr where pr.order_id = o.id) as has_trip_payment_result
    from public.orders o
    where o.status = 'delivered'
  ), labeled as (
    select *,
      (not has_proof) as missing_proof,
      (not has_trip_payment_result) as missing_trip_payment_result,
      ((not has_proof) and (delivered_at is null or delivered_at >= timestamptz '2026-08-16T18:17:11.000Z')) as current_missing_proof,
      ((not has_trip_payment_result) and (delivered_at is null or delivered_at >= timestamptz '2026-08-28T18:15:40.000Z')) as current_missing_trip_payment_result
    from classified
  ), final as (
    select *,
      (missing_proof or missing_trip_payment_result) as anomaly,
      (current_missing_proof or current_missing_trip_payment_result) as current_workflow_defect,
      ((missing_proof or missing_trip_payment_result) and not (current_missing_proof or current_missing_trip_payment_result)) as legitimate_legacy
    from labeled
  ), page_rows as (
    select *
    from final
    where anomaly
    order by delivered_at desc nulls last, id desc
    offset (v_page - 1) * v_page_size
    limit v_page_size
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id,
    'tracking_id', tracking_id,
    'pickup_address', pickup_address,
    'dropoff_address', dropoff_address,
    'delivered_at', delivered_at,
    'hasProof', has_proof,
    'hasTripPaymentResult', has_trip_payment_result,
    'missingProof', missing_proof,
    'missingTripPaymentResult', missing_trip_payment_result,
    'currentWorkflowDefect', current_workflow_defect,
    'legitimateLegacy', legitimate_legacy
  ) order by delivered_at desc nulls last, id desc), '[]'::jsonb)
  into v_rows
  from page_rows;

  return jsonb_build_object(
    'summary', v_summary,
    'page', v_page,
    'pageSize', v_page_size,
    'total', v_total,
    'totalPages', v_total_pages,
    'rows', v_rows
  );
end;
$$;

revoke all on function public.admin_delivery_reconciliation_report(integer, integer) from public, anon;
grant execute on function public.admin_delivery_reconciliation_report(integer, integer) to authenticated;
commit;

do $$
begin
  assert not has_function_privilege('anon', 'private.effective_payment_amount(uuid)', 'execute');
  assert not has_function_privilege('authenticated', 'private.effective_payment_amount(uuid)', 'execute');
end;
$$;
\set ON_ERROR_STOP on
insert into auth.users values ('00000000-0000-0000-0000-000000000001');
insert into public.profiles values
 ('00000000-0000-0000-0000-000000000001', 'admin', 'Fixture Admin', 'active'),
 ('00000000-0000-0000-0000-000000000002', 'driver', 'Fixture Driver', 'approved');
insert into public.trucks (id, status) values ('00000000-0000-0000-0000-000000000008', 'on_trip');
insert into public.orders (id, driver_id, status, price_etb) values
 ('00000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000002', 'in_transit', 30200),
 ('00000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000002', 'delivered', 1000);
update public.orders set truck_id = '00000000-0000-0000-0000-000000000008'
where id = '00000000-0000-0000-0000-000000000003';
insert into public.payments (id, order_id, provider, provider_ref, amount_etb, event)
values ('00000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000003', 'telebirr', 'customer-qa', 30200, 'held_escrow');

do $$
declare
  actor constant uuid := '00000000-0000-0000-0000-000000000001';
  driver constant uuid := '00000000-0000-0000-0000-000000000002';
  held_order constant uuid := '00000000-0000-0000-0000-000000000003';
  direct_order constant uuid := '00000000-0000-0000-0000-000000000004';
  held_payment constant uuid := '00000000-0000-0000-0000-000000000005';
  held_receipt text := actor || '/admin-driver-payment/' || held_order || '/10000000-0000-0000-0000-000000000006.pdf';
  direct_receipt text := actor || '/admin-driver-payment/' || direct_order || '/10000000-0000-0000-0000-000000000007.pdf';
  direct_payment uuid;
begin
  insert into storage.objects (bucket_id,name,metadata) values ('driver-commission-receipts', held_receipt, '{"mimetype":"application/pdf","size":100}'), ('driver-commission-receipts', direct_receipt, '{"mimetype":"application/pdf","size":100}');
  perform set_config('fixture.actor', driver::text, false);
  begin
    perform public.admin_confirm_driver_payment(held_order, driver, held_payment, 'hallo', 30200,
      'cbe', 'payout-qa', held_receipt, 'Bank evidence verified');
    raise exception 'Driver was authorized';
  exception when insufficient_privilege then null;
  end;

  perform set_config('fixture.actor', actor::text, false);
  perform public.admin_complete_delivery(held_order, 'Fixture recipient', 'Driver app unavailable at delivery',
    'Recipient could not provide photo or signature', null, null, true,
    '10000000-0000-0000-0000-000000000009');
  assert (select status = 'delivered' from public.orders where id = held_order);
  assert (select event = 'held_escrow' from public.payments where id = held_payment);
  assert not exists (select 1 from public.driver_payment_confirmation_events);
  insert into public.driver_payment_confirmation_events
    (order_id, assigned_driver_id, payment_id,
     confirmation_type, confirmed_amount_etb,
     provider, provider_ref, actor_id)
  values
    (held_order, driver, held_payment,
     'payment_confirmed', 30200,
     'telebirr', 'customer-qa', driver);

  -- Disputed payment must not be released.
  begin
    insert into public.driver_payment_confirmation_events
      (order_id, assigned_driver_id, payment_id,
       confirmation_type, confirmed_amount_etb,
       provider, provider_ref, actor_id)
    values
      (held_order, driver, held_payment,
       'payment_not_received', 30200,
       'telebirr', 'customer-qa', driver);

    perform public.admin_confirm_driver_payment(
      held_order, driver, held_payment, 'hallo', 30200,
      'cbe', 'payout-qa', held_receipt,
      'Disputed payment must be blocked'
    );

    raise exception 'TEST FAILED: Disputed payment accepted';

  exception when raise_exception then
    if sqlerrm <> 'Payment already confirmed, disputed, or amount changed' then
      raise;
    end if;
  end;

  assert (
    select event = 'held_escrow'
    from public.payments where id = held_payment
  );

  assert not exists (
    select 1
    from public.admin_driver_payment_confirmation_events
    where payment_id = held_payment
  );

  raise notice 'Disputed payment rejection passed';

  for attempt in 1..2 loop
    perform public.admin_confirm_driver_payment(held_order, driver, held_payment, 'hallo', 30200,
      'cbe', 'payout-qa', held_receipt, 'Bank evidence verified');
    direct_payment := public.admin_confirm_driver_payment(direct_order, driver, null, 'driver', 1000,
      'telebirr', 'direct-qa', direct_receipt, 'Direct evidence verified');
  end loop;

  assert (select event = 'released' and amount_etb = 30200 from public.payments where id = held_payment);
  assert (select gross_etb = 30200 and driver_net_etb = 29596 and commission_etb = 604 and released_at is not null
          from public.driver_payment_confirmations where payment_id = held_payment);
  assert (select count(*) = 1 and sum(amount_etb) = 604 from public.driver_commission_payments where status = 'approved');
  assert (select count(*) = 1 and sum(commission_etb) = 20 from public.driver_commission_charges where payment_id = direct_payment);
  assert (select count(*) = 2 from public.admin_driver_payment_confirmation_events where actor_id = actor and confirmed_at is not null);
  assert (select count(*) = 1
    from public.driver_payment_confirmation_events
    where payment_id = held_payment
      and actor_id = driver
      and confirmation_type = 'payment_confirmed');
  assert (select count(*) = 2 from public.payments);
end;
$$;

-- An existing refund-adjusted escrow payment must never go through the gross
-- commission trigger and leave a mismatch between the withholding and wallet.
insert into public.orders (id, driver_id, status, price_etb)
values ('00000000-0000-0000-0000-000000000020',
        '00000000-0000-0000-0000-000000000002', 'delivered', 1000);
insert into public.payments (id, order_id, provider, amount_etb, event) values
  ('00000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000020', 'telebirr', 1000, 'held_escrow'),
  ('00000000-0000-0000-0000-000000000022', '00000000-0000-0000-0000-000000000020', 'telebirr', 200, 'refunded');
insert into public.financial_corrections (source_payment_id, refund_payment_id, amount_etb)
values ('00000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000022', 200);

do $$
declare
  payment constant uuid := '00000000-0000-0000-0000-000000000021';
  order_id constant uuid := '00000000-0000-0000-0000-000000000020';
  receipt constant text := '00000000-0000-0000-0000-000000000001/admin-driver-payment/00000000-0000-0000-0000-000000000020/10000000-0000-0000-0000-000000000020.pdf';
begin
  assert private.effective_payment_amount(payment) = 800;
  assert private.effective_payment_amount('00000000-0000-0000-0000-000000000099') is null;
  insert into storage.objects (bucket_id,name,metadata) values ('driver-commission-receipts', receipt, '{"mimetype":"application/pdf","size":100}');
  begin
    perform public.admin_confirm_driver_payment(order_id, '00000000-0000-0000-0000-000000000002',
      payment, 'hallo', 800, 'cbe', 'payout-corrected', receipt, 'Fixture refund reconciliation required');
    raise exception 'Corrected escrow was incorrectly released';
  exception when raise_exception then
    if sqlerrm <> 'Reconcile refunds before confirming this escrow payment' then raise; end if;
  end;
  assert (select event = 'held_escrow' and amount_etb = 1000 from public.payments where id = payment);
  assert not exists (select 1 from public.driver_payment_confirmations where payment_id = payment);
  assert not exists (select 1 from public.admin_driver_payment_confirmation_events where payment_id = payment);
  assert (select count(*) = 1 from public.driver_commission_payments);
end;
$$;

do $$
declare
  driver constant uuid := '00000000-0000-0000-0000-000000000002';
  escrow constant uuid := '00000000-0000-0000-0000-000000000005';
  held_order constant uuid := '00000000-0000-0000-0000-000000000003';
begin
  perform set_config('fixture.actor', driver::text, false);
  assert (select balance_etb = 20 and charged_etb = 624 and approved_paid_etb = 604
    from public.my_driver_commission_summary());
  assert (select commission_due_etb = 20 from public.driver_financial_summary(driver));
  perform public.driver_record_trip_payment_result(held_order, 'payment_not_received', null, 'Separate dispute');
  assert (select payment_status = 'released' from public.orders where id = held_order);
  assert (select count(*) = 1 and sum(commission_etb) = 0 from public.driver_trip_payment_results where order_id = held_order);
  assert (select count(*) = 1 from public.driver_commission_audit
    where action = 'admin_settled_payment_disputed' and details->>'payment_status' = 'released');
  assert not exists (select 1 from public.driver_commission_audit
    where action = 'trip_completed_unpaid_commission_accrued');


  perform set_config('fixture.actor', '00000000-0000-0000-0000-000000000001', false);
  perform public.admin_reverse_payment(escrow, 15100, 'Fixture partial refund', 'partial_refund', gen_random_uuid());
  assert (select earned = 322 and retained_withholding = 302 and refund_credit = 302
    from private.driver_commission_position(driver));
  assert (select commission_due_etb = 20 from public.driver_financial_summary(driver));
  perform public.admin_reverse_payment(escrow, 15100, 'Fixture remaining refund', 'full_refund', gen_random_uuid());
  assert (select earned = 20 and retained_withholding = 0 and refund_credit = 604
    from private.driver_commission_position(driver));
  assert (select count(*) = 2 from public.driver_commission_withholding_credits where source_payment_id = escrow);
  assert (select commission_due_etb = 20 from public.driver_financial_summary(driver));
  assert (public.admin_finance_v3_report()->'summary'->>'commissionCredited')::numeric = 604;
  assert (select amount_etb = 604 from public.driver_commission_payments where withholding_payment_id = escrow);
  assert (select amount_etb = 30200 from public.payments where id = escrow);
end;
$$;

-- Admin delivery evidence reconciliation regression.
do $$
declare
  report jsonb;
  evidence jsonb;
  held_order constant uuid :=
    '00000000-0000-0000-0000-000000000003';
begin
  perform set_config(
    'fixture.actor',
    '00000000-0000-0000-0000-000000000001',
    false
  );

  report := public.admin_delivery_reconciliation_report(1, 100);

  select item into evidence
  from jsonb_array_elements(report->'rows') item
  where item->>'id' = held_order::text;

  assert evidence is not null;
  assert (evidence->>'missingProof')::boolean = true;

  insert into public.orders
    (id, driver_id, status, price_etb, delivered_at)
  select
    '00000000-0000-0000-0000-000000000090',
    original_driver_id, 'delivered', 1000, now()
  from public.admin_delivery_completions
  where order_id = held_order;

  insert into public.admin_delivery_completions
    (order_id, request_id, actor_id, actor_name,
     recipient_name, reason, photo_path, signature_path,
     original_driver_id, original_truck_id)
  select
    '00000000-0000-0000-0000-000000000090',
    gen_random_uuid(), actor_id, actor_name,
    recipient_name, 'QA complete delivery evidence',
    'qa/delivery-photo.jpg',
    'qa/delivery-signature.png',
    original_driver_id, original_truck_id
  from public.admin_delivery_completions
  where order_id = held_order;

  assert found;

  report := public.admin_delivery_reconciliation_report(1, 100);

  assert exists (
    select 1
    from jsonb_array_elements(report->'rows') item
    where item->>'id' =
      '00000000-0000-0000-0000-000000000090'
      and (item->>'hasProof')::boolean
      and not (item->>'missingProof')::boolean
      and (item->>'missingTripPaymentResult')::boolean
  );

  raise notice 'Admin delivery evidence reconciliation passed';
end;
$$;
