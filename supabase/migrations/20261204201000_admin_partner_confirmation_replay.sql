create or replace function public.admin_confirm_partner_job_request(
  p_request_id uuid,
  p_request_key uuid
)
returns public.partner_job_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_request public.partner_job_requests%rowtype;
  v_order public.orders%rowtype;
  v_truck public.trucks%rowtype;
  v_partner_vehicle public.partner_fleet_vehicles%rowtype;
  v_driver public.profiles%rowtype;
begin
  if v_actor is null or not coalesce(private.is_admin_or_ceo(), false) then
    raise exception 'Admin or CEO access required' using errcode = '42501';
  end if;
  if p_request_key is null then raise exception 'Partner assignment confirmation key is required'; end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_request_key::text,0));
  select * into v_request from public.partner_job_requests where confirmation_request_key=p_request_key;
  if found then
    if v_request.id is distinct from p_request_id then
      raise exception 'Confirmation key belongs to another Partner job';
    end if;
    return v_request;
  end if;

  select * into v_request from public.partner_job_requests where id=p_request_id for update;
  if not found then raise exception 'Partner job request not found'; end if;
  if v_request.status = 'confirmed' then return v_request; end if;
  if v_request.status <> 'accepted' then raise exception 'Only accepted Partner jobs can be confirmed'; end if;
  if not exists (
    select 1 from public.partner_organizations organization
    where organization.id=v_request.partner_id and organization.status='active'
  ) then raise exception 'Active Partner organization not found'; end if;

  select * into v_order from public.orders where id=v_request.order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if v_order.status::text <> 'placed' or v_order.driver_id is not null or v_order.truck_id is not null then
    raise exception 'Order is no longer available for Partner assignment';
  end if;

  select * into v_truck from public.trucks
  where id=v_request.selected_truck_id and partner_id=v_request.partner_id for update;
  if not found then raise exception 'Selected Partner truck was not found'; end if;
  select * into v_partner_vehicle from public.partner_fleet_vehicles
  where id=v_request.selected_partner_vehicle_id
    and partner_id=v_request.partner_id and truck_id=v_truck.id for update;
  if not found then raise exception 'Selected Partner fleet record was not found'; end if;
  select * into v_driver from public.profiles where id=v_request.selected_driver_id;
  if not found or v_driver.role::text <> 'driver' or v_driver.driver_status::text <> 'approved' then
    raise exception 'Selected Partner driver is not approved';
  end if;
  if v_partner_vehicle.assigned_driver_id is distinct from v_driver.id
     or v_truck.driver_id is distinct from v_driver.id then
    raise exception 'Partner truck driver assignment changed before confirmation';
  end if;
  if v_truck.status <> 'available' or v_partner_vehicle.status <> 'available' then
    raise exception 'Selected Partner truck is no longer available';
  end if;
  if exists (
    select 1 from public.orders active_order
    where active_order.id<>v_order.id and active_order.driver_id=v_driver.id
      and active_order.status in ('accepted'::public.order_status,'in_transit'::public.order_status)
  ) then raise exception 'Selected Partner driver already has an active trip'; end if;
  if exists (
    select 1 from public.orders active_order
    where active_order.id<>v_order.id and active_order.truck_id=v_truck.id
      and active_order.status in ('accepted'::public.order_status,'in_transit'::public.order_status)
  ) then raise exception 'Selected Partner truck already has an active trip'; end if;
  if not public.truck_type_can_fulfill(v_order.vehicle_type,v_truck.vehicle_type) then
    raise exception 'Selected Partner truck type cannot fulfil this order';
  end if;
  if v_order.cargo_weight_tons is not null
     and (v_truck.capacity_tons is null or v_truck.capacity_tons < v_order.cargo_weight_tons) then
    raise exception 'Selected Partner truck capacity is below the required cargo weight';
  end if;
  if not public.dispatch_documents_valid(v_driver.id,v_truck.id) then
    raise exception 'Driver or truck documents are incomplete, expired, or not verified';
  end if;

  update public.trucks set status='assigned',driver_id=v_driver.id,updated_at=now() where id=v_truck.id;
  update public.orders
  set truck_id=v_truck.id,driver_id=v_driver.id,status='accepted'::public.order_status,
      accepted_at=coalesce(accepted_at,now()),delivered_at=null
  where id=v_order.id;
  update public.partner_job_requests
  set status='confirmed',confirmation_request_key=p_request_key,
      confirmed_by=v_actor,confirmed_at=now(),updated_at=now()
  where id=v_request.id returning * into v_request;

  insert into public.partner_activity_log(partner_id,actor_id,action,entity_type,entity_id,metadata)
  values(v_request.partner_id,v_actor,'partner_job_confirmed','partner_job_request',v_request.id::text,
    jsonb_build_object('order_id',v_order.id,'tracking_id',v_order.tracking_id,'truck_id',v_truck.id,'driver_id',v_driver.id));
  return v_request;
end;
$$;

revoke all on function public.admin_confirm_partner_job_request(uuid, uuid) from public, anon;
grant execute on function public.admin_confirm_partner_job_request(uuid, uuid) to authenticated;
