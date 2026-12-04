create function public.admin_payment_collection_page(
  p_page integer default 1,
  p_filter text default 'action',
  p_search text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
  v_search text := pg_catalog.lower(pg_catalog.left(pg_catalog.btrim(coalesce(p_search, '')), 120));
begin
  if not coalesce(private.is_admin_or_ceo(), false) then
    raise exception 'Admin or CEO access required' using errcode = '42501';
  end if;
  if p_filter is null or p_filter not in ('all','action','anomaly','overpaid','paid','pending','partial','unpaid') then
    raise exception 'Unknown payment collection filter' using errcode = '22023';
  end if;

  with ledger as (
    select order_id,
      coalesce(sum(amount_etb) filter (where event = 'initiated'), 0) as pending,
      coalesce(sum(amount_etb) filter (where event in ('released','held_escrow')), 0)
        - coalesce(sum(amount_etb) filter (where event = 'refunded'), 0) as verified,
      bool_or(strpos(lower(provider_ref), v_search) > 0) as reference_match
    from public.payments
    group by order_id
  ), restorations as (
    select order_id, greatest(sum(amount_etb), 0) as restored
    from public.financial_corrections
    where correction_type = 'legacy_refund_restoration'
    group by order_id
  ), amounts as (
    select o.id, o.created_at, o.status, greatest(coalesce(o.price_etb, 0), 0) as invoice,
      greatest(coalesce(l.pending, 0), 0) as pending, coalesce(r.restored, 0) as restored,
      coalesce(l.verified, 0) + coalesce(r.restored, 0) as raw_verified
    from public.orders o
    left join ledger l on l.order_id = o.id
    left join restorations r on r.order_id = o.id
    where v_search = '' or l.reference_match
      or strpos(lower(o.tracking_id), v_search) > 0
      or strpos(lower(o.customer_name), v_search) > 0
      or strpos(lower(o.customer_phone), v_search) > 0
  ), classified as (
    select a.*, greatest(raw_verified, 0) as verified,
      greatest(invoice - greatest(raw_verified, 0), 0) as balance,
      case
        when raw_verified < 0 then 'anomaly'
        when raw_verified > invoice then 'overpaid'
        when raw_verified = invoice then 'paid'
        when pending > 0 then 'pending'
        when raw_verified > 0 then 'partial'
        else 'unpaid'
      end as state,
      status = 'delivered' and raw_verified >= 0 and raw_verified < invoice as delivered_action
    from amounts a
  ), totals as (
    select count(*) as all_count, count(*) filter (where delivered_action) as delivered_count,
      count(*) filter (where state = 'anomaly') as anomaly_count,
      count(*) filter (where state = 'paid') as paid_count,
      count(*) filter (where state = 'partial') as partial_count,
      count(*) filter (where state = 'pending') as pending_count,
      count(*) filter (where state = 'unpaid') as unpaid_count,
      count(*) filter (where state = 'overpaid') as overpaid_count,
      coalesce(sum(balance) filter (where delivered_action), 0) as outstanding,
      coalesce(sum(-raw_verified) filter (where state = 'anomaly'), 0) as anomaly_amount
    from classified
  ), filtered as (
    select * from classified
    where p_filter = 'all' or state = p_filter
      or (p_filter = 'action' and (delivered_action or state = 'anomaly'))
  ), paging as (
    select count(*) as total, greatest(1, ceil(count(*) / 25.0)::integer) as pages from filtered
  ), page_rows as (
    select f.*, row_number() over (order by (state = 'anomaly') desc, delivered_action desc,
      (state in ('pending','partial','unpaid')) desc, created_at desc, id desc) as position
    from filtered f
    order by position
    limit 25 offset (select (least(greatest(coalesce(p_page, 1), 1), pages) - 1) * 25 from paging)
  )
  select jsonb_build_object(
    'counts', to_jsonb(t), 'total', p.total, 'pages', p.pages,
    'page', least(greatest(coalesce(p_page, 1), 1), p.pages),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'order', jsonb_build_object('id', o.id, 'tracking_id', o.tracking_id,
          'customer_name', o.customer_name, 'customer_phone', o.customer_phone,
          'pickup_address', o.pickup_address, 'dropoff_address', o.dropoff_address,
          'vehicle_type', o.vehicle_type, 'price_etb', o.price_etb, 'status', o.status,
          'payment_status', o.payment_status, 'driver_id', o.driver_id, 'truck_id', o.truck_id,
          'accepted_at', o.accepted_at, 'delivered_at', o.delivered_at, 'created_at', o.created_at),
        'state', f.state, 'deliveredAction', f.delivered_action,
        'summary', jsonb_build_object('invoiceTotal', f.invoice, 'verifiedPaid', f.verified,
          'pendingVerification', f.pending, 'balanceToPay', f.balance,
          'customerCredit', greatest(f.verified - f.invoice, 0),
          'ledgerAnomaly', greatest(-f.raw_verified, 0), 'legacyRefundRestored', f.restored),
        'refunds', case when f.state = 'anomaly' then (
          select jsonb_agg(jsonb_build_object('id', pay.id, 'provider', pay.provider,
            'provider_ref', pay.provider_ref, 'amount_etb', pay.amount_etb,
            'restored', coalesce((select sum(c.amount_etb) from public.financial_corrections c
              where c.correction_type = 'legacy_refund_restoration' and c.source_payment_id = pay.id), 0))
            order by pay.created_at, pay.id)
          from public.payments pay where pay.order_id = f.id and pay.event = 'refunded'
            and lower(btrim(pay.provider)) <> 'financial_correction'
        ) end
      ) order by f.position)
      from page_rows f join public.orders o on o.id = f.id
    ), '[]'::jsonb)
  ) into v_result
  from paging p cross join totals t;
  return v_result;
end;
$$;

revoke all on function public.admin_payment_collection_page(integer, text, text) from public, anon;
grant execute on function public.admin_payment_collection_page(integer, text, text) to authenticated;
