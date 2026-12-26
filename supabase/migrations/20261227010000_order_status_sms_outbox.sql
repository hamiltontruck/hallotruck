create schema if not exists app_private;

create table app_private.order_status_sms_outbox (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  customer_id uuid,
  event text not null check (event in ('in_transit', 'delivered')),
  recipient text not null check (recipient ~ '^[+]251[79][0-9]{8}$'),
  tracking_id text not null check (tracking_id ~ '^[A-Z0-9-]{1,48}$'),
  delivery_date date,
  state text not null default 'pending'
    check (state in ('pending', 'sending', 'accepted', 'rejected', 'needs_review')),
  created_at timestamptz not null default clock_timestamp(),
  claimed_at timestamptz,
  finished_at timestamptz,
  provider_message_id uuid,
  unique (order_id, event),
  check ((event = 'delivered') = (delivery_date is not null)),
  check ((state = 'accepted') = (provider_message_id is not null))
);

alter table app_private.order_status_sms_outbox enable row level security;
revoke all on table app_private.order_status_sms_outbox from public, anon, authenticated, service_role;

create index order_status_sms_pending_idx on app_private.order_status_sms_outbox (created_at, id)
  where state = 'pending';
create index order_status_sms_claimed_idx on app_private.order_status_sms_outbox (claimed_at)
  where state = 'sending';

create function app_private.normalize_order_sms_phone(p_phone text)
returns text
language sql immutable strict set search_path = ''
as $$
  select case
    when phone ~ '^0[79][0-9]{8}$' then '+251' || substr(phone, 2)
    when phone ~ '^251[79][0-9]{8}$' then '+' || phone
    when phone ~ '^[+]251[79][0-9]{8}$' then phone
  end
  from (select regexp_replace(p_phone, '[[:space:]()-]', '', 'g') as phone) normalized;
$$;

create function app_private.enqueue_order_status_sms()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_phone text;
  v_tracking text := upper(btrim(new.tracking_id));
begin
  if old.status is not distinct from new.status then return new; end if;

  if new.status::text = 'in_transit' then
    if old.status is null or old.status::text not in ('assigned', 'accepted')
      or new.driver_id is null or old.driver_id is distinct from new.driver_id then
      return new;
    end if;
  elsif new.status::text is distinct from 'delivered' then
    return new;
  end if;

  if v_tracking is null or v_tracking !~ '^[A-Z0-9-]{1,48}$' then
    return new;
  end if;

  v_phone := app_private.normalize_order_sms_phone(new.customer_phone);
  if v_phone is null then return new; end if;

  insert into app_private.order_status_sms_outbox (order_id, customer_id, event, recipient, tracking_id, delivery_date)
  values (
    new.id, new.customer_id, new.status::text, v_phone, v_tracking,
    case when new.status::text = 'delivered'
      then (coalesce(new.delivered_at, statement_timestamp()) at time zone 'Africa/Addis_Ababa')::date
    end
  )
  on conflict (order_id, event) do nothing;
  return new;
end;
$$;

create trigger enqueue_order_status_sms
after update of status on public.orders
for each row execute function app_private.enqueue_order_status_sms();

create function public.claim_order_status_sms(p_mode text, p_test_to text)
returns table (id uuid, event text, recipient text, tracking_id text, delivery_date text)
language plpgsql security definer set search_path = ''
as $$
begin
  if not coalesce(
    (p_mode = 'test' and p_test_to ~ '^[+]251[79][0-9]{8}$')
    or (p_mode = 'live' and p_test_to is null),
    false
  ) then
    raise exception 'Invalid SMS dispatch mode';
  end if;

  -- The provider may have accepted an interrupted send. Keep it for review.
  update app_private.order_status_sms_outbox
  set state = 'needs_review', finished_at = clock_timestamp()
  where state = 'sending' and claimed_at < now() - interval '10 minutes';

  return query
  with candidate as (
    select sms.id
    from app_private.order_status_sms_outbox sms
    join public.orders o on o.id = sms.order_id and o.customer_id is not distinct from sms.customer_id
    where sms.state = 'pending'
      and sms.created_at >= now() - interval '24 hours'
      and sms.recipient = app_private.normalize_order_sms_phone(o.customer_phone)
      and (
        (p_mode = 'test' and sms.recipient = p_test_to)
        or (p_mode = 'live' and (
          -- Order RLS only permits leadership to insert without a customer account.
          -- This includes staff-entered orders and canonical orders placed by partner approval.
          sms.customer_id is null
          or exists (
            select 1 from public.profiles p
            where p.id = sms.customer_id
              and sms.recipient = app_private.normalize_order_sms_phone(p.phone)
          )
          or exists (
            select 1 from auth.users u
            where u.id = sms.customer_id
              and u.phone_confirmed_at is not null
              and sms.recipient = app_private.normalize_order_sms_phone(u.phone)
          )
        ))
      )
      and not exists (
        select 1 from app_private.order_status_sms_outbox earlier
        where earlier.order_id = sms.order_id and sms.event = 'delivered'
          and earlier.event = 'in_transit' and earlier.state in ('pending', 'sending')
          and earlier.created_at >= now() - interval '24 hours'
          and earlier.recipient = sms.recipient
      )
    order by sms.created_at, sms.id
    limit 1
    for update of sms skip locked
  )
  update app_private.order_status_sms_outbox sms
  set state = 'sending', claimed_at = clock_timestamp()
  from candidate
  where sms.id = candidate.id
  returning sms.id, sms.event, sms.recipient, sms.tracking_id, to_char(sms.delivery_date, 'YYYY-MM-DD');
end;
$$;

create function public.finish_order_status_sms(p_id uuid, p_state text, p_message_id uuid)
returns boolean
language sql security definer set search_path = ''
as $$
  with finished as (
    update app_private.order_status_sms_outbox
    set state = p_state, provider_message_id = p_message_id, finished_at = clock_timestamp()
    where id = p_id and state = 'sending'
      and (
        (p_state = 'accepted' and p_message_id is not null)
        or (p_state in ('rejected', 'needs_review') and p_message_id is null)
      )
    returning 1
  )
  select exists (select 1 from finished);
$$;

revoke all on function app_private.normalize_order_sms_phone(text),
  app_private.enqueue_order_status_sms(),
  public.claim_order_status_sms(text, text),
  public.finish_order_status_sms(uuid, text, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.claim_order_status_sms(text, text),
  public.finish_order_status_sms(uuid, text, uuid) to service_role;
