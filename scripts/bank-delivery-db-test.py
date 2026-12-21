"""Run with PostgreSQL 17 binaries on PATH. Uses only a fresh private Unix socket."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from subprocess import run
from tempfile import TemporaryDirectory
import sys
import os
import json
import secrets

migrations = Path(__file__).resolve().parents[1] / 'supabase/migrations'


def sql(source, expected_error=None):
    login = ['-U', 'authenticated'] if source.startswith('set request.jwt.claim.sub') else []
    result = run(['psql', *login, '-XqAt', '-v', 'ON_ERROR_STOP=1', '-h', root, '-d', 'postgres'],
                 input=source, capture_output=True, text=True, timeout=15)
    if expected_error:
        assert result.returncode and expected_error in result.stderr, result.stderr
    elif result.returncode:
        raise RuntimeError(result.stderr)
    return result.stdout.strip()


def load(prefix, start=1, end=None):
    return ''.join(next(migrations.glob(prefix + '*.sql')).read_text().splitlines(True)[start-1:end])


def fixture():
    sql(f"create role authenticated login password '{os.environ['PGPASSWORD']}';")
    sql("""
    create role anon; create role service_role;
    create schema private; create schema auth; create schema storage;
    create function auth.uid() returns uuid language sql stable as $$
      select current_setting('request.jwt.claim.sub',true)::uuid $$;
    create function auth.role() returns text language sql as $$select 'authenticated'::text$$;
    create function auth.jwt() returns jsonb language sql as $$
      select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
    create type order_status as enum ('in_transit','delivered');
    create type payment_event as enum ('initiated','held_escrow','released','failed','refunded');
    create type payment_status as enum ('unpaid','held_escrow','released','refunded');
    create table profiles(id uuid primary key, role text);
    create table orders(id uuid primary key, driver_id uuid, truck_id uuid, status order_status,
      selected_payment_method text, delivered_at timestamptz, price_etb numeric, payment_status payment_status);
    create table delivery_proofs(order_id uuid primary key, recipient_name text, delivery_note text,
      photo_path text, signature_path text, delivered_by uuid);
    create table storage.objects(bucket_id text,name text);
    create table payments(id uuid primary key default gen_random_uuid(), order_id uuid, provider text,
      provider_ref text, amount_etb numeric, event payment_event, raw_payload jsonb, receipt_path text,
      reviewed_by uuid, reviewed_at timestamptz, rejection_reason text, created_at timestamptz default now());
    create table admin_driver_payment_confirmation_events(order_id uuid);
    create table driver_commission_deposits(driver_id uuid, amount_etb numeric, status text);
    create table driver_commission_payments(like driver_commission_deposits);
    create table driver_commission_charges(driver_id uuid, order_id uuid, payment_id uuid unique,
      gross_etb numeric, commission_etb numeric, status text, source text, updated_at timestamptz);
    create table driver_commission_audit(driver_id uuid, action text, actor_id uuid, details jsonb);
    create table financial_corrections(source_payment_id uuid, refund_payment_id uuid,
      amount_etb numeric, driver_commission_reversal_etb numeric);
    create table driver_payment_confirmations(payment_id uuid primary key, order_id uuid, driver_id uuid,
      confirmed_at timestamptz, released_at timestamptz, gross_etb numeric, commission_percent numeric,
      commission_etb numeric, driver_net_etb numeric, commission_accrued_at timestamptz, commission_reversed_at timestamptz);
    insert into profiles values (md5('driver')::uuid,'driver'),(md5('admin')::uuid,'admin');
    insert into driver_commission_deposits values(md5('driver')::uuid,5000,'active');
    insert into orders select md5(i::text)::uuid,md5('driver')::uuid,null,'in_transit',
      case when i=6 then 'cash' else 'bank_telebirr' end,null,93450,'unpaid' from generate_series(1,8)i;
    insert into storage.objects select 'delivery-proofs',id::text||suffix from orders
      cross join (values('/photo'),('/signature')) files(suffix);
    alter table profiles add full_name text, add created_at timestamptz, add driver_status text;
    alter table orders add tracking_id text, add cancelled_at timestamptz, add accepted_at timestamptz;
    alter table driver_commission_charges add commission_percent numeric default 2, add created_at timestamptz default now();
    alter table driver_commission_payments add reviewed_at timestamptz, add submitted_at timestamptz;
    alter table financial_corrections add order_id uuid, add correction_type text, add created_at timestamptz;
    create table order_assignment_history(order_id uuid,action text,old_driver_id uuid,new_driver_id uuid,
      old_truck_id uuid,new_truck_id uuid);
    create table partner_driver_ownership(driver_id uuid,partner_id uuid,registration_id uuid);
    create table partner_organizations(id uuid,name text);
    create table partner_driver_registrations(id uuid,status text,reviewed_at timestamptz);
    alter table orders add payment_provider text, add payment_ref text;
    """ + load('202608291730',16,95)
        + load('202608281730',10,33) + load('202608281200',3,24)
        + load('202608281306',5,114) + load('202608281306',309,466)
        + load('202608290130',90) + load('202608281930',6,50)
        + load('202608280010',106,196) + load('202608222223',554,598)
        + load('202608281730',130,174) + load('202608281730',244,307)
        + load('202608281930',56,431) + load('202609051900') + load('202610120144',105,117)
        + load('202608242151',249,320) + load('202608281306',468,594)
        + load('202608291730',110,111) + load('202608291730',143,143) + load('202608291730',235,250)
        + load('202608271014',655,791) + load('202612131732') + load('202608282030')
        + """
    create trigger review before insert or update of event on payments
      for each row execute function prepare_payment_review_metadata();
    create trigger charge after insert or update of event on payments
      for each row execute function sync_cash_driver_commission_charge();
    create trigger accrue before insert or update of payment_id on driver_payment_confirmations
      for each row execute function populate_driver_payment_confirmation_financials();
    """ + load('202608281200',466,515) + load('202608280010',203,303)
        + load('202608281306',215,307) + load('202612151901',276,288)
        + load('202612151901',317,407) + load('202612151901',410,438))
    if '--without-legacy-debt' in sys.argv:
        sql('''drop trigger prepare_unpaid_trip_commission on driver_trip_payment_results;
          drop trigger audit_unpaid_trip_commission on driver_trip_payment_results;
          drop function private.prepare_unpaid_trip_commission();
          drop function private.audit_unpaid_trip_commission();''')


def rpc(actor, call):
    return f"set request.jwt.claim.sub='{sql_id(actor)}'; select {call};"


def sql_id(key):
    from hashlib import md5
    return md5(str(key).encode()).hexdigest()


def finish(i):
    order = f"md5('{i}')::uuid"
    method = 'cash_received' if i == 6 else 'bank_telebirr'
    return rpc('driver', f"""driver_finish_trip({order},'Receiver',null,{order}::text||'/photo',
      {order}::text||'/signature','{method}',93450,null)""")


def race(*calls):
    with ThreadPoolExecutor(len(calls)) as pool:
        return list(pool.map(sql, calls))


def tests():
    fixture()
    sql(finish(1), 'No HALLO Bank / Telebirr platform payment exists for this order')
    assert sql('select count(*) from delivery_proofs') == '0'
    sql(load('202612201930'))
    sql(finish(1).replace('/photo','/missing'), 'Proof files are missing')
    sql(finish(1).replace(sql_id('driver'),sql_id('admin')), 'database-assigned')
    sql(finish(1).replace('bank_telebirr','cash_received'), 'Customer selected Bank')
    assert sql('select count(*) from delivery_proofs') == '0'
    finance = rpc('admin',"admin_subject_trip_finance(md5('driver')::uuid,null,null,null)")
    for i in range(1,6):
        p = f"md5('p{i}')::uuid"
        review = rpc('admin', f'admin_review_customer_payment({p},true,null)')
        release = rpc('admin', f'admin_release_confirmed_driver_payment({p})')
        confirm = rpc('driver', f'driver_confirm_verified_payment({p})')
        if i == 1:
            sql(finish(i))
            assert sql('select count(*) from payments') == '0'
        sql(f"""insert into payments(id,order_id,provider,amount_etb,event,receipt_path)
          values({p},md5('{i}')::uuid,'{"telebirr" if i==2 else "cbe"}',93450,'initiated','receipt')""")
        sql(review.replace(sql_id('admin'),sql_id('driver')), 'Admin or CEO')
        if i == 2:
            sql(f"update payments set raw_payload=jsonb_build_object('source','driver_collection') where id={p}")
        if i == 1:
            sql(review)
            sql(release,'Assigned driver confirmation')
            race(confirm,confirm)
        elif i == 2:
            sql(finish(i))
            assert sql(f'select event from payments where id={p}') == 'initiated'
            assert sql(f"select commission_etb,deposit_consumed_etb from driver_trip_payment_results where payment_id={p}") == '0.00|0.00'
            assert sql(confirm) == 'reported_waiting_admin_verification'
            assert sql(f"select count(*) from driver_payment_confirmations where payment_id={p}") == '0'
            sql(review)
        elif i == 3:
            sql(review)
            sql(finish(i))
        elif i == 5:
            sql(finish(i).replace('bank_telebirr','payment_not_received'))
            race(review,confirm,confirm,review)
        else:
            race(review,finish(i),review,finish(i))
        assert sql(f'select count(*) from driver_payment_confirmation_events where payment_id={p}') == '1'
        retry = finish(i) if i != 5 else finish(i).replace('bank_telebirr','payment_not_received')
        race(review,retry,confirm)
        if i == 3:
            assert sql(f'select count(*) from driver_trip_payment_results where payment_id={p}') == '1'
        assert sql(f"select event from payments where id={p}") == 'held_escrow'
        report = json.loads(sql(finance))
        assert report['commission']['recorded_net_awaiting_release_etb'] == 91581
        assert report['ledger']['held_etb'] == 93450
        assert sorted(race(release,release)) == ['already_released','released']
        assert sql(f"""select gross_etb,commission_etb,driver_net_etb,released_at is not null
          from driver_payment_confirmations where payment_id={p}""") == '93450.00|1869.00|91581.00|t'
        assert sql(confirm) == 'already_released'
        report = json.loads(sql(finance))
        assert report['commission']['recorded_net_released_etb'] == i * 91581
        assert report['commission']['effective_commission_etb'] == i * 1869
        assert report['driver']['recorded_driver_net_etb'] == i * 91581
        assert report['ledger']['released_etb'] == i * 93450
    assert sql('select count(*) from driver_payment_confirmation_events') == '5'
    assert sql('select count(*) from driver_commission_charges') == '0'
    wallet = rpc('driver',"* from driver_financial_summary(md5('driver')::uuid)")
    assert list(map(float,sql(wallet).split('|'))) == [5,467250,9345,0,5000,5000,0]
    race(finish(6),finish(6))
    assert list(map(float,sql(wallet).split('|'))) == [6,560700,11214,0,5000,3131,0]
    report = json.loads(sql(finance))
    assert report['driver']['recorded_deposit_applied_etb'] == 1869
    assert report['commission']['effective_commission_etb'] == 11214
    assert sql('select count(*) from private.pending_bank_reports') == '0'
    assert sql('select count(*) from driver_commission_charges') == '1'
    assert sql('select count(*) from payments') == '6'
    assert sql('select count(*) from delivery_proofs') == '6'
    sql("insert into payments(id,order_id,event) values(md5('bad')::uuid,md5('7')::uuid,'released')")
    sql(rpc('admin',"admin_release_confirmed_driver_payment(md5('bad')::uuid)"),'Missing driver settlement evidence')
    # The actual #592 wrapper must survive: no second payment or status downgrade
    # when a driver disputes an already Admin-settled order.
    sql("insert into admin_driver_payment_confirmation_events values(md5('6')::uuid)")
    settled = "md5('6')::uuid"
    sql(rpc('driver',f"driver_record_trip_payment_result({settled},'cash_received',93450,null)"),
        'Admin already confirmed payment')
    sql(rpc('driver',f"driver_record_trip_payment_result({settled},'payment_not_received',null,null)"))
    assert sql(f'select payment_status from orders where id={settled}') == 'released'
    assert sql(f"select commission_etb from driver_trip_payment_results where order_id={settled} and result_type='payment_not_received'") == '0.00'
    assert sql(f'select count(*) from payments where order_id={settled}') == '1'
    assert sql("""select has_function_privilege('authenticated',
      'public.driver_record_trip_payment_result_before_592(uuid,text,numeric,text)','execute')""") == 'f'
    sql(finish(8))
    record = rpc('admin', "admin_record_payment(md5('8')::uuid,'cbe','late-8',93450,'held_escrow')")
    race(record,record)
    late_id = "(select id from public.payments where provider_ref='late-8')"
    assert sql("select count(*) from payments where provider_ref='late-8'") == '1'
    late_id = "'" + sql("select " + late_id) + "'::uuid"
    sql(rpc('admin', f'admin_release_confirmed_driver_payment({late_id})'), 'Assigned driver confirmation')
    sql(rpc('driver', f'driver_confirm_verified_payment({late_id})'))
    assert sql(rpc('admin', f'admin_release_confirmed_driver_payment({late_id})')) == 'released'
    print('PASS isolated authenticated bank, Telebirr, concurrent retries, cash and ledger reconciliation')
    admin_bodies = sql("select string_agg(md5(prosrc),',' order by proname) from pg_proc where proname in ('admin_review_customer_payment','admin_confirm_driver_payment','admin_release_confirmed_driver_payment')")
    # Exercise the production commission-position baseline rather than the
    # pre-593 cash-only helper used by the earlier historical scenarios.
    sql("alter table driver_commission_payments add column withholding_payment_id uuid; create table driver_commission_withholding_credits(driver_id uuid,amount_etb numeric)")
    current = load('20261220224503')
    position = current[current.index('create or replace function private.driver_commission_position('):current.index('create or replace function public.admin_confirm_driver_payment(')]
    current = load('202612151901')
    wallet_state = current[current.index('create or replace function private.driver_cash_wallet_state('):current.index('create or replace function public.my_driver_commission_summary(')]
    sql(position+wallet_state)
    sql(load('20261221175048'))
    assert sql("select string_agg(md5(prosrc),',' order by proname) from pg_proc where proname in ('admin_review_customer_payment','admin_confirm_driver_payment','admin_release_confirmed_driver_payment')") == admin_bodies
    sql("""insert into orders(id,driver_id,status,selected_payment_method,price_etb,payment_status)
      select md5(i::text)::uuid,md5('driver')::uuid,'in_transit','bank_telebirr',25100,'unpaid' from generate_series(9,11)i;
      insert into storage.objects select 'delivery-proofs',id::text||suffix from orders
      cross join (values('/photo'),('/signature')) files(suffix) where id in (md5('9')::uuid,md5('10')::uuid,md5('11')::uuid)""")
    def direct_finish(i, provider='cbe', reference='qa-direct-9'):
        order = f"md5('{i}')::uuid"
        return rpc('driver',f"driver_finish_trip_direct_bank({order},'Receiver',null,{order}::text||'/photo',{order}::text||'/signature','{provider}','{reference}',25100,null)")
    sql(direct_finish(9, reference=''), 'Exact trip amount')
    assert sql("select count(*) from delivery_proofs where order_id=md5('9')::uuid") == '0'
    before = float(sql("select available_deposit_etb from private.driver_cash_wallet_state(md5('driver')::uuid)"))
    assert len(set(race(direct_finish(9),direct_finish(9)))) == 1
    assert float(sql("select available_deposit_etb from private.driver_cash_wallet_state(md5('driver')::uuid)")) == before-502
    assert sql("select commission_etb,deposit_consumed_etb,driver_net_etb from driver_trip_payment_results where order_id=md5('9')::uuid and result_type='bank_telebirr'") == '502.00|502.00|24598.00'
    assert sql("select count(*) from driver_commission_charges where order_id=md5('9')::uuid") == '1'
    sql(finish(10).replace('bank_telebirr','payment_not_received'))
    late_direct = rpc('driver',"driver_confirm_direct_bank_payment(md5('10')::uuid,'telebirr','qa-direct-10',25100,null)")
    assert len(set(race(late_direct,late_direct))) == 1
    sql("insert into payments(id,order_id,provider,provider_ref,amount_etb,event,receipt_path) values(md5('platform-11')::uuid,md5('11')::uuid,'cbe','qa-platform-11',25100,'held_escrow','receipt')")
    sql(finish(11).replace('bank_telebirr','payment_not_received'))
    sql(rpc('driver',"driver_confirm_direct_bank_payment(md5('11')::uuid,'cbe','qa-direct-11',25100,null)"),'Existing platform payment')
    assert sql("select event from payments where id=md5('platform-11')::uuid") == 'held_escrow'
    print('PASS direct Driver bank/Telebirr: atomic completion, post-delivery collection, exact single commission, concurrent retry and HALLO escrow isolation; Admin bodies unchanged')


with TemporaryDirectory() as root:
    for key in list(os.environ):
        if key.startswith('PG'):
            del os.environ[key]
    run(['initdb','-D',root+'/data','-A','trust','--no-locale','-E','UTF8'],check=True,capture_output=True)
    os.environ['PGPASSWORD'] = secrets.token_hex(24)
    hba = Path(root) / 'data/pg_hba.conf'
    hba.write_text('local all authenticated scram-sha-256\n' + hba.read_text())
    run(['pg_ctl','-D',root+'/data','-l',root+'/log','-o',f"-k {root} -c listen_addresses=''","start"],check=True)
    try:
        tests()
    finally:
        run(['pg_ctl','-D',root+'/data','stop'],check=True)
