\set ON_ERROR_STOP on
do $$
declare d uuid; before_balance numeric; c record; result jsonb;
begin
  select distinct driver_id into strict d from public.qa_reclass_cases;
  select available_deposit_etb into before_balance from private.driver_cash_wallet_state(d);
  assert before_balance=45799;
  assert (select retained_withholding=806 from private.driver_commission_position(d));
  assert private.driver_commission_charged_total(d)=806;
  assert not has_function_privilege('authenticated','private.reclassify_owner_confirmed_full_payout(text,numeric,numeric,text)','execute');
  assert not has_function_privilege('service_role','private.reclassify_owner_confirmed_full_payout(text,numeric,numeric,text)','execute');
  begin
    perform private.reclassify_owner_confirmed_full_payout('QA-RECLASS-ONE',30200,600,'Synthetic owner attestation of full gross payout');
    raise exception 'TEST FAILED wrong commission accepted';
  exception when raise_exception then
    if sqlerrm<>'Explicit full-gross owner attestation and exact commission required' then raise; end if;
  end;
  for c in select * from public.qa_reclass_cases order by tracking loop
    result:=private.reclassify_owner_confirmed_full_payout(c.tracking,c.gross,c.fee,'Synthetic owner attestation of full gross payout');
    assert result->>'status'='reclassified';
    result:=private.reclassify_owner_confirmed_full_payout(c.tracking,c.gross,c.fee,'Synthetic owner attestation of full gross payout');
    assert result->>'status'='already_reclassified';
  end loop;
  assert (select available_deposit_etb=44993 and commission_due_etb=0 from private.driver_cash_wallet_state(d));
  assert (select retained_withholding=0 from private.driver_commission_position(d));
  assert private.driver_commission_charged_total(d)=806;
  assert (select count(*)=2 and sum(commission_etb)=806 from private.driver_withholding_reclassifications where driver_id=d);
  assert (select count(*)=2 and sum(amount_etb)=806 from public.driver_commission_payments where driver_id=d and status='approved');
  assert (select count(*)=2 and sum(payout_etb)=40300 and sum(deposit_consumed_etb)=806 from public.driver_full_payout_settlements where driver_id=d);
  assert (select count(*)=2 from public.driver_commission_audit where driver_id=d and action='legacy_withholding_reclassified_to_deposit');
  select payment_id into c from public.qa_reclass_cases where tracking='QA-RECLASS-ONE';
  perform set_config('fixture.actor','00000000-0000-0000-0000-000000000001',true);
  perform public.admin_reverse_payment(c.payment_id,1000,'QA refund after reclassification','partial_refund',gen_random_uuid());
  assert (select available_deposit_etb=45013 from private.driver_cash_wallet_state(d));
  assert not exists(select 1 from public.driver_commission_withholding_credits where driver_id=d);
  raise notice 'PASS legacy reclassification: 806 deposit charge once, original approvals unchanged, no duplicate commission, retry, access denial and refund';
end;
$$;
