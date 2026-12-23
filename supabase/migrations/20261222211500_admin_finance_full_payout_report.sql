begin;

-- Read-only reporting extension; settlement, wallet and payment records are unchanged.
create or replace function public.admin_subject_trip_finance(
  p_driver_id uuid, p_truck_id uuid, p_from date, p_through date
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_start timestamptz := p_from::timestamp at time zone 'Africa/Addis_Ababa';
  v_end timestamptz := (p_through + 1)::timestamp at time zone 'Africa/Addis_Ababa';
  v_result jsonb;
  v_subject jsonb;
begin
  perform private.require_active_leadership('admin_subject_trip_finance');
  if (p_driver_id is null) = (p_truck_id is null)
     or (p_from is null) <> (p_through is null) or p_from > p_through then
    raise exception 'Select one subject and a valid date range' using errcode = '22023';
  end if;
  if p_driver_id is not null then
    select jsonb_build_object('name', p.full_name, 'registration', p.created_at,
      'approval', case when registration.status = 'approved' then registration.reviewed_at end,
      'approval_status', p.driver_status, 'ownership', org.name)
    into v_subject
    from public.profiles p
    left join public.partner_driver_ownership owner on owner.driver_id = p.id
    left join public.partner_organizations org on org.id = owner.partner_id
    left join public.partner_driver_registrations registration on registration.id = owner.registration_id
    where p.id = p_driver_id and p.role::text = 'driver';
  else
    select jsonb_build_object('name', plate_number, 'registration', created_at)
    into v_subject from public.trucks where id = p_truck_id;
  end if;
  if v_subject is null then raise exception 'Subject not found'; end if;

  with linked_orders as materialized (
    select o.*, (p_driver_id is not null and o.driver_id = p_driver_id
                or p_truck_id is not null and o.truck_id = p_truck_id) as current_match,
           exists (
             select 1 from public.order_assignment_history h where h.order_id = o.id and h.action = 'reassign'
               and ((p_driver_id is not null and h.old_driver_id is distinct from h.new_driver_id)
                 or (p_truck_id is not null and h.old_truck_id is distinct from h.new_truck_id))
           ) as changed_assignment
    from public.orders o
    where (p_driver_id is not null and o.driver_id = p_driver_id)
       or (p_truck_id is not null and o.truck_id = p_truck_id)
       or exists (select 1 from public.order_assignment_history h where h.order_id = o.id
         and (p_driver_id in (h.old_driver_id, h.new_driver_id) or p_truck_id in (h.old_truck_id, h.new_truck_id)))
  ), trip_dates as (
    select *, case status::text when 'delivered' then delivered_at
        when 'cancelled' then cancelled_at else accepted_at end as period_date
    from linked_orders
  ), trip_totals as (
    select count(*) as trips,
      count(*) filter (where status::text = 'delivered' and current_match) as completed,
      count(*) filter (where status::text in ('accepted', 'in_transit') and current_match) as active,
      count(*) filter (where status::text = 'cancelled') as cancelled,
      sum(price_etb) filter (where status::text = 'delivered' and current_match and not changed_assignment) as completed_freight_etb
    from trip_dates where p_from is null or (period_date >= v_start and period_date < v_end)
  ), ledger_rows as (
    select p.event::text as event, p.amount_etb, p.id
    from public.payments p join linked_orders o on o.id = p.order_id
    where (o.current_match and not o.changed_assignment or (
      p_driver_id is not null and exists (
        select 1 from public.driver_trip_payment_results r
        where r.payment_id = p.id and r.assigned_driver_id = p_driver_id
      )
    ))
      and (p_from is null or (coalesce(p.reviewed_at, p.created_at) >= v_start
        and coalesce(p.reviewed_at, p.created_at) < v_end))
  ), ledger_totals as (
    select sum(amount_etb) filter (where event in ('held_escrow', 'released')) as collected_etb,
      sum(amount_etb) filter (where event = 'held_escrow') as held_etb,
      sum(amount_etb) filter (where event = 'released') as released_etb,
      sum(amount_etb) filter (where event = 'refunded') as refund_etb
    from ledger_rows
  ), driver_result_rows as (
    select r.order_id,r.assigned_driver_id,r.result_type,r.amount_collected,
      r.driver_net_etb,r.deposit_consumed_etb,r.collected_at
    from public.driver_trip_payment_results r
    where not exists (select 1 from public.driver_full_payout_settlements s where s.order_id=r.order_id)
    union all
    select s.order_id,s.driver_id,'bank_telebirr',0,s.driver_net_etb,s.deposit_consumed_etb,s.settled_at
    from public.driver_full_payout_settlements s
  ), driver_results as (
    select sum(r.amount_collected) filter (where r.result_type = 'cash_received') as confirmed_driver_cash_etb,
      sum(r.driver_net_etb) as recorded_driver_net_etb,
      sum(r.deposit_consumed_etb) as recorded_deposit_applied_etb
    from driver_result_rows r join linked_orders o on o.id = r.order_id
    where r.result_type in ('cash_received', 'bank_telebirr')
      and (r.assigned_driver_id = p_driver_id or (p_truck_id is not null and o.current_match and not o.changed_assignment))
      and (p_from is null or (r.collected_at >= v_start and r.collected_at < v_end))
  ), accruals as (
    select sum(a.commission_etb) filter (
        where p_from is null or (a.commission_accrued_at >= v_start and a.commission_accrued_at < v_end)
      ) as effective_commission_etb,
      sum(a.driver_net_etb) filter (where a.released_at is not null and
        (p_from is null or (a.released_at >= v_start and a.released_at < v_end))
      ) as recorded_net_released_etb,
      sum(a.driver_net_etb) filter (where a.released_at is null and
        (p_from is null or (a.commission_accrued_at >= v_start and a.commission_accrued_at < v_end))
      ) as recorded_net_awaiting_release_etb
    from public.admin_platform_commission_accruals() a join linked_orders o on o.id = a.order_id
    where a.driver_id = p_driver_id or (p_truck_id is not null and o.current_match and not o.changed_assignment)
  ), full_payout_totals as (
    -- One immutable row per settled order. Aggregate independently of receipts,
    -- accruals and commission submissions to avoid fan-out/double counting.
    select sum(s.payout_etb) as full_payout_etb,
      sum(s.commission_etb) as full_payout_commission_etb,
      sum(s.deposit_consumed_etb) as full_payout_deposit_applied_etb
    from public.driver_full_payout_settlements s join linked_orders o on o.id = s.order_id
    where (s.driver_id = p_driver_id or (p_truck_id is not null and o.current_match and not o.changed_assignment))
      and (p_from is null or (s.settled_at >= v_start and s.settled_at < v_end))
  ), commission_submissions as (
    select sum(amount_etb) filter (where status = 'approved'
        and (p_from is null or (reviewed_at >= v_start and reviewed_at < v_end))) as verified_commission_paid_etb,
      sum(amount_etb) filter (where status = 'pending'
        and (p_from is null or (submitted_at >= v_start and submitted_at < v_end))) as pending_commission_etb
    from public.driver_commission_payments where driver_id = p_driver_id
  ), reconciliation as (
    select sum(c.amount_etb) filter (where c.correction_type = 'legacy_refund_restoration') as refund_restored_etb,
      sum(c.driver_commission_reversal_etb) as commission_reversals_etb
    from public.financial_corrections c join linked_orders o on o.id = c.order_id
    where o.current_match and not o.changed_assignment
      and (p_from is null or (c.created_at >= v_start and c.created_at < v_end))
  )
  select jsonb_build_object('subject', v_subject, 'trips', to_jsonb(t), 'ledger', to_jsonb(l),
    'driver', to_jsonb(d), 'full_payout', to_jsonb(f), 'commission', to_jsonb(a) || to_jsonb(s) || to_jsonb(r),
    'lifetime_commission_outstanding_etb',
      case when p_driver_id is not null then (select summary.commission_due_etb from public.driver_financial_summary(p_driver_id) summary) end,
    'unresolved_attribution', (select count(*) from linked_orders where not current_match or changed_assignment))
  into v_result
  from trip_totals t cross join ledger_totals l cross join driver_results d
  cross join accruals a cross join commission_submissions s cross join reconciliation r cross join full_payout_totals f;
  return v_result;
end;
$$;

revoke all on function public.admin_subject_trip_finance(uuid,uuid,date,date) from public, anon;
grant execute on function public.admin_subject_trip_finance(uuid,uuid,date,date) to authenticated;

notify pgrst,'reload schema';
commit;
