-- Draft RPC for QA review; not an automatically applied migration.
create function public.driver_wallet_finance_details(p_order_id uuid)
returns table(payment_id uuid, order_id uuid, gross_etb numeric, commission_etb numeric, driver_net_etb numeric, released_at timestamptz, commission_reversed_at timestamptz)
language sql stable security definer set search_path = ''
as $$
 select c.payment_id,c.order_id,c.gross_etb,c.commission_etb,c.driver_net_etb,c.released_at,c.commission_reversed_at
 from public.driver_payment_confirmations c
 join public.orders o on o.id=c.order_id
 join public.profiles p on p.id=c.driver_id
 where auth.uid() is not null and c.driver_id=auth.uid()
 and o.driver_id=auth.uid() and p.role::text='driver'
 and c.order_id=p_order_id and c.released_at is not null
$$;
revoke all on function public.driver_wallet_finance_details(uuid) from public, anon;
grant execute on function public.driver_wallet_finance_details(uuid) to authenticated;
