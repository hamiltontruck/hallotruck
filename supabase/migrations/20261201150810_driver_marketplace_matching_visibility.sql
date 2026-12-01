begin;

-- Browse matching orders independently of the per-day acceptance limit.
-- Claim and assignment RPCs/guards remain authoritative and unchanged.
create or replace function public.get_available_jobs_v3()
returns table(
  id uuid, tracking_id text, pickup_address text, dropoff_address text,
  vehicle_type text, distance_km numeric, price_etb numeric,
  cargo_description text, service_date date, acceptance_block_reason text
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  current_user_id uuid := auth.uid();
begin
  perform private.require_hallo_driver();
  if current_user_id is null then raise exception 'Authentication required'; end if;
  if not public.is_approved_driver() then raise exception 'Approved driver account required'; end if;
  if exists (
    select 1 from public.orders active_order
    where active_order.driver_id = current_user_id
      and active_order.status in ('accepted'::public.order_status, 'in_transit'::public.order_status)
  ) then return; end if;
  return query
  select o.id, o.tracking_id, o.pickup_address, o.dropoff_address,
    o.vehicle_type, o.distance_km, o.price_etb, o.cargo_description, o.service_date,
    case when exists (
      select 1 from public.orders assigned
      where assigned.driver_id = current_user_id
        and assigned.service_date = o.service_date
        and assigned.id <> o.id
    ) then 'daily_limit'::text else null::text end
  from public.orders o
  where o.status = 'placed'::public.order_status
    and o.driver_id is null
    and o.service_date is not null
    -- Reuse ownership, type/capacity, documents, payment and dispatch isolation.
    and public.driver_can_view_available_order(o.id, o.vehicle_type, o.cargo_weight_tons)
  order by
    case when exists (
      select 1 from public.customer_dispatch_requests request
      where request.order_id = o.id and request.status = 'requested'
        and request.driver_id = current_user_id
    ) then 0 else 1 end,
    o.created_at desc, o.id;
end;
$function$;
revoke all on function public.get_available_jobs_v3() from public, anon;
grant execute on function public.get_available_jobs_v3() to authenticated;
comment on function public.get_available_jobs_v3() is
  'Matched HALLO orders, newest first; daily acceptance restrictions are explicit and do not hide orders. Assignment guards remain unchanged.';
commit;
