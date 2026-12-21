begin;
do $$ begin
  if to_regprocedure('private.driver_commission_position(uuid)') is null then
    raise exception 'Current Driver commission wallet baseline is required';
  end if;
end $$;
-- Driver-declared direct customer collection. Never consumes or verifies HALLO escrow.
create function public.driver_confirm_direct_bank_payment(
  p_order_id uuid,p_provider text,p_reference text,p_amount_etb numeric,p_note text default null
) returns uuid language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid(); o public.orders%rowtype; existing record;
  payment uuid; result uuid; before_wallet record; after_wallet record; fee numeric;
  v_provider text:=lower(btrim(p_provider)); v_reference text:=btrim(p_reference);
begin
  if actor is null then raise exception 'Driver sign-in required' using errcode='42501'; end if;
  perform private.require_driver_workspace_access(p_order_id,null,actor);
  select * into strict o from public.orders where id=p_order_id for update;
  if o.driver_id is distinct from actor or not exists(select 1 from public.profiles where id=actor and role::text='driver') then
    raise exception 'Only the assigned driver may confirm direct collection' using errcode='42501';
  end if;
  if o.status<>'delivered' or o.delivered_at is null or o.selected_payment_method is distinct from 'bank_telebirr' then
    raise exception 'Completed Bank / Telebirr delivery required';
  end if;
  if v_provider is null or v_provider not in ('cbe','telebirr','awash_bank','bank_of_abyssinia','dashen_bank','coop_bank_oromia')
    or coalesce(char_length(v_reference),0) not between 1 and 120
    or p_amount_etb is null or p_amount_etb<0.25 or p_amount_etb is distinct from o.price_etb
    or coalesce(char_length(p_note),0)>500 then
    raise exception 'Exact trip amount, bank provider and actual transaction reference required';
  end if;
  if exists(select 1 from public.admin_driver_payment_confirmation_events where order_id=o.id) then
    raise exception 'Admin-confirmed payment must use its existing settlement';
  end if;
  select r.id,p.provider,p.provider_ref,p.amount_etb,p.raw_payload into existing
    from public.driver_trip_payment_results r join public.payments p on p.id=r.payment_id
    where r.order_id=o.id and r.result_type in ('cash_received','bank_telebirr');
  if found then
    if existing.provider=v_provider and lower(existing.provider_ref)=lower(v_reference) and existing.amount_etb=p_amount_etb
      and existing.raw_payload->>'source'='driver_collection' and existing.raw_payload->>'collection_custody'='driver'
      and existing.raw_payload->>'confirmed_by'=actor::text then return existing.id; end if;
    raise exception 'A different payment was already confirmed for this order';
  end if;
  if exists(select 1 from public.driver_trip_payment_results r where r.order_id=o.id and r.assigned_driver_id is distinct from actor) then
    raise exception 'Historical driver assignment requires reconciliation';
  end if;
  -- An existing platform receipt (including initiated/failed) must not become a driver collection.
  if exists(select 1 from public.payments where order_id=o.id) then
    raise exception 'Existing platform payment must be reconciled through its current workflow';
  end if;
  perform 1 from public.profiles where id=actor for update;
  select * into before_wallet from private.driver_cash_wallet_state(actor);
  insert into public.payments(order_id,provider,provider_ref,amount_etb,event,raw_payload)
    values(o.id,v_provider,v_reference,p_amount_etb,'released',jsonb_build_object(
      'source','driver_collection','collection_method','bank_telebirr','collection_custody','driver',
      'confirmed_by',actor,'driver_declared_received',true,'bank_api_verified',false)) returning id into payment;
  fee:=round(p_amount_etb*0.02,2);
  -- The established bank trigger deliberately skips cash debt. This direct
  -- collection creates the same single deposit liability as cash explicitly.
  insert into public.driver_commission_charges(driver_id,order_id,payment_id,gross_etb,commission_etb,status,source)
    values(actor,o.id,payment,p_amount_etb,fee,'active','driver_collection')
    on conflict(payment_id) do nothing;
  if not exists(select 1 from public.driver_commission_charges c where c.payment_id=payment
    and c.driver_id=actor and c.order_id=o.id and c.gross_etb=p_amount_etb and c.commission_etb=fee and c.status='active') then
    raise exception 'Direct bank commission charge mismatch';
  end if;
  select * into after_wallet from private.driver_cash_wallet_state(actor);
  if after_wallet.available_deposit_etb is distinct from greatest(0,before_wallet.available_deposit_etb-fee)
    or after_wallet.commission_due_etb is distinct from before_wallet.commission_due_etb+greatest(0,fee-before_wallet.available_deposit_etb) then
    raise exception 'Direct bank commission reconciliation failed';
  end if;
  insert into public.driver_trip_payment_results(order_id,assigned_driver_id,actor_id,payment_id,
    result_type,payment_method,amount_collected,collected_at,completed_at,commission_etb,
    driver_gross_etb,driver_net_etb,deposit_before_etb,deposit_consumed_etb,deposit_after_etb,commission_due_after_etb,note)
  values(o.id,actor,actor,payment,'bank_telebirr','bank_telebirr',p_amount_etb,now(),o.delivered_at,fee,
    p_amount_etb,p_amount_etb-fee,before_wallet.available_deposit_etb,
    greatest(0,before_wallet.available_deposit_etb-after_wallet.available_deposit_etb),
    after_wallet.available_deposit_etb,after_wallet.commission_due_etb,nullif(btrim(p_note),'')) returning id into result;
  insert into public.driver_commission_audit(driver_id,action,actor_id,details)
    values(actor,'driver_direct_bank_collection',actor,jsonb_build_object('order_id',o.id,'payment_id',payment,
      'amount_etb',p_amount_etb,'commission_etb',fee,'deposit_consumed_etb',before_wallet.available_deposit_etb-after_wallet.available_deposit_etb));
  perform public.recompute_order_payment_status(o.id);
  return result;
end;
$$;
revoke all on function public.driver_confirm_direct_bank_payment(uuid,text,text,numeric,text) from public,anon;
grant execute on function public.driver_confirm_direct_bank_payment(uuid,text,text,numeric,text) to authenticated;

create function public.driver_finish_trip_direct_bank(
  p_order_id uuid,p_recipient_name text,p_delivery_note text,p_photo_path text,p_signature_path text,
  p_provider text,p_reference text,p_amount_collected numeric,p_payment_note text default null
) returns uuid language plpgsql security definer set search_path='' as $$
begin
  -- Both proof and payment are one transaction. Invalid/refused collection rolls back delivery.
  perform public.driver_finish_trip(p_order_id,p_recipient_name,p_delivery_note,p_photo_path,p_signature_path,
    'payment_not_received',null,p_payment_note);
  return public.driver_confirm_direct_bank_payment(p_order_id,p_provider,p_reference,p_amount_collected,p_payment_note);
end;
$$;
revoke all on function public.driver_finish_trip_direct_bank(uuid,text,text,text,text,text,text,numeric,text) from public,anon;
grant execute on function public.driver_finish_trip_direct_bank(uuid,text,text,text,text,text,text,numeric,text) to authenticated;
notify pgrst,'reload schema';
commit;
