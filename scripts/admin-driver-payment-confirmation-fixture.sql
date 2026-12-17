\set ON_ERROR_STOP on
-- Run only in a fresh disposable database. Existing dependencies are represented
-- by minimal fixtures, with the actual financial routines loaded below.
create role anon;
create role authenticated;
create schema private;
create schema auth;
create schema storage;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as
  $$ select current_setting('fixture.actor', true)::uuid $$;
create function private.is_admin_or_ceo() returns boolean language sql stable as
  $$ select auth.uid() = '00000000-0000-0000-0000-000000000001'::uuid $$;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (bucket_id text, name text, metadata jsonb);
create table public.profiles (id uuid primary key, role text, full_name text, driver_status text);
create function private.require_active_leadership(text) returns void language plpgsql as
  $$ begin
    if private.is_admin_or_ceo() is not true then
      raise exception 'Active leadership required' using errcode = '42501';
    end if;
  end $$;
create table public.trucks (id uuid primary key, status text, updated_at timestamptz, maintenance_status text);
create table public.delivery_proofs (order_id uuid, recipient_name text, photo_path text, signature_path text);
create table public.orders (id uuid primary key, driver_id uuid, status text, price_etb numeric, payment_status text, truck_id uuid, delivered_at timestamptz);
create type public.payment_event as enum ('initiated', 'held_escrow', 'released', 'refunded', 'failed');
create type public.order_status as enum ('delivered', 'in_transit');
alter table public.orders alter column status type public.order_status using status::public.order_status;
create table public.payments (
  id uuid primary key default gen_random_uuid(), order_id uuid not null references public.orders,
  provider text, provider_ref text, amount_etb numeric, event public.payment_event, raw_payload jsonb
);
create table public.driver_payment_confirmations (
  payment_id uuid primary key, order_id uuid, driver_id uuid, confirmed_at timestamptz,
  released_at timestamptz, gross_etb numeric, commission_percent numeric, commission_etb numeric,
  driver_net_etb numeric, commission_accrued_at timestamptz
);
create table public.driver_trip_payment_results (order_id uuid, result_type text, commission_etb numeric);
create table public.driver_payment_confirmation_events (payment_id uuid, actor_id uuid);
create table public.driver_commission_charges (
  payment_id uuid primary key, driver_id uuid, order_id uuid, gross_etb numeric, commission_etb numeric,
  source text, status text default 'active'
);
create table public.driver_commission_payments (
  driver_id uuid, provider text, transaction_id text unique, amount_etb numeric, receipt_path text,
  status text, reviewed_by uuid, reviewed_at timestamptz
);
create table public.financial_corrections (
  source_payment_id uuid references public.payments,
  refund_payment_id uuid references public.payments,
  amount_etb numeric not null check (amount_etb > 0)
);
create function private.payment_reference_key(text) returns text language sql immutable
  as $$ select lower(btrim(coalesce($1, ''))) $$;
create function public.recompute_order_payment_status(uuid) returns void language sql
  as $$ update public.orders set payment_status = 'released' where id = $1 $$;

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
 ('00000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000002', 'in_transit', 1000),
 ('00000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000002', 'delivered', 1000);
update public.orders set truck_id = '00000000-0000-0000-0000-000000000008'
where id = '00000000-0000-0000-0000-000000000003';
insert into public.payments (id, order_id, provider, provider_ref, amount_etb, event)
values ('00000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000003', 'telebirr', 'customer-qa', 1000, 'held_escrow');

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
  insert into storage.objects values ('driver-commission-receipts', held_receipt, '{"mimetype":"application/pdf","size":100}'), ('driver-commission-receipts', direct_receipt, '{"mimetype":"application/pdf","size":100}');
  perform set_config('fixture.actor', driver::text, false);
  begin
    perform public.admin_confirm_driver_payment(held_order, driver, held_payment, 'hallo', 1000,
      'bank', 'payout-qa', held_receipt, 'Bank evidence verified');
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
  for attempt in 1..2 loop
    perform public.admin_confirm_driver_payment(held_order, driver, held_payment, 'hallo', 1000,
      'bank', 'payout-qa', held_receipt, 'Bank evidence verified');
    direct_payment := public.admin_confirm_driver_payment(direct_order, driver, null, 'driver', 1000,
      'telebirr', 'direct-qa', direct_receipt, 'Direct evidence verified');
  end loop;

  assert (select event = 'released' and amount_etb = 1000 from public.payments where id = held_payment);
  assert (select gross_etb = 1000 and driver_net_etb = 980 and commission_etb = 20 and released_at is not null
          from public.driver_payment_confirmations where payment_id = held_payment);
  assert (select count(*) = 1 and sum(amount_etb) = 20 from public.driver_commission_payments where status = 'approved');
  assert (select count(*) = 1 and sum(commission_etb) = 20 from public.driver_commission_charges where payment_id = direct_payment);
  assert (select count(*) = 2 from public.admin_driver_payment_confirmation_events where actor_id = actor and confirmed_at is not null);
  assert (select count(*) = 0 from public.driver_payment_confirmation_events);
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
  insert into storage.objects values ('driver-commission-receipts', receipt, '{"mimetype":"application/pdf","size":100}');
  begin
    perform public.admin_confirm_driver_payment(order_id, '00000000-0000-0000-0000-000000000002',
      payment, 'hallo', 800, 'bank', 'payout-corrected', receipt, 'Fixture refund reconciliation required');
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
