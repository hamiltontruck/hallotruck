create or replace function public.admin_driver_registry_report()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_result jsonb;
begin
  perform private.require_active_leadership('admin_driver_registry_report');

  with driver_rows as (
    select
      p.id,
      p.driver_code,
      p.full_name,
      p.phone,
      p.email,
      p.driver_status::text as driver_status,
      p.rating_avg,
      p.created_at,
      t.id as truck_id,
      t.plate_number,
      t.vehicle_type,
      t.model,
      t.status as truck_status,
      coalesce(v.required_submitted, 0) as required_documents_submitted,
      coalesce(v.required_verified, 0) as required_documents_verified,
      coalesce(o.order_count, 0) as order_count,
      o.last_order_at
    from public.profiles p
    left join lateral (
      select t.*
      from public.trucks t
      where t.driver_id = p.id or t.created_by = p.id
      -- Assigned truck first; otherwise retain the driver-owned vehicle after delivery.
      order by (t.driver_id = p.id) desc nulls last, t.updated_at desc nulls last, t.id
      limit 1
    ) t on true
    left join lateral (
      select
        count(*) filter (
          where
            (
              vf.truck_id is null
              and vf.document_key in (
                'driver_photo','license_front','license_back',
                'national_id_front','national_id_back'
              )
            )
            or (
              t.id is not null
              and vf.truck_id = t.id
              and vf.document_key in (
                'vehicle_registration','truck_front','truck_side'
              )
            )
        )::bigint as required_submitted,
        count(*) filter (
          where
            vf.status = 'verified'
            and (
              vf.document_key not in ('license_front','national_id_front')
              or (vf.expiry_date is not null and vf.expiry_date >= current_date)
            )
            and (
              (
                vf.truck_id is null
                and vf.document_key in (
                  'driver_photo','license_front','license_back',
                  'national_id_front','national_id_back'
                )
              )
              or (
                t.id is not null
                and vf.truck_id = t.id
                and vf.document_key in (
                  'vehicle_registration','truck_front','truck_side'
                )
              )
            )
        )::bigint as required_verified
      from public.driver_verification_files vf
      where vf.driver_id = p.id
    ) v on true
    left join lateral (
      select count(*)::bigint as order_count, max(created_at) as last_order_at
      from public.orders o
      where o.driver_id = p.id
    ) o on true
    where p.role::text = 'driver'
  )
  select jsonb_build_object(
    'totalDrivers', (select count(*) from driver_rows),
    'approvedDrivers', (select count(*) from driver_rows where driver_status = 'approved'),
    'pendingDrivers', (select count(*) from driver_rows where driver_status = 'pending'),
    'drivers', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', id,
          'driverCode', driver_code,
          'fullName', full_name,
          'phone', phone,
          'email', email,
          'status', driver_status,
          'rating', rating_avg,
          'truckId', truck_id,
          'plateNumber', plate_number,
          'vehicleType', vehicle_type,
          'model', model,
          'truckStatus', truck_status,
          'requiredDocumentsSubmitted', required_documents_submitted,
          'requiredDocumentsVerified', required_documents_verified,
          'orderCount', order_count,
          'lastOrderAt', last_order_at,
          'createdAt', created_at
        )
        order by
          case when driver_status = 'pending' then 0 when driver_status = 'approved' then 1 else 2 end,
          created_at desc
      )
      from driver_rows
    ), '[]'::jsonb)
  )
  into v_result;

  return v_result;
end;
$function$;

notify pgrst, 'reload schema';
