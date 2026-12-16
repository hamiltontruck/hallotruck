-- Read-only Dispatch search. Historical IDs are retained in assignment history.
begin;

create function public.admin_dispatch_history_page(
  p_search text,
  p_status text,
  p_evidence text,
  p_from date,
  p_through date,
  p_page integer,
  p_driver_id uuid default null,
  p_truck_id uuid default null
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_term text := lower(btrim(left(coalesce(p_search, ''), 120)));
  v_plate text := regexp_replace(v_term, '[[:space:]]', '', 'g');
  v_page integer := greatest(1, coalesce(p_page, 1));
  v_result jsonb;
begin
  perform private.require_active_leadership('admin_dispatch_history_page');

  if coalesce(p_status, 'all') not in ('all', 'quoted', 'placed', 'accepted', 'in_transit', 'delivered', 'cancelled')
     or coalesce(p_evidence, 'all') not in ('all', 'available', 'missing')
     or (p_from is not null and p_through is not null and p_from > p_through) then
    raise exception 'Invalid Dispatch history filters' using errcode = '22023';
  end if;

  with matched as materialized (
    select o.id, o.tracking_id, o.status, o.payment_status, o.pickup_address, o.dropoff_address,
           o.driver_id, o.truck_id, d.full_name as driver_name, t.plate_number,
           confirmed.partner_name,
           o.price_etb, o.service_date, o.created_at, o.accepted_at, o.delivered_at, o.cancelled_at,
           proof.has_photo, proof.has_signature
    from public.orders o
    left join public.profiles d on d.id = o.driver_id
    left join public.trucks t on t.id = o.truck_id
    left join lateral (
      select org.name as partner_name
      from public.partner_job_requests request
      join public.partner_organizations org on org.id = request.partner_id
      where request.order_id = o.id and request.status = 'confirmed'
      order by request.created_at desc, request.id desc
      limit 1
    ) confirmed on true
    cross join lateral (
      select coalesce(bool_or(nullif(btrim(p.photo_path), '') is not null), false) as has_photo,
             coalesce(bool_or(nullif(btrim(p.signature_path), '') is not null), false) as has_signature
      from (
        select d.photo_path, d.signature_path from public.delivery_proofs d where d.order_id = o.id
        union all
        select c.photo_path, c.signature_path from public.admin_delivery_completions c where c.order_id = o.id
      ) p
    ) proof
    where (coalesce(p_status, 'all') = 'all' or o.status::text = p_status)
      and (p_from is null or o.created_at >= p_from::timestamp at time zone 'Africa/Addis_Ababa')
      and (p_through is null or o.created_at < (p_through + 1)::timestamp at time zone 'Africa/Addis_Ababa')
      and (coalesce(p_evidence, 'all') = 'all'
           or (p_evidence = 'available' and (proof.has_photo or proof.has_signature))
           or (p_evidence = 'missing' and not (proof.has_photo or proof.has_signature)))
      and (p_driver_id is null or o.driver_id = p_driver_id or exists (
        select 1 from public.order_assignment_history h where h.order_id = o.id
          and p_driver_id in (h.old_driver_id, h.new_driver_id)
      ))
      and (p_truck_id is null or o.truck_id = p_truck_id or exists (
        select 1 from public.order_assignment_history h where h.order_id = o.id
          and p_truck_id in (h.old_truck_id, h.new_truck_id)
      ))
      and (
        v_term = '' or strpos(lower(o.tracking_id), v_term) > 0
        or d.id::text = v_term
        or strpos(lower(coalesce(d.full_name, '')), v_term) > 0
        or strpos(coalesce(d.phone, ''), v_term) > 0
        or (v_plate <> '' and strpos(regexp_replace(lower(coalesce(t.plate_number, '')), '[[:space:]]', '', 'g'), v_plate) > 0)
        or strpos(lower(coalesce(confirmed.partner_name, '')), v_term) > 0
        or exists (
          select 1 from public.order_assignment_history h
          where h.order_id = o.id and (
            v_term in (h.old_driver_id::text, h.new_driver_id::text)
            or exists (
              select 1 from public.profiles hd where hd.id in (h.old_driver_id, h.new_driver_id)
                and (strpos(lower(coalesce(hd.full_name, '')), v_term) > 0 or strpos(coalesce(hd.phone, ''), v_term) > 0)
            )
            or (v_plate <> '' and exists (
              select 1 from public.trucks ht where ht.id in (h.old_truck_id, h.new_truck_id)
                and strpos(regexp_replace(lower(ht.plate_number), '[[:space:]]', '', 'g'), v_plate) > 0
            ))
          )
        )
      )
  ), windowed as (
    select * from matched
    order by created_at desc, id desc
    limit 50 offset (v_page::bigint - 1) * 50
  )
  select jsonb_build_object(
    'total', (select count(*) from matched),
    'page', v_page,
    'rows', coalesce((select jsonb_agg(to_jsonb(windowed) order by created_at desc, id desc) from windowed), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;

revoke all on function public.admin_dispatch_history_page(text,text,text,date,date,integer,uuid,uuid) from public, anon;
grant execute on function public.admin_dispatch_history_page(text,text,text,date,date,integer,uuid,uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
