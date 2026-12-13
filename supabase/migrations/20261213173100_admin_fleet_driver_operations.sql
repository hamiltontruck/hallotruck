begin;

-- Operational employer control is independent of onboarding and driver GPS presence.
create table private.driver_operational_state (
  driver_id uuid primary key references public.profiles(id),
  active boolean not null,
  updated_at timestamptz not null default now()
);
create table private.driver_operational_history (
  id bigint generated always as identity primary key,
  driver_id uuid not null references public.profiles(id),
  actor_id uuid not null references public.profiles(id),
  previous_active boolean not null,
  new_active boolean not null,
  reason text not null check (char_length(btrim(reason)) between 5 and 500),
  created_at timestamptz not null default now(),
  check (previous_active <> new_active)
);
revoke all on private.driver_operational_state, private.driver_operational_history from public, anon, authenticated;

create function public.admin_fleet_driver_roster_page(
  p_scope text, p_search text, p_active boolean, p_page integer
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_query text := lower(btrim(left(coalesce(p_search, ''), 120)));
  v_plate text := regexp_replace(v_query, '[[:space:]]', '', 'g');
  v_page integer := greatest(1, coalesce(p_page, 1));
  v_result jsonb;
begin
  perform private.require_active_leadership('admin_fleet_driver_roster_page');
  with roster as materialized (
    select r.id, r.full_name, r.phone, r.driver_status, r.partner_id, r.partner_name,
           r.truck_id, r.plate_number, p.created_at as registered_at,
           coalesce(s.active, true) as active, s.updated_at as status_updated_at
    from public.list_admin_driver_roster(p_scope) r
    join public.profiles p on p.id = r.id
    left join private.driver_operational_state s on s.driver_id = r.id
    where (p_active is null or coalesce(s.active, true) = p_active)
      and (v_query = '' or r.id::text = v_query
        or strpos(lower(coalesce(r.full_name, '')), v_query) > 0
        or strpos(coalesce(r.phone, ''), v_query) > 0
        or strpos(lower(coalesce(r.partner_name, '')), v_query) > 0
        or (v_plate <> '' and strpos(regexp_replace(lower(coalesce(r.plate_number, '')), '[[:space:]]', '', 'g'), v_plate) > 0)
        or (v_plate <> '' and exists (
          select 1 from public.order_assignment_history h
          join public.trucks t on (h.old_driver_id = r.id and t.id = h.old_truck_id)
                                or (h.new_driver_id = r.id and t.id = h.new_truck_id)
          where strpos(regexp_replace(lower(t.plate_number), '[[:space:]]', '', 'g'), v_plate) > 0
        ))
        or (v_plate <> '' and exists (
          select 1 from public.orders o join public.trucks t on t.id = o.truck_id
          where o.driver_id = r.id and strpos(regexp_replace(lower(t.plate_number), '[[:space:]]', '', 'g'), v_plate) > 0
        ))
      )
  ), windowed as (
    select * from roster order by full_name nulls last, id limit 50 offset (v_page::bigint - 1) * 50
  )
  select jsonb_build_object('total', (select count(*) from roster), 'page', v_page,
    'rows', coalesce((select jsonb_agg(to_jsonb(w) order by w.full_name nulls last, w.id) from windowed w), '[]'::jsonb))
  into v_result;
  return v_result;
end;
$$;

create function public.admin_vehicle_history_page(p_plate text, p_page integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_plate text := regexp_replace(lower(btrim(left(coalesce(p_plate, ''), 120))), '[[:space:]]', '', 'g');
  v_page integer := greatest(1, coalesce(p_page, 1));
  v_result jsonb;
begin
  perform private.require_active_leadership('admin_vehicle_history_page');
  with matched as materialized (
    select t.id, t.plate_number, t.status::text as status, t.created_at as registered_at,
      t.driver_id, d.full_name as driver_name, o.name as partner_name
    from public.trucks t
    left join public.profiles d on d.id = t.driver_id
    left join public.partner_organizations o on o.id = t.partner_id
    where v_plate = '' or t.id::text = v_plate
      or strpos(regexp_replace(lower(t.plate_number), '[[:space:]]', '', 'g'), v_plate) > 0
  ), windowed as (
    select * from matched order by plate_number, id limit 50 offset (v_page::bigint - 1) * 50
  )
  select jsonb_build_object('total', (select count(*) from matched), 'page', v_page,
    'rows', coalesce((select jsonb_agg(to_jsonb(w) order by w.plate_number, w.id) from windowed w), '[]'::jsonb))
  into v_result;
  return v_result;
end;
$$;

revoke all on function public.admin_vehicle_history_page(text,integer) from public, anon;
grant execute on function public.admin_vehicle_history_page(text,integer) to authenticated;

create function public.admin_set_driver_operational_status(
  p_driver_id uuid, p_active boolean, p_expected_active boolean, p_reason text
) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_previous boolean;
  v_driver_status text;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  perform private.require_active_leadership('admin_set_driver_operational_status');
  if p_active is null or p_expected_active is null or char_length(v_reason) not between 5 and 500 then
    raise exception 'Operational status and a reason of 5 to 500 characters are required' using errcode = '22023';
  end if;

  -- New order/truck assignments acquire the same driver lock.
  select p.driver_status::text into v_driver_status
  from public.profiles p where p.id = p_driver_id and p.role::text = 'driver' for update;
  if not found then raise exception 'Driver not found'; end if;
  perform private.require_active_leadership('admin_set_driver_operational_status');
  select coalesce((select s.active from private.driver_operational_state s where s.driver_id = p_driver_id), true) into v_previous;

  if p_expected_active <> v_previous then raise exception 'Driver status changed. Refresh before saving'; end if;
  if p_active = v_previous then return v_previous; end if;
  if p_active and v_driver_status is distinct from 'approved' then
    raise exception 'Only an approved driver can be made operationally active';
  end if;
  if not p_active and exists (
    select 1 from public.orders o where o.driver_id = p_driver_id and o.status::text in ('accepted', 'in_transit')
  ) then raise exception 'Driver has an ongoing assigned trip'; end if;

  insert into private.driver_operational_state(driver_id, active)
  values (p_driver_id, p_active)
  on conflict (driver_id) do update set active = excluded.active, updated_at = now();
  insert into private.driver_operational_history(driver_id, actor_id, previous_active, new_active, reason)
  values (p_driver_id, auth.uid(), v_previous, p_active, v_reason);
  return p_active;
end;
$$;

create function private.guard_inactive_driver_assignment() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.driver_id is null then return new; end if;
  if tg_op = 'UPDATE' and new.driver_id is not distinct from old.driver_id then
    if tg_table_name <> 'orders' then return new; end if;
    if new.status::text not in ('accepted', 'in_transit')
       or old.status::text in ('accepted', 'in_transit') then return new; end if;
  end if;

  perform p.id from public.profiles p where p.id = new.driver_id for update;
  if exists (select 1 from private.driver_operational_state s where s.driver_id = new.driver_id and not s.active) then
    raise exception 'Driver is operationally inactive' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger orders_operational_driver_guard before insert or update of driver_id, status on public.orders
for each row execute function private.guard_inactive_driver_assignment();
create trigger trucks_operational_driver_guard before insert or update of driver_id on public.trucks
for each row execute function private.guard_inactive_driver_assignment();

revoke all on function private.guard_inactive_driver_assignment() from public, anon, authenticated;
revoke all on function public.admin_fleet_driver_roster_page(text,text,boolean,integer),
  public.admin_set_driver_operational_status(uuid,boolean,boolean,text) from public, anon;
grant execute on function public.admin_fleet_driver_roster_page(text,text,boolean,integer),
  public.admin_set_driver_operational_status(uuid,boolean,boolean,text) to authenticated;
notify pgrst, 'reload schema';
commit;
