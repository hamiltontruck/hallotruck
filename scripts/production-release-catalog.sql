-- Read-only catalog contracts for the two Admin releases.
with relations(version, names) as (
  values
    ('20261204201000', array['public.orders', 'public.profiles', 'public.trucks', 'public.partner_job_requests',
      'public.partner_organizations', 'public.partner_fleet_vehicles', 'public.partner_activity_log']),
    ('20261204201100', array['public.orders', 'public.profiles', 'public.trucks']),
    ('20261204201200', array['public.payments', 'storage.objects']),
    ('20261204203100', array['public.orders', 'public.payments', 'public.financial_corrections']),
    ('20261213173000', array['public.orders', 'public.trucks', 'public.profiles', 'public.partner_job_requests',
      'public.partner_organizations', 'public.order_assignment_history', 'public.delivery_proofs',
      'public.admin_delivery_completions']),
    ('20261213173100', array['public.orders', 'public.trucks', 'public.profiles', 'public.partner_organizations',
      'public.order_assignment_history', 'private.driver_operational_state', 'private.driver_operational_history']),
    ('20261213173200', array['public.orders', 'public.trucks', 'public.profiles', 'public.partner_organizations',
      'public.partner_driver_ownership', 'public.partner_driver_registrations', 'public.order_assignment_history',
      'public.payments', 'public.financial_corrections', 'public.driver_trip_payment_results',
      'public.driver_commission_payments'])
), columns(version, relation, names) as (
  values
    ('20261204201000', 'public.partner_job_requests',
      array['confirmation_request_key', 'confirmed_by', 'confirmed_at', 'selected_truck_id', 'selected_driver_id', 'selected_partner_vehicle_id']),
    ('20261204201000', 'public.orders', array['driver_id', 'truck_id', 'status', 'vehicle_type', 'cargo_weight_tons']),
    ('20261204201100', 'public.trucks', array['driver_id', 'status', 'updated_at']),
    ('20261204201200', 'public.payments', array['receipt_path']),
    ('20261204201200', 'storage.objects', array['name', 'bucket_id']),
    ('20261204203100', 'public.payments', array['order_id', 'amount_etb', 'event', 'provider_ref', 'created_at']),
    ('20261204203100', 'public.financial_corrections', array['order_id', 'source_payment_id', 'amount_etb', 'correction_type']),
    ('20261213173000', 'public.order_assignment_history', array['order_id', 'old_driver_id', 'new_driver_id', 'old_truck_id', 'new_truck_id']),
    ('20261213173000', 'public.admin_delivery_completions', array['order_id', 'photo_path', 'signature_path']),
    ('20261213173100', 'private.driver_operational_state', array['driver_id', 'active', 'updated_at']),
    ('20261213173100', 'private.driver_operational_history', array['driver_id', 'actor_id', 'previous_active', 'new_active', 'reason']),
    ('20261213173200', 'public.driver_commission_payments', array['driver_id', 'status', 'amount_etb', 'submitted_at', 'reviewed_at']),
    ('20261213173200', 'public.financial_corrections', array['order_id', 'driver_commission_reversal_etb', 'amount_etb', 'correction_type'])
), helpers(version, signatures) as (
  values
    ('20261204201000', array['auth.uid()', 'private.is_admin_or_ceo()', 'public.dispatch_documents_valid(uuid,uuid)',
      'public.truck_type_can_fulfill(text,text)']),
    ('20261204201100', array['private.is_admin_or_ceo()']),
    ('20261204201200', array['auth.uid()', 'storage.foldername(text)']),
    ('20261204203100', array['private.is_admin_or_ceo()']),
    ('20261213173000', array['private.require_active_leadership(text,boolean)']),
    ('20261213173100', array['auth.uid()', 'private.require_active_leadership(text,boolean)', 'public.list_admin_driver_roster(text)']),
    ('20261213173200', array['private.require_active_leadership(text,boolean)', 'public.admin_platform_commission_accruals()',
      'public.driver_financial_summary(uuid)'])
), entrypoints(version, signature, result_type, parameters) as (
  values
    ('20261204201000', 'public.admin_confirm_partner_job_request(uuid,uuid)', 'public.partner_job_requests',
      array['p_request_id', 'p_request_key']),
    ('20261204201100', 'public.admin_set_truck_operational_status(uuid,text,text)', 'void',
      array['p_truck_id', 'p_status', 'p_reason']),
    ('20261204201100', 'public.admin_assign_fleet_driver(uuid,uuid,text)', 'void',
      array['p_truck_id', 'p_driver_id', 'p_reason']),
    ('20261204201200', 'private.own_payment_receipt_is_unlinked(text)', 'boolean', array['p_path']),
    ('20261204203100', 'public.admin_payment_collection_page(integer,text,text)', 'jsonb',
      array['p_page', 'p_filter', 'p_search']),
    ('20261213173000', 'public.admin_dispatch_history_page(text,text,text,date,date,integer,uuid,uuid)', 'jsonb',
      array['p_search', 'p_status', 'p_evidence', 'p_from', 'p_through', 'p_page', 'p_driver_id', 'p_truck_id']),
    ('20261213173100', 'public.admin_fleet_driver_roster_page(text,text,boolean,integer)', 'jsonb',
      array['p_scope', 'p_search', 'p_active', 'p_page']),
    ('20261213173100', 'public.admin_vehicle_history_page(text,integer)', 'jsonb', array['p_plate', 'p_page']),
    ('20261213173100', 'public.admin_set_driver_operational_status(uuid,boolean,boolean,text)', 'boolean',
      array['p_driver_id', 'p_active', 'p_expected_active', 'p_reason']),
    ('20261213173200', 'public.admin_subject_trip_finance(uuid,uuid,date,date)', 'jsonb',
      array['p_driver_id', 'p_truck_id', 'p_from', 'p_through'])
), replaced_routines(version, signature, body_digest) as (
  values
    ('20261204201000', 'public.admin_confirm_partner_job_request(uuid,uuid)', 'ece4b0490dfe78d9a5b9ba4ba0b39ea8'),
    ('20261204201100', 'public.admin_set_truck_operational_status(uuid,text,text)', 'e0b84bcc84b16f69646d777eda7365c0'),
    ('20261204201100', 'public.admin_assign_fleet_driver(uuid,uuid,text)', '1cf12e060e8d9b65c0f7900d1cad8ae4')
), guards(relation, trigger_name) as (
  values ('public.orders', 'orders_operational_driver_guard'), ('public.trucks', 'trucks_operational_driver_guard')
), failures(version, detail) as (
  select version, 'missing relation ' || name
  from relations cross join lateral pg_catalog.unnest(names) as item(name)
  where pg_catalog.to_regclass(name) is null
  union all
  select version, 'missing column ' || relation || '.' || name
  from columns cross join lateral pg_catalog.unnest(names) as item(name)
  where not exists (
    select 1 from pg_catalog.pg_attribute
    where attrelid = pg_catalog.to_regclass(relation) and attname = name and attnum > 0 and not attisdropped
  )
  union all
  select version, 'missing dependency ' || signature
  from helpers cross join lateral pg_catalog.unnest(signatures) as item(signature)
  where pg_catalog.to_regprocedure(signature) is null
  union all
  select version, 'missing or incompatible routine ' || signature
  from entrypoints
  where not exists (
    select 1 from pg_catalog.pg_proc as routine
    where routine.oid = pg_catalog.to_regprocedure(signature)
      and routine.prorettype = pg_catalog.to_regtype(result_type)
      and routine.proargnames = parameters and routine.prosecdef and not routine.proretset
      and 'search_path=""' = any(routine.proconfig)
      and pg_catalog.has_function_privilege('authenticated', routine.oid, 'EXECUTE')
      and not pg_catalog.has_function_privilege('anon', routine.oid, 'EXECUTE')
  )
  union all
  select version, 'reviewed replacement body differs for ' || signature
  from replaced_routines
  where not exists (
    select 1 from pg_catalog.pg_proc
    where oid = pg_catalog.to_regprocedure(signature) and pg_catalog.md5(prosrc) = body_digest
  )
  union all
  select '20261204201200', 'missing protected storage.objects receipt cleanup policy'
  where not exists (
    select 1 from pg_catalog.pg_policy
    where polrelid = pg_catalog.to_regclass('storage.objects')
      and polname = 'payment receipts customer cleanup' and polcmd = 'd'
      and pg_catalog.strpos(pg_catalog.pg_get_expr(polqual, polrelid), 'own_payment_receipt_is_unlinked(') > 0
  )
  union all
  select '20261213173100', 'missing or disabled trigger ' || relation || '.' || trigger_name
  from guards
  where not exists (
    select 1 from pg_catalog.pg_trigger
    where tgrelid = pg_catalog.to_regclass(relation) and tgname = trigger_name
      and tgfoid = pg_catalog.to_regprocedure('private.guard_inactive_driver_assignment()')
      and tgenabled in ('O', 'A') and not tgisinternal
  )
)
select relations.version,
       coalesce(pg_catalog.jsonb_agg(detail order by detail) filter (where detail is not null), '[]'::jsonb) as missing
from relations left join failures using (version)
group by relations.version
order by relations.version;
