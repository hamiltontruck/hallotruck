-- Draft RPC for QA review; not an automatically applied migration.
create function public.driver_wallet_finance_details(p_order_id uuid)
returns table(payment_id uuid, order_id uuid, gross_etb numeric, commission_etb numeric, driver_net_etb numeric, released_at timestamptz, commission_reversed_at timestamptz, deposit_consumed_etb numeric)
language plpgsql stable security definer set search_path = ''
as $$
begin
 if auth.uid() is null or not exists(select 1 from public.profiles p where p.id=auth.uid() and p.role::text='driver' and p.driver_status::text='approved') then return; end if;
 perform private.require_driver_workspace_access(p_order_id,null,auth.uid());
 return query select c.payment_id,c.order_id,c.gross_etb,c.commission_etb,c.driver_net_etb,c.released_at,c.commission_reversed_at,
 (select case when count(*)=1 then max(r.deposit_consumed_etb) else null end from public.driver_trip_payment_results r where r.payment_id=c.payment_id and r.order_id=c.order_id and r.assigned_driver_id=c.driver_id)
 from public.driver_payment_confirmations c
 join public.orders o on o.id=c.order_id
 join public.profiles p on p.id=c.driver_id
 where auth.uid() is not null and c.driver_id=auth.uid()
 and o.driver_id=auth.uid() and p.role::text='driver'
 and c.order_id=p_order_id and c.released_at is not null;
end;
$$;
revoke all on function public.driver_wallet_finance_details(uuid) from public, anon;
grant execute on function public.driver_wallet_finance_details(uuid) to authenticated;
