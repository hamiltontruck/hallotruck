create table public.profiles (id uuid primary key, role text, full_name text, driver_status text);
create function private.is_admin_or_ceo() returns boolean language sql stable security definer as
  $$ select exists (select 1 from public.profiles where id=auth.uid() and role in ('admin','ceo')
      and coalesce(driver_status,'active') <> 'suspended') $$;
create function private.require_driver_workspace_access(uuid,uuid,uuid) returns void language sql as $$ select $$;
create function private.require_active_leadership(text) returns void language plpgsql as
  $$ begin
    if private.is_admin_or_ceo() is not true then
      raise exception 'Active leadership required' using errcode = '42501';
    end if;
  end $$;
create table public.trucks (id uuid primary key, status text, updated_at timestamptz, maintenance_status text);
create table public.delivery_proofs (order_id uuid, recipient_name text, photo_path text, signature_path text);
create table public.orders (id uuid primary key, driver_id uuid, status text, price_etb numeric, payment_status text, truck_id uuid, delivered_at timestamptz, selected_payment_method text, payment_provider text, payment_ref text);
alter table public.orders
  add column tracking_id text,
  add column pickup_address text,
  add column dropoff_address text;

create type public.payment_event as enum ('initiated', 'held_escrow', 'released', 'refunded', 'failed');
create type public.order_status as enum ('delivered', 'in_transit', 'cancelled');
alter table public.orders alter column status type public.order_status using status::public.order_status;
create table public.payments (
  id uuid primary key default gen_random_uuid(), order_id uuid not null references public.orders,
  provider text, provider_ref text, amount_etb numeric, event public.payment_event, raw_payload jsonb,
  reviewed_by uuid, reviewed_at timestamptz, receipt_path text, rejection_reason text, created_at timestamptz not null default now()
);
create table public.driver_payment_confirmations (
  payment_id uuid primary key, order_id uuid, driver_id uuid, confirmed_at timestamptz,
  released_at timestamptz, gross_etb numeric, commission_percent numeric, commission_etb numeric,
  driver_net_etb numeric, commission_accrued_at timestamptz, commission_reversed_at timestamptz
);
create table public.driver_trip_payment_results (
  id uuid default gen_random_uuid(), order_id uuid, assigned_driver_id uuid, result_type text, commission_etb numeric default 0,
  amount_collected numeric, payment_method text, completed_at timestamptz, actor_id uuid, note text,
  driver_gross_etb numeric, driver_net_etb numeric, deposit_consumed_etb numeric,
  deposit_before_etb numeric, deposit_after_etb numeric, commission_due_after_etb numeric
);
create table public.driver_commission_deposits (driver_id uuid, amount_etb numeric, status text);
create table public.partner_freight_earnings (id uuid, partner_id uuid, gross_etb numeric,
  hallo_commission_etb numeric, order_id uuid, status text);
create table public.driver_commission_audit (driver_id uuid, action text, actor_id uuid, details jsonb);

create table public.driver_payment_confirmation_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id),
  assigned_driver_id uuid not null references public.profiles(id),
  payment_id uuid not null references public.payments(id),
  confirmation_type text not null
    check (confirmation_type in ('payment_confirmed', 'payment_not_received')),
  confirmed_amount_etb numeric(14,2) not null
    check (confirmed_amount_etb >= 0),
  provider text not null,
  provider_ref text,
  reason text,
  confirmed_at timestamptz not null default now(),
  actor_id uuid not null references public.profiles(id),
  check (actor_id = assigned_driver_id),
  unique (payment_id, confirmation_type)
);
create table public.driver_commission_charges (
  payment_id uuid primary key, driver_id uuid, order_id uuid, gross_etb numeric, commission_etb numeric,
  source text, status text default 'active'
);
create table public.driver_commission_payments (
  driver_id uuid, provider text, transaction_id text unique, amount_etb numeric, receipt_path text,
  status text, reviewed_by uuid, reviewed_at timestamptz, id uuid primary key default gen_random_uuid()
);
create table public.financial_corrections (
  source_payment_id uuid references public.payments,
  refund_payment_id uuid references public.payments,
  amount_etb numeric not null check (amount_etb > 0),
  id uuid primary key default gen_random_uuid(), request_key uuid unique, correction_type text,
  order_id uuid, driver_id uuid, actor_id uuid, partner_id uuid, partner_earning_id uuid,
  driver_commission_reversal_etb numeric not null default 0,
  partner_gross_reversal_etb numeric, partner_commission_reversal_etb numeric,
  partner_net_reversal_etb numeric, reason text
);
create function public.recompute_order_payment_status(uuid) returns void language sql
  as $$ update public.orders set payment_status = case when
    coalesce((select sum(case when event = 'refunded' then -amount_etb else amount_etb end)
      from public.payments where order_id = $1 and event in ('released','refunded')), 0) >= price_etb
    then 'released' else 'held_escrow' end where id = $1 $$;

-- These baseline routes are orthogonal to the synthetic accounting fixtures.
-- The release transition, correction and reference guard are loaded from the repository.
create function public.admin_release_confirmed_driver_payment(p_payment_id uuid) returns text language sql
as $$ select 'fixture'::text $$;
create function public.driver_record_trip_payment_result(
  p_order_id uuid, p_result_type text, p_amount_collected numeric default null, p_note text default null
) returns uuid language sql as $$ select null::uuid $$;
create function public.admin_finance_v3_report(
  p_range text default '30d', p_provider text default null,
  p_driver_query text default null, p_customer_query text default null,
  p_route_query text default null, p_truck_query text default null,
  p_search text default null, p_event text default null, p_page integer default 1, p_page_size integer default 50
) returns jsonb language sql as $$ select '{"summary":{}}'::jsonb $$;

