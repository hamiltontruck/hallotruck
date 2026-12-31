\set ON_ERROR_STOP on
-- Seed synthetic legacy records while the old Admin confirmation routine is active.
create table public.qa_reclass_cases(tracking text,driver_id uuid,gross numeric,fee numeric,payment_id uuid);
do $$
declare d uuid:=gen_random_uuid(); o uuid; p uuid; path text; c record;
  actor uuid:='00000000-0000-0000-0000-000000000001';
begin
  perform set_config('fixture.actor',actor::text,true);
  insert into public.profiles values(d,'driver','QA legacy full gross','approved');
  insert into public.driver_commission_deposits values(d,45799,'active');
  for c in select * from (values('QA-RECLASS-ONE',30200,604),('QA-RECLASS-TWO',10100,202)) v(tracking,gross,fee) loop
    o:=gen_random_uuid();p:=gen_random_uuid();
    insert into public.orders(id,tracking_id,driver_id,status,price_etb,delivered_at,selected_payment_method)
      values(o,c.tracking,d,'delivered',c.gross,now(),'bank_telebirr');
    insert into public.payments(id,order_id,provider,provider_ref,amount_etb,event)
      values(p,o,'telebirr','qa-legacy-customer-'||c.tracking,c.gross,'held_escrow');
    path:=actor::text||'/admin-driver-payment/'||o::text||'/'||gen_random_uuid()::text||'.pdf';
    insert into storage.objects(bucket_id,name,metadata)
      values('driver-commission-receipts',path,'{"mimetype":"application/pdf","size":1024}');
    perform public.admin_confirm_driver_payment(o,d,p,'hallo',c.gross,'cbe','qa-legacy-payout-'||c.tracking,path,'Synthetic legacy gross payout fixture');
    insert into public.qa_reclass_cases values(c.tracking,d,c.gross,c.fee,p);
  end loop;
end;
$$;
