begin;
-- HALLO drivers may take sequential jobs on the same day after completion.
-- Preserve financial/ownership/document/dispatch gates and Partner calendar policy.

CREATE OR REPLACE FUNCTION private.hallo_order_visibility_v2_calendar_core(p_order_id uuid, p_vehicle_type text, p_cargo_weight_tons numeric)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with target_order as (
    select o.service_date
    from public.orders o
    where o.id = p_order_id
  ),
  active_request as (
    select request.driver_id, request.truck_id
    from public.customer_dispatch_requests request
    where request.order_id = p_order_id
      and request.status = 'requested'
    limit 1
  )
  select
    auth.uid() is not null
    and public.is_approved_driver()
    and public.order_payment_ready_for_dispatch(p_order_id)
    and not exists (
      select 1
      from public.orders scheduled
      where scheduled.driver_id = auth.uid()
        and scheduled.status in ('accepted'::public.order_status, 'in_transit'::public.order_status)
        and scheduled.id <> p_order_id
    )
    and (
      not exists (select 1 from active_request)
      or exists (
        select 1 from active_request
        where active_request.driver_id = auth.uid()
      )
    )
    and exists (
      select 1
      from public.trucks t
      where (
          t.created_by = auth.uid()
          or t.driver_id = auth.uid()
        )
        and (
          (t.status = 'available' and (t.driver_id is null or t.driver_id = auth.uid()))
          or (t.status = 'assigned' and t.driver_id = auth.uid())
        )
        and public.truck_type_can_fulfill(p_vehicle_type, t.vehicle_type)
        and (
          p_cargo_weight_tons is null
          or (t.capacity_tons is not null and t.capacity_tons >= p_cargo_weight_tons)
        )
        and public.dispatch_documents_valid(auth.uid(), t.id)
        and not exists (
          select 1
          from public.orders active_order
          where active_order.truck_id = t.id
            and active_order.status in (
              'accepted'::public.order_status,
              'in_transit'::public.order_status
            )
        )
        and (
          not exists (select 1 from active_request)
          or exists (
            select 1 from active_request
            where active_request.driver_id = auth.uid()
              and active_request.truck_id = t.id
          )
        )
    );
$function$;

CREATE OR REPLACE FUNCTION public.driver_available_trucks_for_order_v2_calendar_unchecked_2026092(p_order_id uuid)
 RETURNS TABLE(id uuid, plate_number text, vehicle_type text, capacity_tons numeric, status text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  current_user_id uuid := auth.uid();
  requested_vehicle_type text;
  requested_weight numeric;
  target_driver_id uuid;
  target_truck_id uuid;
  v_service_date date;
begin
 perform private.require_hallo_driver();
  if current_user_id is null then raise exception 'Authentication required'; end if;
  if not public.is_approved_driver() then raise exception 'Driver account is not approved'; end if;
  if public.driver_commission_balance(current_user_id) > 0.005 then
    raise exception 'Commission settlement required before accepting another load';
  end if;
  if not public.order_payment_ready_for_dispatch(p_order_id) then return; end if;

  select o.vehicle_type, o.cargo_weight_tons, o.service_date
    into requested_vehicle_type, requested_weight, v_service_date
  from public.orders o
  where o.id = p_order_id
    and o.status = 'placed'::public.order_status
    and o.driver_id is null;

  if requested_vehicle_type is null or v_service_date is null then return; end if;

  if exists (
    select 1
    from public.orders scheduled
    where scheduled.driver_id = current_user_id
      and scheduled.status in ('accepted'::public.order_status, 'in_transit'::public.order_status)
      and scheduled.id <> p_order_id
  ) then
    return;
  end if;

  select request.driver_id, request.truck_id
    into target_driver_id, target_truck_id
  from public.customer_dispatch_requests request
  where request.order_id = p_order_id
    and request.status = 'requested'
  limit 1;

  if target_driver_id is not null and target_driver_id <> current_user_id then return; end if;

  return query
  select t.id, t.plate_number, t.vehicle_type, t.capacity_tons, t.status::text
  from public.trucks t
  where (
      t.created_by = current_user_id
      or t.driver_id = current_user_id
      or (target_driver_id = current_user_id and target_truck_id = t.id)
    )
    and (
      (t.status = 'available' and (t.driver_id is null or t.driver_id = current_user_id))
      or (t.status = 'assigned' and t.driver_id = current_user_id)
    )
    and public.truck_type_can_fulfill(requested_vehicle_type, t.vehicle_type)
    and (
      requested_weight is null
      or (t.capacity_tons is not null and t.capacity_tons >= requested_weight)
    )
    and public.dispatch_documents_valid(current_user_id, t.id)
    and not exists (
      select 1
      from public.orders active_order
      where active_order.truck_id = t.id
        and active_order.status in (
          'accepted'::public.order_status,
          'in_transit'::public.order_status
        )
    )
    and (target_truck_id is null or t.id = target_truck_id)
  order by
    case when target_truck_id = t.id then 0 else 1 end,
    case when lower(btrim(t.vehicle_type)) = lower(btrim(requested_vehicle_type)) then 0 else 1 end,
    t.capacity_tons asc nulls last,
    t.updated_at asc nulls first;
end;
$function$;

CREATE OR REPLACE FUNCTION public.claim_order_with_truck_v2_calendar_unchecked_20260927(p_order_id uuid, p_truck_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  current_user_id uuid := auth.uid();
  requested_vehicle_type text;
  requested_weight numeric;
  truck_vehicle_type text;
  truck_capacity numeric;
  truck_status text;
  truck_driver_id uuid;
  truck_created_by uuid;
  target_driver_id uuid;
  target_truck_id uuid;
  v_service_date date;
  affected_rows integer;
begin
  if current_user_id is null then raise exception 'Authentication required'; end if;
  if not public.is_approved_driver() then raise exception 'Driver account is not approved'; end if;
  if public.driver_commission_balance(current_user_id) > 0.005 then
    raise exception 'Commission settlement required before accepting another load';
  end if;

  select o.vehicle_type, o.cargo_weight_tons, o.service_date
    into requested_vehicle_type, requested_weight, v_service_date
  from public.orders o
  where o.id = p_order_id
    and o.driver_id is null
    and o.status = 'placed'::public.order_status
  for update;

  if not found then return false; end if;

  select request.driver_id, request.truck_id
    into target_driver_id, target_truck_id
  from public.customer_dispatch_requests request
  where request.order_id = p_order_id
    and request.status = 'requested'
  limit 1;

  if target_driver_id is not null
     and (target_driver_id <> current_user_id or target_truck_id <> p_truck_id) then
    raise exception 'This customer requested a different driver or truck';
  end if;

  if exists (
    select 1
    from public.orders scheduled
    where scheduled.driver_id = current_user_id
      and scheduled.status in ('accepted'::public.order_status, 'in_transit'::public.order_status)
      and scheduled.id <> p_order_id
  ) then
    raise exception 'You already have an active load';
  end if;

  select t.vehicle_type, t.capacity_tons, t.status::text, t.driver_id, t.created_by
    into truck_vehicle_type, truck_capacity, truck_status, truck_driver_id, truck_created_by
  from public.trucks t
  where t.id = p_truck_id
  for update;

  if not found then raise exception 'Selected truck was not found'; end if;

  if not (
    truck_created_by = current_user_id
    or truck_driver_id = current_user_id
    or (target_driver_id = current_user_id and target_truck_id = p_truck_id)
  ) then
    raise exception 'Selected truck is not registered or requested for this driver';
  end if;

  if not public.truck_type_can_fulfill(requested_vehicle_type, truck_vehicle_type) then
    raise exception 'Selected % truck cannot take this % load', truck_vehicle_type, requested_vehicle_type;
  end if;

  if requested_weight is not null
     and (truck_capacity is null or truck_capacity < requested_weight) then
    raise exception 'Selected truck capacity is below the required % tons', requested_weight;
  end if;

  if not public.dispatch_documents_valid(current_user_id, p_truck_id) then
    raise exception 'Driver or truck documents are incomplete, expired, or not verified';
  end if;

  if exists (
    select 1
    from public.orders active_order
    where active_order.truck_id = p_truck_id
      and active_order.status in ('accepted'::public.order_status, 'in_transit'::public.order_status)
  ) then
    raise exception 'Selected truck already has active work';
  end if;

  if not (
    (truck_status = 'available' and (truck_driver_id is null or truck_driver_id = current_user_id))
    or (truck_status = 'assigned' and truck_driver_id = current_user_id)
  ) then
    raise exception 'Selected truck is no longer available';
  end if;

  update public.trucks
  set status = 'assigned', driver_id = current_user_id, updated_at = now()
  where id = p_truck_id;

  update public.orders
  set driver_id = current_user_id,
      truck_id = p_truck_id,
      status = 'accepted'::public.order_status,
      accepted_at = now()
  where id = p_order_id
    and driver_id is null
    and status = 'placed'::public.order_status;

  get diagnostics affected_rows = row_count;
  if affected_rows <> 1 then return false; end if;
  return true;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_available_jobs_v3()
 RETURNS TABLE(id uuid, tracking_id text, pickup_address text, dropoff_address text, vehicle_type text, distance_km numeric, price_etb numeric, cargo_description text, service_date date, acceptance_block_reason text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    null::text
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

CREATE OR REPLACE FUNCTION public.guard_driver_daily_assignment()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
declare v_conflict uuid;
begin
  if tg_op = 'INSERT' and auth.uid() = new.customer_id and new.driver_id is not null then
    raise exception 'Customers cannot assign a driver during order creation' using errcode = '42501';
  end if;
  if new.driver_id is null then return new; end if;
  -- Keep legacy assigned rows with a missing date completable.
  if new.service_date is null then
    if tg_op = 'INSERT' then
      raise exception 'Service date is required before driver assignment' using errcode = '23502';
    elsif new.driver_id is distinct from old.driver_id or new.service_date is distinct from old.service_date then
      raise exception 'Service date is required before driver assignment' using errcode = '23502';
    end if;
  end if;
  if exists(select 1 from public.partner_driver_ownership w where w.driver_id=new.driver_id) then
    -- This HALLO change does not alter Partner assignment policy.
    perform pg_advisory_xact_lock(hashtextextended(new.driver_id::text || ':' || new.service_date::text,0));
    select o.id into v_conflict from public.orders o where o.driver_id=new.driver_id
      and o.service_date=new.service_date and o.id<>new.id limit 1;
    if v_conflict is not null then
      raise exception 'Driver already has an assignment for service date %',new.service_date using errcode='23505';
    end if;
    return new;
  end if;
  if new.status not in ('accepted'::public.order_status,'in_transit'::public.order_status) then return new; end if;
  -- Serialize every HALLO assignment path, including direct Admin updates.
  perform pg_advisory_xact_lock(hashtextextended('hallo-driver:' || new.driver_id::text,0));
  if new.truck_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('hallo-truck:' || new.truck_id::text,0));
  end if;
  select o.id into v_conflict from public.orders o where o.id<>new.id
    and o.status in ('accepted'::public.order_status,'in_transit'::public.order_status)
    and (o.driver_id=new.driver_id or (new.truck_id is not null and o.truck_id=new.truck_id)) limit 1;
  if v_conflict is not null then
    raise exception 'Driver or truck already has active work' using errcode='23505';
  end if;
  return new;
end;
$function$;
revoke all on function public.guard_driver_daily_assignment() from public,anon,authenticated;
drop trigger if exists trg_orders_driver_daily_assignment on public.orders;
create trigger trg_orders_driver_daily_assignment before insert or update of driver_id,truck_id,service_date,status on public.orders
for each row execute function public.guard_driver_daily_assignment();
comment on function public.guard_driver_daily_assignment() is 'HALLO: one active driver/truck assignment; completed/cancelled work releases eligibility. Partner calendar policy preserved.';
comment on function public.get_available_jobs_v3() is 'Newest matching orders for free HALLO drivers; completed assignments do not consume a service date.';
notify pgrst,'reload schema';
commit;
