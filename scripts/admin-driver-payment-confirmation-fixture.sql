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

\ir ../supabase/migrations/20260911142733_refine_admin_delivery_reconciliation_report.sql

create temporary table qa593_before as
select oid, pg_get_functiondef(oid) as definition, proacl
from pg_proc
where oid in (
  to_regprocedure('public.admin_confirm_driver_payment(uuid,uuid,uuid,text,numeric,text,text,text,text)'),
  to_regprocedure('public.admin_delivery_reconciliation_report(integer,integer)')
);

begin;
\i :qa593_payment_sql
\ir ../supabase/migrations/20261219010100_fix_admin_delivery_evidence.sql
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
\i :qa593_payment_sql
\ir ../supabase/migrations/20261219010100_fix_admin_delivery_evidence.sql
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
