-- Read-only, complete active-trip search; never derive operational lists from dashboard previews.
create or replace function public.admin_live_trips_page(
  p_page integer default 1,
  p_search text default null,
  p_status text default 'all',
  p_selected_order_id uuid default null
) returns jsonb
language plpgsql stable security definer set search_path = ''
as $function$
declare result jsonb;
begin
  perform private.require_active_leadership('admin_live_trips_page');
  with input as (
    select greatest(coalesce(p_page,1),1) requested_page,
      nullif(left(btrim(p_search),120),'') needle,
      regexp_replace(lower(left(btrim(p_search),120)),'[^a-z0-9]','','g') needle_key,
      case when p_status in ('accepted','in_transit') then p_status else 'all' end selected_status
  ), base as materialized (
    select o.id,o.tracking_id,o.customer_name,o.customer_phone,o.pickup_address,o.dropoff_address,
      o.cargo_description,o.vehicle_type,o.price_etb,o.status::text status,o.payment_status,
      o.driver_id,o.truck_id,p.full_name driver_name,p.phone driver_phone,t.plate_number,t.gps_provider,t.created_at truck_created_at,t.capacity_tons truck_capacity_tons,t.status truck_status,p.driver_status::text driver_status,
      concat_ws(' · ',p.full_name,t.plate_number) assignment_label,
      o.service_date,o.accepted_at,o.delivered_at,o.cancellation_reason,o.cancellation_source,o.cancelled_at,o.created_at
    from public.orders o
    left join public.profiles p on p.id=o.driver_id
    left join public.trucks t on t.id=o.truck_id
    where o.status in ('accepted','in_transit')
  ), matches as materialized (
    select b.* from base b cross join input i
    where (i.selected_status='all' or b.status=i.selected_status)
      and (i.needle is null
        or position(lower(i.needle) in lower(concat_ws(' ',b.tracking_id,b.plate_number,b.driver_name,b.driver_phone,b.pickup_address,b.dropoff_address)))>0
        or (length(i.needle_key)>0 and (
          position(i.needle_key in regexp_replace(lower(coalesce(b.plate_number,'')),'[^a-z0-9]','','g'))>0
          or position(i.needle_key in regexp_replace(lower(coalesce(b.tracking_id,'')),'[^a-z0-9]','','g'))>0)))
  ), stats as (
    select count(*) total,greatest(1,ceil(count(*)/50.0)::integer) total_pages from matches
  ), paging as (
    select least(i.requested_page,s.total_pages) page,s.total,s.total_pages from input i cross join stats s
  ), page_rows as (
    select m.* from matches m order by coalesce(m.accepted_at,m.created_at) desc,m.id desc
    limit 50 offset (select (page-1)::bigint*50 from paging)
  )
  select jsonb_build_object(
    'rows',coalesce((select jsonb_agg(to_jsonb(r) order by coalesce(r.accepted_at,r.created_at) desc,r.id desc) from page_rows r),'[]'::jsonb),
    'selected',(select to_jsonb(b) from base b where b.id=p_selected_order_id),
    'total',(select total from paging),'page',(select page from paging),'pageSize',50,'totalPages',(select total_pages from paging),
    'totalActive',(select count(*) from base),
    'statusCounts',jsonb_build_object('accepted',(select count(*) from base where status='accepted'),'in_transit',(select count(*) from base where status='in_transit'))
  ) into result;
  return result;
end;
$function$;
revoke all on function public.admin_live_trips_page(integer,text,text,uuid) from public,anon;
grant execute on function public.admin_live_trips_page(integer,text,text,uuid) to authenticated;
notify pgrst,'reload schema';
