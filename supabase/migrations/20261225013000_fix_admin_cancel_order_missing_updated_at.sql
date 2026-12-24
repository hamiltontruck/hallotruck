begin;

-- orders records cancellation time in cancelled_at; it has no updated_at column.
CREATE OR REPLACE FUNCTION public.admin_cancel_order(p_order_id uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor_id uuid := auth.uid(); v_status public.order_status; v_old_driver_id uuid; v_old_truck_id uuid; v_reason text := btrim(coalesce(p_reason, ''));
begin
 perform private.require_active_leadership('admin_cancel_order');
 if char_length(v_reason) not between 5 and 500 then raise exception 'Cancellation reason must be between 5 and 500 characters'; end if;
 select o.status,o.driver_id,o.truck_id into v_status,v_old_driver_id,v_old_truck_id from public.orders o where o.id=p_order_id for update;
 if not found then raise exception 'Order not found'; end if;
 if v_status='delivered'::public.order_status then raise exception 'Delivered orders cannot be cancelled'; end if;
 if v_status='cancelled'::public.order_status then raise exception 'Order is already cancelled'; end if;
 if v_old_truck_id is not null then perform 1 from public.trucks t where t.id=v_old_truck_id for update; end if;
 update public.orders set status='cancelled'::public.order_status,cancellation_reason=v_reason,cancelled_at=now(),cancelled_by=v_actor_id,cancellation_source='admin' where id=p_order_id;
 update public.customer_dispatch_requests set status='cancelled',updated_at=now() where order_id=p_order_id and status='requested';
 if v_old_truck_id is not null and not exists(select 1 from public.orders active_order where active_order.id<>p_order_id and active_order.truck_id=v_old_truck_id and active_order.status in ('accepted'::public.order_status,'in_transit'::public.order_status)) then
  update public.trucks set status='available',driver_id=private.driver_for_vehicle_release(id,driver_id),updated_at=now() where id=v_old_truck_id;
 end if;
 insert into public.order_assignment_history(order_id,action,reason,actor_id,old_driver_id,new_driver_id,old_truck_id,new_truck_id) values(p_order_id,'cancel',v_reason,v_actor_id,v_old_driver_id,null,v_old_truck_id,null);
end; $function$;

commit;
