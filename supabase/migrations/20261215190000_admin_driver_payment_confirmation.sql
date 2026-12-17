begin;

-- Install only the missing dependency. Existing environments may already
-- have the source-aware helper from the historical reconciliation migration.
do $migration$
begin
  if to_regprocedure('private.effective_payment_amount(uuid)') is null then
    create function private.effective_payment_amount(p_payment_id uuid)
    returns numeric
    language sql
    stable
    security invoker
    set search_path = ''
    as $helper$
      select greatest(
        round(payment.amount_etb - coalesce(sum(correction.amount_etb), 0), 2),
        0
      )::numeric
      from public.payments payment
      left join public.financial_corrections correction
        on correction.source_payment_id = payment.id
      where payment.id = p_payment_id
      group by payment.id, payment.amount_etb;
    $helper$;
    revoke all on function private.effective_payment_amount(uuid)
      from public, anon, authenticated;
  end if;
end;
$migration$;

alter table public.driver_commission_payments
  add column withholding_payment_id uuid unique references public.payments(id);

create table public.admin_driver_payment_confirmation_events (
  payment_id uuid primary key references public.payments(id),
  order_id uuid not null references public.orders(id),
  driver_id uuid not null references public.profiles(id),
  actor_id uuid not null references auth.users(id),
  confirmed_at timestamptz not null default now(),
  custody text not null check (custody in ('hallo', 'driver')),
  gross_etb numeric(14,2) not null check (gross_etb > 0),
  commission_etb numeric(14,2) not null,
  driver_net_etb numeric(14,2) not null,
  method text not null,
  transaction_id text not null,
  reason text not null check (char_length(reason) between 3 and 500),
  receipt_path text not null unique,
  request_id uuid not null unique,
  receipt_object_id uuid not null unique references storage.objects(id),
  original_provider_reference text,
  unique (method, transaction_id)
);

alter table public.admin_driver_payment_confirmation_events enable row level security;
revoke all on public.admin_driver_payment_confirmation_events from public, anon, authenticated;
grant select on public.admin_driver_payment_confirmation_events to authenticated;
create policy admin_driver_payment_confirmation_read
  on public.admin_driver_payment_confirmation_events for select to authenticated
  using ((select private.is_admin_or_ceo()));

-- Reserve the admin evidence namespace without changing other receipt uploads.
create policy admin_payment_receipt_upload_scope
on storage.objects as restrictive for insert to authenticated
with check (
  bucket_id <> 'driver-commission-receipts'
  or split_part(name, '/', 2) <> 'admin-driver-payment'
  or (select private.is_admin_or_ceo())
);

-- Former Admins retain ordinary own receipts, but cannot read Admin evidence.
create policy admin_payment_receipt_read_scope
on storage.objects as restrictive for select to authenticated
using (bucket_id <> 'driver-commission-receipts'
  or split_part(name, '/', 2) <> 'admin-driver-payment'
  or (select private.is_admin_or_ceo()));

create function private.can_remove_expired_admin_payment_receipt(p_object_id uuid, p_name text, p_created_at timestamptz)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.is_admin_or_ceo()
    and split_part(p_name, '/', 1) = auth.uid()::text
    and split_part(p_name, '/', 2) = 'admin-driver-payment'
    and p_created_at < now() - interval '7 days'
    and not exists (
      select 1 from public.admin_driver_payment_confirmation_events e
      where e.receipt_object_id = p_object_id
    );
$$;
revoke all on function private.can_remove_expired_admin_payment_receipt(uuid,text,timestamptz) from public, anon;
grant execute on function private.can_remove_expired_admin_payment_receipt(uuid,text,timestamptz) to authenticated;

create policy admin_payment_receipt_cleanup
on storage.objects for delete to authenticated
using (bucket_id = 'driver-commission-receipts'
  and private.can_remove_expired_admin_payment_receipt(id, name, created_at));

create policy admin_payment_receipt_preserve
on storage.objects as restrictive for delete to authenticated
using (bucket_id <> 'driver-commission-receipts'
  or split_part(name, '/', 2) <> 'admin-driver-payment'
  or private.can_remove_expired_admin_payment_receipt(id, name, created_at));

create policy admin_payment_receipt_no_replace
on storage.objects as restrictive for update to authenticated
using (bucket_id <> 'driver-commission-receipts' or split_part(name, '/', 2) <> 'admin-driver-payment')
with check (bucket_id <> 'driver-commission-receipts' or split_part(name, '/', 2) <> 'admin-driver-payment');

-- Older generic Bank records have no issuing bank identity. Keep that
-- namespace mutually exclusive with known bank references, including races.
create function private.has_generic_bank_reference_conflict(p_provider_key text, p_reference_key text, p_payment_id uuid)
returns boolean language sql stable set search_path = ''
as $$
  with banks as (select array['cbe','awash_bank','bank_of_abyssinia','dashen_bank','coop_bank_oromia'] as keys)
  select exists (
    select 1 from private.payment_reference_registry r cross join banks
    where r.reference_key = p_reference_key
      and r.canonical_payment_id is distinct from p_payment_id
      and ((p_provider_key = 'bank' and r.provider_key = any(banks.keys))
        or (p_provider_key = any(banks.keys) and r.provider_key = 'bank'))
  );
$$;
revoke all on function private.has_generic_bank_reference_conflict(text,text,uuid) from public, anon, authenticated;

create function private.lock_finance_reference(p_provider text, p_reference text)
returns void language sql set search_path = ''
as $$
  select pg_advisory_xact_lock(hashtextextended(
    'hallo:finance-reference:' || case when p_provider in ('telebirr','mpesa') then p_provider else 'bank' end
    || ':' || p_reference, 0));
$$;
revoke all on function private.lock_finance_reference(text,text) from public, anon, authenticated;

create function private.guard_generic_bank_payment_reference()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_bank text := private.payment_reference_provider_key(new.provider);
  v_reference text := private.payment_reference_key(new.provider_ref);
  v_banks constant text[] := array['cbe','awash_bank','bank_of_abyssinia','dashen_bank','coop_bank_oromia'];
begin
  if v_reference = '' or (v_bank not in ('bank','telebirr','mpesa') and not (v_bank = any(v_banks))) then return new; end if;
  if tg_op = 'UPDATE' and old.provider is not distinct from new.provider
     and old.provider_ref is not distinct from new.provider_ref then return new; end if;
  perform private.lock_finance_reference(v_bank, v_reference);
  if private.has_generic_bank_reference_conflict(v_bank, v_reference, new.id) then
    raise exception 'Reference conflicts with a legacy Bank transaction' using errcode = '23505';
  end if;
  if exists (
    select 1 from public.admin_driver_payment_confirmation_events a
    where a.custody = 'hallo' and a.transaction_id = v_reference
      and (a.method = v_bank or (v_bank = 'bank' and a.method = any(v_banks)))
  ) then
    raise exception 'Reference already used for a driver payout' using errcode = '23505';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_generic_bank_payment_reference() from public, anon, authenticated;
create trigger payments_bank_alias_guard
before insert or update of provider, provider_ref on public.payments
for each row execute function private.guard_generic_bank_payment_reference();

create function public.admin_confirm_driver_payment(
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
       or exists (select 1 from public.driver_payment_confirmation_events where payment_id = p_payment_id)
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

revoke all on function public.admin_confirm_driver_payment(uuid, uuid, uuid, text, numeric, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.admin_confirm_driver_payment(uuid, uuid, uuid, text, numeric, text, text, text, text)
  to authenticated;
notify pgrst, 'reload schema';
commit;
