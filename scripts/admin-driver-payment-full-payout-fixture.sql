\set ON_ERROR_STOP on
-- Only used after the existing isolated Admin fixtures have passed.
alter table public.profiles add column created_at timestamptz default now();
alter table public.trucks add column plate_number text, add column created_at timestamptz;
alter table public.orders add column cancelled_at timestamptz, add column accepted_at timestamptz;
alter table public.driver_trip_payment_results add column collected_at timestamptz, add column payment_id uuid;
alter table public.driver_commission_charges add column commission_percent numeric default 2,
  add column created_at timestamptz default now(),add column updated_at timestamptz;
alter table public.driver_commission_payments add column submitted_at timestamptz;
alter table public.financial_corrections add column created_at timestamptz default now();
create table public.order_assignment_history(order_id uuid,action text,old_driver_id uuid,new_driver_id uuid,old_truck_id uuid,new_truck_id uuid);
create table public.partner_driver_ownership(driver_id uuid,partner_id uuid,registration_id uuid);
create table public.partner_organizations(id uuid,name text);
create table public.partner_driver_registrations(id uuid,status text,reviewed_at timestamptz);

do $qa$
declare
  actor uuid := '00000000-0000-0000-0000-000000000001';
  driver uuid := gen_random_uuid();
  trip uuid := gen_random_uuid();
  prior_trip uuid := gen_random_uuid();
  prior_payment uuid := gen_random_uuid();
  payment uuid := gen_random_uuid();
  path text;
  result uuid;
  before_balance numeric;
  after_balance numeric;
  report jsonb;
  old_withholdings bigint := (select count(*) from public.driver_commission_payments where withholding_payment_id is not null);
begin
  perform set_config('fixture.actor',actor::text,true);
  insert into public.profiles(id,role,full_name,driver_status) values(driver,'driver','Full payout QA','approved');
  insert into public.orders(id,driver_id,status,price_etb,delivered_at,selected_payment_method)
    values(prior_trip,driver,'delivered',1366600,now(),'cash'),(trip,driver,'delivered',93450,now(),'bank_telebirr');
  insert into public.driver_commission_deposits values(driver,75000,'active');
  insert into public.payments(id,order_id,provider,amount_etb,event)
    values(prior_payment,prior_trip,'cash_to_driver',1366600,'released');
  insert into public.driver_commission_charges(payment_id,driver_id,order_id,gross_etb,commission_etb,source)
    values(prior_payment,driver,prior_trip,1366600,27332,'cash_to_driver');
  insert into public.payments(id,order_id,provider,provider_ref,amount_etb,event)
    values(payment,trip,'cbe','qa-full-customer',93450,'held_escrow');
  -- The #596 entitlement may already exist before an Admin confirms payout.
  insert into public.driver_payment_confirmations(payment_id,order_id,driver_id,confirmed_at)
    values(payment,trip,driver,now());
  insert into public.driver_trip_payment_results(order_id,assigned_driver_id,result_type,amount_collected,
    payment_method,completed_at,actor_id,commission_etb,driver_gross_etb,driver_net_etb,deposit_consumed_etb,collected_at)
  values(trip,driver,'bank_telebirr',93450,'bank_telebirr',now(),driver,1869,93450,91581,0,now());
  path := actor::text||'/admin-driver-payment/'||trip::text||'/'||gen_random_uuid()::text||'.pdf';
  insert into storage.objects(bucket_id,name,metadata)
    values('driver-commission-receipts',path,'{"mimetype":"application/pdf","size":1024}');
  select available_deposit_etb into before_balance from private.driver_cash_wallet_state(driver);
  assert before_balance=47668;
  perform set_config('fixture.actor',driver::text,true);
  begin
    perform public.admin_confirm_driver_payment(trip,driver,payment,'hallo',93450,'cbe','qa-full-payout',path,'Full gross payout QA');
    raise exception 'TEST FAILED unauthorized payout accepted';
  exception when insufficient_privilege then null;
  end;
  perform set_config('fixture.actor',actor::text,true);
  for attempt in 1..2 loop
    result := public.admin_confirm_driver_payment(trip,driver,payment,'hallo',93450,'cbe','qa-full-payout',path,'Full gross payout QA');
    assert result=payment;
  end loop;
  select available_deposit_etb into after_balance from private.driver_cash_wallet_state(driver);
  assert after_balance=45799;
  assert before_balance-after_balance=1869;
  assert (select count(*)=1 from public.driver_commission_charges where payment_id=payment);
  assert (select event='released' from public.payments where id=payment);
  assert (select payout_etb=93450 and commission_etb=1869 and driver_net_etb=91581
    and deposit_consumed_etb=1869 and deposit_before_etb=47668 and deposit_after_etb=45799
    and commission_due_after_etb=0 from public.driver_full_payout_settlements where payment_id=payment);
  assert (select count(*)=old_withholdings from public.driver_commission_payments where withholding_payment_id is not null);
  assert private.driver_commission_charged_total(driver)=29201;
  assert not has_table_privilege('anon','public.driver_full_payout_settlements','SELECT');
  assert not has_table_privilege('authenticated','public.driver_full_payout_settlements','INSERT,UPDATE,DELETE');
  begin
    update public.driver_full_payout_settlements set payout_etb=0 where payment_id=payment;
    raise exception 'TEST FAILED payout history mutable';
  exception when raise_exception then
    if sqlerrm <> 'Full payout settlement history is immutable' then raise; end if;
  end;
  report := public.admin_subject_trip_finance(driver,null,null,null);
  assert (report->'driver'->>'recorded_deposit_applied_etb')::numeric=1869;
  assert (report->'driver'->>'recorded_driver_net_etb')::numeric=91581;
  assert (report->'commission'->>'effective_commission_etb')::numeric=29201;
  perform public.admin_reverse_payment(payment,1000,'QA partial refund','partial_refund',gen_random_uuid());
  assert (select available_deposit_etb=45819 from private.driver_cash_wallet_state(driver));
  assert not exists(select 1 from public.driver_commission_withholding_credits where source_payment_id=payment);
  raise notice 'PASS full gross payout, existing entitlement, exact single deposit charge, idempotent retry, authorization, immutable audit and refund';
end;
$qa$;

do $qa$
declare
  actor uuid := '00000000-0000-0000-0000-000000000001';
  driver uuid := gen_random_uuid(); trip uuid := gen_random_uuid(); payment uuid := gen_random_uuid();
  path text;
begin
  perform set_config('fixture.actor',actor::text,true);
  insert into public.profiles(id,role,full_name,driver_status) values(driver,'driver','Low deposit QA','approved');
  insert into public.orders(id,driver_id,status,price_etb,delivered_at,selected_payment_method)
    values(trip,driver,'delivered',93450,now(),'bank_telebirr');
  insert into public.driver_commission_deposits values(driver,500,'active');
  insert into public.payments(id,order_id,provider,provider_ref,amount_etb,event)
    values(payment,trip,'telebirr','qa-low-customer',93450,'held_escrow');
  path := actor::text||'/admin-driver-payment/'||trip::text||'/'||gen_random_uuid()::text||'.pdf';
  insert into storage.objects(bucket_id,name,metadata)
    values('driver-commission-receipts',path,'{"mimetype":"application/pdf","size":1024}');
  perform public.admin_confirm_driver_payment(trip,driver,payment,'hallo',93450,'cbe','qa-low-payout',path,'Full gross payout low deposit QA');
  assert (select available_deposit_etb=0 and commission_due_etb=1369 from private.driver_cash_wallet_state(driver));
  assert (select payout_etb=93450 and deposit_consumed_etb=500 and commission_due_after_etb=1369
    from public.driver_full_payout_settlements where payment_id=payment);
  perform set_config('fixture.actor',driver::text,true);
  assert (select blocked and balance_etb=1369 from public.my_driver_commission_summary());
  perform set_config('qa.full_driver',driver::text,false);
  raise notice 'PASS insufficient deposit consumes available funds once and exposes remaining commission due';
end;
$qa$;
select set_config('fixture.actor',current_setting('qa.full_driver'),false);
set role authenticated;
do $$ begin assert (select count(*)=1 from public.driver_full_payout_settlements); end $$;
reset role;
select set_config('fixture.actor','00000000-0000-0000-0000-000000000099',false);
set role authenticated;
do $$ begin assert (select count(*)=0 from public.driver_full_payout_settlements); end $$;
reset role;
