-- Attach evidence to an existing payment. The review RPC retains control of verification.
begin;

create function public.admin_attach_payment_receipt(p_payment_id uuid, p_receipt_path text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_payment public.payments%rowtype;
  v_prefix text;
  v_file_name text;
begin
  if v_actor is null or (select private.is_admin_or_ceo()) is not true then
    raise exception 'Admin or CEO access required' using errcode = '42501';
  end if;

  select * into v_payment
    from public.payments
    where id = p_payment_id
    for update;
  if not found then
    raise exception 'Payment not found';
  end if;
  if v_payment.event not in ('initiated', 'held_escrow')
    or coalesce(v_payment.raw_payload->>'source', '') = 'driver_collection'
    or lower(replace(btrim(v_payment.provider), ' ', '_')) in ('cash', 'cash_to_driver', 'driver_cash')
  then
    raise exception 'Only pending or held escrow non-cash customer payments accept a receipt';
  end if;

  v_prefix := v_actor::text || '/' || v_payment.order_id::text || '/' || p_payment_id::text || '/';
  v_file_name := substr(p_receipt_path, length(v_prefix) + 1);
  if p_receipt_path is null or v_prefix is null
    or left(p_receipt_path, length(v_prefix)) <> v_prefix
    or v_file_name !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|png|webp|pdf)$'
  then
    raise exception 'Invalid payment receipt path';
  end if;

  if nullif(btrim(v_payment.receipt_path), '') is not null then
    if v_payment.receipt_path = p_receipt_path then return; end if;
    raise exception 'This payment already has a receipt';
  end if;

  perform 1 from storage.objects
    where bucket_id = 'payment-receipts' and name = p_receipt_path
    for key share;
  if not found then
    raise exception 'Payment receipt upload was not found';
  end if;

  update public.payments
    set receipt_path = p_receipt_path,
        raw_payload = coalesce(raw_payload, '{}'::jsonb) || jsonb_build_object(
          'receipt_attached_by', v_actor,
          'receipt_attached_at', now()
        )
    where id = p_payment_id;
end;
$$;

revoke all on function public.admin_attach_payment_receipt(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_attach_payment_receipt(uuid, text) to authenticated;

notify pgrst, 'reload schema';

commit;
