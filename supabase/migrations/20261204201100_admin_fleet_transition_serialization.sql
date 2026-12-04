create or replace function public.admin_set_truck_operational_status(
  p_truck_id uuid,
  p_status text,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_status text := lower(btrim(coalesce(p_status, '')));
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_has_active_trip boolean;
begin
  if v_actor is null or not coalesce(private.is_admin_or_ceo(), false) then
    raise exception 'Admin or CEO access required' using errcode = '42501';
  end if;
  if v_status not in ('available', 'assigned', 'on_trip', 'maintenance', 'suspended', 'inactive') then
    raise exception 'Invalid truck operational status';
  end if;
  if v_reason is null or char_length(v_reason) < 3 then raise exception 'Status change reason is required'; end if;
  perform 1 from public.trucks where id = p_truck_id for update;
  if not found then raise exception 'Truck not found'; end if;
  select exists (
    select 1 from public.orders active_order
    where active_order.truck_id = p_truck_id
      and active_order.status in ('accepted'::public.order_status, 'in_transit'::public.order_status)
  ) into v_has_active_trip;
  if v_has_active_trip and v_status <> 'on_trip' then
    raise exception 'Truck has an active trip and cannot leave On Trip status';
  end if;
  if v_status = 'assigned' and not exists (
    select 1 from public.trucks where id = p_truck_id and driver_id is not null
  ) then raise exception 'Assign a driver before setting the truck to Assigned'; end if;
  if not v_has_active_trip and v_status = 'on_trip' then
    raise exception 'On Trip status requires an active trip';
  end if;

  perform set_config('app.fleet_change_source', 'admin', true);
  perform set_config('app.fleet_change_reason', v_reason, true);
  update public.trucks
  set status = v_status,
      driver_id = case when v_status in ('available', 'maintenance', 'suspended', 'inactive') then null else driver_id end,
      updated_at = now()
  where id = p_truck_id;
  if not found then raise exception 'Truck not found'; end if;
end;
$$;

create or replace function public.admin_assign_fleet_driver(
  p_truck_id uuid,
  p_driver_id uuid,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_has_active_trip boolean;
begin
  if auth.uid() is null or not coalesce(private.is_admin_or_ceo(), false) then
    raise exception 'Admin or CEO access required' using errcode = '42501';
  end if;
  if v_reason is null or char_length(v_reason) < 3 then raise exception 'Assignment reason is required'; end if;
  if p_driver_id is not null and not exists (
    select 1 from public.profiles profile
    where profile.id = p_driver_id and profile.role::text = 'driver'
      and profile.driver_status = 'approved'
  ) then raise exception 'Approved Driver account not found'; end if;
  perform 1 from public.trucks where id = p_truck_id for update;
  if not found then raise exception 'Truck not found'; end if;
  select exists (
    select 1 from public.orders active_order
    where active_order.truck_id = p_truck_id
      and active_order.status in ('accepted'::public.order_status, 'in_transit'::public.order_status)
  ) into v_has_active_trip;
  if v_has_active_trip then raise exception 'Driver assignment cannot change during an active trip'; end if;
  if p_driver_id is not null then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('fleet-driver:' || p_driver_id::text, 0));
  end if;
  if p_driver_id is not null and exists (
    select 1 from public.trucks truck
    where truck.driver_id = p_driver_id and truck.id <> p_truck_id
      and truck.status in ('assigned', 'on_trip')
  ) then raise exception 'Driver is already assigned to another active vehicle'; end if;

  perform set_config('app.fleet_change_source', 'admin', true);
  perform set_config('app.fleet_change_reason', v_reason, true);
  update public.trucks
  set driver_id = p_driver_id,
      status = case when p_driver_id is null then 'available' else 'assigned' end,
      updated_at = now()
  where id = p_truck_id and status not in ('maintenance', 'suspended', 'inactive');
  if not found then raise exception 'Available fleet vehicle not found'; end if;
end;
$$;

revoke all on function public.admin_assign_fleet_driver(uuid, uuid, text), public.admin_set_truck_operational_status(uuid, text, text) from public, anon;
grant execute on function public.admin_assign_fleet_driver(uuid, uuid, text), public.admin_set_truck_operational_status(uuid, text, text) to authenticated;
