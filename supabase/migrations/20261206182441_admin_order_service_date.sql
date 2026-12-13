begin;
create table public.admin_order_schedule_history (
 id uuid primary key default gen_random_uuid(),
 order_id uuid not null references public.orders(id),
 actor_id uuid not null,
 old_service_date date,
 new_service_date date not null,
 reason text not null check(char_length(btrim(reason)) between 5 and 500),
 created_at timestamptz not null default now()
);
create index admin_order_schedule_history_order_idx on public.admin_order_schedule_history(order_id,created_at desc);
create function private.admin_schedule_read_allowed() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles where id=auth.uid() and role::text in('admin','ceo') and driver_status::text is distinct from 'suspended');
$$;
revoke all on function private.admin_schedule_read_allowed() from public,anon;
grant execute on function private.admin_schedule_read_allowed() to authenticated;
alter table public.admin_order_schedule_history enable row level security;
revoke all on public.admin_order_schedule_history from public,anon,authenticated;
grant select on public.admin_order_schedule_history to authenticated;
create policy admin_schedule_read on public.admin_order_schedule_history for select to authenticated using(private.admin_schedule_read_allowed());
create function private.admin_schedule_immutable() returns trigger language plpgsql set search_path='' as $$begin raise exception 'Service-date history is immutable';end$$;
revoke all on function private.admin_schedule_immutable() from public,anon,authenticated;
create trigger admin_schedule_immutable before update or delete on public.admin_order_schedule_history for each row execute function private.admin_schedule_immutable();
create function public.admin_reschedule_order(p_order_id uuid,p_service_date date,p_expected_date date,p_reason text)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_order public.orders%rowtype;v_actor uuid:=auth.uid();v_reason text:=btrim(p_reason);v_id uuid;
begin
 perform private.require_active_leadership('admin_reschedule_order');
 if p_service_date is null then raise exception 'Service date is required';end if;
 if p_service_date < (now() at time zone 'Africa/Addis_Ababa')::date then raise exception 'Service date cannot be in the past';end if;
 if v_reason is null or char_length(v_reason) not between 5 and 500 then raise exception 'Change reason must be 5 to 500 characters';end if;
 select * into v_order from public.orders where id=p_order_id for update;
 if not found then raise exception 'Order not found';end if;
 perform 1 from public.profiles where id=v_actor for share;
 perform private.require_active_leadership('admin_reschedule_order');
 if v_order.status::text not in('quoted','placed') or v_order.driver_id is not null or v_order.truck_id is not null then raise exception 'Only an unassigned quoted or placed order can be rescheduled';end if;
 if v_order.service_date is distinct from p_expected_date then
  select id into v_id from public.admin_order_schedule_history where order_id=p_order_id and actor_id=v_actor and old_service_date is not distinct from p_expected_date and new_service_date=p_service_date and reason=v_reason and v_order.service_date=p_service_date order by created_at desc limit 1;
  if v_id is not null then return v_id;end if;
  raise exception 'Service date changed. Refresh this order before saving';
 end if;
 if v_order.service_date is not distinct from p_service_date then raise exception 'Select a different service date';end if;
 insert into public.admin_order_schedule_history(order_id,actor_id,old_service_date,new_service_date,reason) values(p_order_id,v_actor,v_order.service_date,p_service_date,v_reason) returning id into v_id;
 update public.orders set service_date=p_service_date where id=p_order_id;
 return v_id;
end$$;
revoke all on function public.admin_reschedule_order(uuid,date,date,text) from public,anon;
grant execute on function public.admin_reschedule_order(uuid,date,date,text) to authenticated;
notify pgrst,'reload schema';
commit;
