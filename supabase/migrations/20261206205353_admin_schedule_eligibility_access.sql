begin;
-- Keep the internal payment predicate inaccessible to direct client calls.
-- Admin scheduling uses this narrow endpoint with authoritative role validation.
create function public.admin_order_dispatch_ready(p_order_id uuid)
returns boolean language plpgsql stable security definer set search_path='' as $$
begin
 perform private.require_active_leadership('admin_order_dispatch_ready');
 if not exists(select 1 from public.orders where id=p_order_id) then raise exception 'Order not found';end if;
 return public.order_payment_ready_for_dispatch(p_order_id);
end$$;
revoke all on function public.admin_order_dispatch_ready(uuid) from public,anon;
grant execute on function public.admin_order_dispatch_ready(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
