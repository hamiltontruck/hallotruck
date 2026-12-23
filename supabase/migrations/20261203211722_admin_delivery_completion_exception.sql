begin;

create table public.admin_delivery_completions (
 id uuid primary key default gen_random_uuid(),
 order_id uuid not null unique references public.orders(id),
 request_id uuid not null unique,
 actor_id uuid not null,
 actor_name text not null,
 recipient_name text not null check(char_length(btrim(recipient_name)) between 2 and 200),
 reason text not null check(char_length(btrim(reason)) between 10 and 1000),
 missing_evidence_reason text,
 photo_path text,
 signature_path text,
 original_driver_id uuid not null,
 original_truck_id uuid not null,
 completed_at timestamptz not null default now(),
 completion_txid bigint not null default txid_current(),
 check ((photo_path is not null and signature_path is not null)
   or char_length(btrim(coalesce(missing_evidence_reason,''))) between 10 and 1000)
);
alter table public.admin_delivery_completions enable row level security;
revoke all on public.admin_delivery_completions from public,anon,authenticated;
grant select on public.admin_delivery_completions to authenticated;

create function private.admin_delivery_read_allowed() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles p where p.id=auth.uid()
   and p.role::text in ('admin','ceo') and coalesce(p.driver_status::text,'active')<>'suspended');
$$;
revoke all on function private.admin_delivery_read_allowed() from public,anon,authenticated;
grant execute on function private.admin_delivery_read_allowed() to authenticated;
create policy admin_delivery_leadership_read on public.admin_delivery_completions for select to authenticated
 using ((select private.admin_delivery_read_allowed()));

create function private.keep_admin_delivery_immutable() returns trigger
language plpgsql set search_path='' as $$
begin raise exception 'Admin delivery history is immutable' using errcode='42501';end;
$$;
revoke all on function private.keep_admin_delivery_immutable() from public,anon,authenticated;
create trigger admin_delivery_history_immutable before update or delete on public.admin_delivery_completions
for each row execute function private.keep_admin_delivery_immutable();

-- Evidence remains private to active leadership and cannot be removed through
-- the older permissive cleanup policy after it has been linked to this audit.
create function private.admin_delivery_evidence_linked(p_path text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.admin_delivery_completions e where e.photo_path=p_path or e.signature_path=p_path);
$$;
revoke all on function private.admin_delivery_evidence_linked(text) from public,anon,authenticated;
grant execute on function private.admin_delivery_evidence_linked(text) to authenticated;
-- Storage removal requires SELECT as well as DELETE. Give only the original
-- active uploader access to this request namespace while it is unlinked.
create function private.admin_delivery_can_clean_evidence(p_path text) returns boolean
language sql stable security definer set search_path='' as $$
 select private.admin_delivery_read_allowed()
 and split_part(p_path,'/',2)='admin-completion'
 and split_part(p_path,'/',3)=auth.uid()::text
 and split_part(p_path,'/',4)~'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 and split_part(p_path,'/',5)~'^(photo|signature)[.](jpg|png|webp)$'
 and split_part(p_path,'/',6)=''
 and not private.admin_delivery_evidence_linked(p_path)
 and exists(select 1 from public.orders o where o.id::text=split_part(p_path,'/',1));
$$;
revoke all on function private.admin_delivery_can_clean_evidence(text) from public,anon,authenticated;
grant execute on function private.admin_delivery_can_clean_evidence(text) to authenticated;
create policy admin_delivery_unused_evidence_read on storage.objects for select to authenticated
 using (bucket_id='delivery-proofs' and private.admin_delivery_can_clean_evidence(name));

create policy admin_delivery_evidence_read on storage.objects for select to authenticated
 using (bucket_id='delivery-proofs' and private.admin_delivery_read_allowed() and private.admin_delivery_evidence_linked(name));
create policy admin_delivery_evidence_preserve on storage.objects as restrictive for delete to authenticated
 using (bucket_id<>'delivery-proofs' or (not private.admin_delivery_evidence_linked(name) and (split_part(name,'/',2)<>'admin-completion' or private.admin_delivery_can_clean_evidence(name))));
create policy admin_delivery_evidence_no_replace on storage.objects as restrictive for update to authenticated
 using (bucket_id<>'delivery-proofs' or (not private.admin_delivery_evidence_linked(name) and (split_part(name,'/',2)<>'admin-completion' or private.admin_delivery_can_clean_evidence(name))))
 with check (bucket_id<>'delivery-proofs' or (not private.admin_delivery_evidence_linked(name) and (split_part(name,'/',2)<>'admin-completion' or private.admin_delivery_can_clean_evidence(name))));

-- Only an exception created by the authorized RPC in this exact transaction
-- admits the transition. An old history row cannot be replayed as a bypass.
create function private.admin_delivery_exception_matches(p_order uuid,p_driver uuid,p_truck uuid,p_delivered_at timestamptz)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.admin_delivery_completions e
 where e.order_id=p_order and e.actor_id=auth.uid() and e.completion_txid=txid_current()
 and e.original_driver_id=p_driver and e.original_truck_id=p_truck and e.completed_at=p_delivered_at);
$$;
revoke all on function private.admin_delivery_exception_matches(uuid,uuid,uuid,timestamptz) from public,anon,authenticated;

create function public.admin_complete_delivery(
 p_order_id uuid,p_recipient_name text,p_reason text,p_missing_evidence_reason text,
 p_photo_path text,p_signature_path text,p_confirmed boolean,p_request_id uuid
) returns uuid language plpgsql security definer set search_path='' as $$
declare
 v_order public.orders%rowtype;
 v_truck public.trucks%rowtype;
 v_release_status public.trucks.status%type;
 v_existing public.admin_delivery_completions%rowtype;
 v_id uuid;
 v_actor uuid:=auth.uid();
 v_name text;
 v_prefix text;
 v_path text;
 v_photo text:=nullif(btrim(p_photo_path),'');
 v_signature text:=nullif(btrim(p_signature_path),'');
 v_recipient text:=btrim(p_recipient_name);
 v_reason text:=btrim(p_reason);
 v_missing text:=case when v_photo is not null and v_signature is not null then null else nullif(btrim(p_missing_evidence_reason),'') end;
begin
 perform private.require_active_leadership('admin_complete_delivery');
 if p_request_id is null or p_confirmed is distinct from true then
  raise exception 'Confirm actual delivery and supply a request identity' using errcode='22023';end if;
 if v_recipient is null or char_length(v_recipient) not between 2 and 200 then
  raise exception 'Recipient name must contain 2 to 200 characters' using errcode='22023';end if;
 if v_reason is null or char_length(v_reason) not between 10 and 1000 then
  raise exception 'Admin completion reason must contain 10 to 1000 characters' using errcode='22023';end if;
 if ((v_photo is null or v_signature is null) and (v_missing is null or char_length(v_missing)<10))
    or coalesce(char_length(v_missing),0)>1000 then
  raise exception 'Explain missing photo or signature in 10 to 1000 characters' using errcode='22023';end if;
 select * into v_order from public.orders where id=p_order_id for update;
 if not found then raise exception 'Order not found';end if;
 select * into v_existing from public.admin_delivery_completions where order_id=p_order_id;
 if found then
  if v_order.status::text='delivered' and v_existing.request_id=p_request_id
   and v_existing.actor_id=v_actor and v_existing.recipient_name=v_recipient
   and v_existing.reason=v_reason and v_existing.missing_evidence_reason is not distinct from v_missing
   and v_existing.photo_path is not distinct from v_photo and v_existing.signature_path is not distinct from v_signature
   then return v_existing.id;end if;
  raise exception 'Order was already completed with a different request';end if;
 if v_order.status::text<>'in_transit' then raise exception 'Order must be In Transit';end if;
 if v_order.driver_id is null or v_order.truck_id is null then raise exception 'Assigned driver and truck are required';end if;
 if exists(select 1 from public.delivery_proofs where order_id=p_order_id) then
  raise exception 'Existing delivery proof must use the normal completion workflow';end if;
 v_prefix:=p_order_id::text||'/admin-completion/'||v_actor::text||'/'||p_request_id::text||'/';
 if (v_photo is not null and (left(v_photo,length(v_prefix))<>v_prefix or substr(v_photo,length(v_prefix)+1)!~'^photo[.](jpg|png|webp)$'))
  or (v_signature is not null and (left(v_signature,length(v_prefix))<>v_prefix or substr(v_signature,length(v_prefix)+1)!~'^signature[.](jpg|png|webp)$')) then
  raise exception 'Invalid Admin completion evidence path';end if;
 foreach v_path in array array[v_photo,v_signature] loop
  if v_path is not null then
   perform 1 from storage.objects where bucket_id='delivery-proofs' and name=v_path
    and metadata->>'mimetype' in ('image/jpeg','image/png','image/webp') for key share;
   if not found then raise exception 'Evidence upload is missing or has an invalid image type';end if;
  end if;
 end loop;
 select * into v_truck from public.trucks where id=v_order.truck_id for update;
 if not found then raise exception 'Assigned truck not found';end if;
 -- Revalidate after any order/truck lock wait and hold the actor's profile
 -- against suspension until this transaction commits.
 select coalesce(nullif(btrim(full_name),''),v_actor::text) into v_name from public.profiles where id=v_actor for share;
 if not found then raise exception 'Active Admin or CEO required' using errcode='42501';end if;
 perform private.require_active_leadership('admin_complete_delivery');
 if coalesce(v_truck.maintenance_status,'clear') in ('in_progress','overdue') then
  v_release_status:='maintenance';
 else v_release_status:='available';end if;
 insert into public.admin_delivery_completions(order_id,request_id,actor_id,actor_name,recipient_name,reason,missing_evidence_reason,
  photo_path,signature_path,original_driver_id,original_truck_id)
 values(p_order_id,p_request_id,v_actor,v_name,v_recipient,v_reason,v_missing,v_photo,v_signature,v_order.driver_id,v_order.truck_id)
 returning id into v_id;
 update public.orders set status='delivered',delivered_at=now() where id=p_order_id;
 update public.trucks t set status=v_release_status,updated_at=now()
 where t.id=v_order.truck_id and t.status::text in ('assigned','on_trip')
 and not exists(select 1 from public.orders other where other.id<>p_order_id and other.truck_id=t.id and other.status::text in ('accepted','in_transit'));
 return v_id;
end;
$$;
revoke all on function public.admin_complete_delivery(uuid,text,text,text,text,text,boolean,uuid) from public,anon,authenticated;
grant execute on function public.admin_complete_delivery(uuid,text,text,text,text,text,boolean,uuid) to authenticated;

create or replace function public.enforce_delivery_proof_before_delivered()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_transitioning_to_delivered boolean := false;
begin

  if tg_op='UPDATE' and old.status::text='in_transit' and new.status::text='delivered'
    and private.admin_delivery_exception_matches(new.id,new.driver_id,new.truck_id,new.delivered_at) then
    return new;
  end if;
  if new.status = 'delivered'::public.order_status then
    if tg_op = 'INSERT' then
      v_transitioning_to_delivered := true;
    elsif tg_op = 'UPDATE' and old.status is distinct from new.status then
      v_transitioning_to_delivered := true;
    end if;
  end if;

  if v_transitioning_to_delivered and not exists (
    select 1
    from public.delivery_proofs proof
    where proof.order_id = new.id
      and nullif(btrim(proof.recipient_name), '') is not null
      and nullif(btrim(proof.photo_path), '') is not null
      and nullif(btrim(proof.signature_path), '') is not null
  ) then
    raise exception 'Delivery proof with receiver name, photo and signature is required before marking an order delivered.'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_delivery_proof_before_delivered()
from public, anon, authenticated;


create or replace function private.enforce_delivery_reconciliation_on_completion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin

  if tg_op='UPDATE' and old.status::text='in_transit' and new.status::text='delivered'
    and private.admin_delivery_exception_matches(new.id,new.driver_id,new.truck_id,new.delivered_at) then
    return new;
  end if;
  if new.status <> 'delivered'::public.order_status then
    return new;
  end if;

  if tg_op = 'UPDATE' and old.status is not distinct from new.status then
    return new;
  end if;

  if not exists (
    select 1
    from public.delivery_proofs proof
    where proof.order_id = new.id
      and nullif(btrim(proof.recipient_name), '') is not null
      and nullif(btrim(proof.photo_path), '') is not null
      and nullif(btrim(proof.signature_path), '') is not null
  ) then
    raise exception 'Delivery completion requires receiver name, delivery photo and signature.'
      using errcode = '23514';
  end if;

  if not exists (
    select 1
    from public.driver_trip_payment_results result
    where result.order_id = new.id
  ) then
    raise exception 'Delivery completion requires a trip payment result before commit.'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

revoke all on function private.enforce_delivery_reconciliation_on_completion()
from public, anon, authenticated;


notify pgrst,'reload schema';
commit;
