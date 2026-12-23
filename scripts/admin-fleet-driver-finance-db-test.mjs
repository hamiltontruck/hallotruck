import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const id = (value) => "00000000-0000-4000-8000-" + String(value).padStart(12, "0");
const admin = id(1), driver = id(2), partnerDriver = id(3), truck = id(10), order = id(50);
const setActor = (value) => db.query("select set_config('test.actor',$1,false)", [value]);
const setStatus = (active, expected = !active, subject = driver) =>
  db.query("select public.admin_set_driver_operational_status($1,$2,$3,'Fleet fixture approval')", [subject, active, expected]);
async function roster(scope, search = null, active = null) {
  return (await db.query("select public.admin_fleet_driver_roster_page($1,$2,$3,1) as result", [scope, search, active])).rows[0].result;
}
async function report(from = null, through = null, subject = driver, vehicle = null) {
  return (await db.query("select public.admin_subject_trip_finance($1,$2,$3,$4) as result", [subject, vehicle, from, through])).rows[0].result;
}

try {
  await db.exec(`
    create role anon; create role authenticated; create schema private; create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.actor',true),'')::uuid $$;
    create table profiles(id uuid primary key, role text, full_name text, phone text, email text, home_address text,
      driver_status text, created_at timestamptz default now());
    create table partner_organizations(id uuid primary key, name text);
    create table partner_driver_ownership(driver_id uuid primary key, partner_id uuid, registration_id uuid);
    create table partner_driver_registrations(id uuid primary key, status text, reviewed_at timestamptz);
    create table trucks(id uuid primary key, driver_id uuid, plate_number text, status text, partner_id uuid, created_at timestamptz default now(), updated_at timestamptz default now());
    create table orders(id uuid primary key, driver_id uuid, truck_id uuid, status text, price_etb numeric,
      accepted_at timestamptz, delivered_at timestamptz, cancelled_at timestamptz);
    create table order_assignment_history(order_id uuid, action text, old_driver_id uuid, new_driver_id uuid, old_truck_id uuid, new_truck_id uuid);
    create table payments(id uuid primary key, order_id uuid, event text, amount_etb numeric, reviewed_at timestamptz, created_at timestamptz);
    create table driver_trip_payment_results(order_id uuid, assigned_driver_id uuid, payment_id uuid, result_type text,
      amount_collected numeric, driver_net_etb numeric, deposit_consumed_etb numeric, collected_at timestamptz);
    create table driver_commission_payments(driver_id uuid, amount_etb numeric, status text, reviewed_at timestamptz, submitted_at timestamptz);
    create table financial_corrections(order_id uuid, amount_etb numeric, driver_commission_reversal_etb numeric, correction_type text, created_at timestamptz);
    create table fixture_accruals(order_id uuid, driver_id uuid, commission_etb numeric, commission_accrued_at timestamptz, driver_net_etb numeric, released_at timestamptz);
    create function private.require_active_leadership(text) returns void language plpgsql security definer as $$
    begin
      if not exists (select 1 from public.profiles where id = auth.uid() and role in ('admin','ceo') and driver_status <> 'suspended')
      then raise exception 'Active Admin or CEO required' using errcode='42501'; end if;
    end; $$;
    create function public.admin_platform_commission_accruals() returns setof public.fixture_accruals language sql as $$ select * from public.fixture_accruals $$;
    create function public.driver_financial_summary(uuid) returns table(commission_due_etb numeric) language sql as $$ select 18::numeric $$;
    insert into profiles(id,role,full_name,phone,driver_status) values
      ('${admin}','admin','Admin',null,'active'),
      ('${driver}','driver','HALLO Fixture','0000000001','approved'),
      ('${partnerDriver}','driver','Partner Fixture','0000000002','approved'),
      ('${id(4)}','admin','Suspended',null,'suspended'),
      ('${id(5)}','partner','Partner Member',null,'active');
    insert into partner_organizations values ('${id(20)}','Partner organization');
    insert into partner_driver_registrations values ('${id(21)}','approved','2026-12-01T00:00:00Z');
    insert into partner_driver_ownership values ('${partnerDriver}','${id(20)}','${id(21)}');
    insert into trucks(id,driver_id,plate_number) values ('${truck}','${driver}','AA 123'), ('${id(11)}',null,'OR 456');
  `);
  const ownership = await readFile("supabase/migrations/20261012014441_partner_driver_workspace_separation.sql", "utf8");
  await db.exec(ownership.slice(ownership.indexOf("create function public.list_admin_driver_roster"), ownership.indexOf("create function public.list_partner_driver_roster")));
  await db.exec(await readFile("supabase/migrations/20261213173100_admin_fleet_driver_operations.sql", "utf8"));
  await db.exec(await readFile("supabase/migrations/20261213173200_admin_subject_trip_finance.sql", "utf8"));
  await db.query(`insert into orders values
    ($1,$2,$3,'delivered',1000,'2026-12-12T18:00:00Z','2026-12-12T20:59:59Z',null),
    ($4,$5,$6,'delivered',600,'2026-12-12T19:00:00Z','2026-12-12T21:30:00Z',null),
    ($7,$2,$3,'accepted',800,'2026-12-13T01:00:00Z',null,null)`,
  [order, driver, truck, id(51), partnerDriver, id(11), id(52)]);
  await db.query("insert into order_assignment_history values ($1,'reassign',$2,$3,$4,$5)", [id(51), driver, partnerDriver, truck, id(11)]);
  await db.query(`insert into payments values
    ($1,$2,'released',1000,'2026-12-12T21:00:00Z','2026-12-12T20:30:00Z'),
    ($3,$2,'refunded',120,'2026-12-13T05:00:00Z','2026-12-13T05:00:00Z'),
    ($4,$5,'released',600,'2026-12-13T05:00:00Z','2026-12-13T05:00:00Z')`, [id(61), order, id(62), id(63), id(51)]);
  await db.query("insert into driver_trip_payment_results values ($1,$2,$3,'cash_received',1000,980,6,'2026-12-12T21:00:00Z')", [order, driver, id(61)]);
  await db.query("insert into fixture_accruals values ($1,$2,18,'2026-12-12T21:00:00Z',862,'2026-12-13T03:00:00Z')", [order, driver]);
  await db.query(`insert into driver_commission_payments values
    ($1,4,'approved','2026-12-13T05:00:00Z','2026-12-12T10:00:00Z'),
    ($1,3,'pending',null,'2026-12-13T05:00:00Z')`, [driver]);
  await db.query("insert into financial_corrections values ($1,120,2,'payment_reversal','2026-12-13T05:00:00Z')", [order]);

  for (const actor of [driver, partnerDriver, id(4), id(5), ""]) {
    await setActor(actor);
    await assert.rejects(roster("hallo"), /Active Admin or CEO/);
    await assert.rejects(setStatus(false), /Active Admin or CEO/);
    await assert.rejects(report(), /Active Admin or CEO/);
  }

  await setActor(admin);
  assert.deepEqual((await roster("hallo")).rows.map((row) => row.id), [driver]);
  assert.deepEqual((await roster("partner")).rows.map((row) => row.id), [partnerDriver]);
  assert.equal((await roster("hallo", "aa123")).total, 1);
  const vehicleSearch = (await db.query("select public.admin_vehicle_history_page($1,1) as result", ["aa 123"])).rows[0].result;
  assert.deepEqual(vehicleSearch.rows.map((row) => row.id), [truck]);
  assert.ok(vehicleSearch.rows[0].registered_at);
  assert.equal((await roster("hallo", "0000000001")).total, 1);
  await assert.rejects(setStatus(false), /ongoing assigned trip/);
  await db.query("update orders set status='cancelled' where id=$1", [id(52)]);
  await setStatus(false);
  assert.equal((await roster("hallo", null, false)).rows[0].active, false);
  await assert.rejects(setStatus(false, true), /status changed/);
  await assert.rejects(db.query("insert into orders(id,driver_id,status) values ($1,$2,'accepted')", [id(53), driver]), /operationally inactive/);
  await assert.rejects(db.query("update trucks set driver_id=$1 where id=$2", [driver, id(11)]), /operationally inactive/);
  assert.equal((await db.query("select count(*)::int as count from private.driver_operational_history")).rows[0].count, 1);
  assert.equal((await db.query("select actor_id from private.driver_operational_history")).rows[0].actor_id, admin);
  await setStatus(true);

  const day = await report("2026-12-13", "2026-12-13");
  assert.equal(day.trips.trips, 1);
  assert.equal(day.trips.completed, 0);
  assert.equal(day.trips.completed_freight_etb, null);
  assert.equal(day.ledger.released_etb, 1000);
  assert.equal(day.ledger.refund_etb, 120);
  assert.equal(day.driver.confirmed_driver_cash_etb, 1000);
  assert.equal(day.driver.recorded_driver_net_etb, 980);
  assert.equal(day.commission.verified_commission_paid_etb, 4);
  assert.equal(day.commission.commission_reversals_etb, 2);
  assert.equal(day.commission.recorded_net_released_etb, 862);
  assert.equal(day.commission.recorded_net_awaiting_release_etb, null);
  assert.equal(day.unresolved_attribution, 1);
  for (const [from, through] of [["2026-12-01", "2026-12-31"], ["2026-01-01", "2026-12-31"], [null, null]]) {
    const summary = await report(from, through);
    assert.equal(summary.trips.completed, 1);
    assert.equal(summary.trips.completed_freight_etb, 1000);
    assert.equal(summary.lifetime_commission_outstanding_etb, 18);
    assert.equal(summary.commission.effective_commission_etb, 18);
  }
  const vehicle = await report(null, null, null, truck);
  assert.equal(vehicle.commission.verified_commission_paid_etb, null);
  assert.equal(vehicle.lifetime_commission_outstanding_etb, null);
  assert.equal((await db.query("select count(*)::int as count from payments")).rows[0].count, 3);
  // Reconcile the current reporting RPC against immutable full-payout rows.
  // The pre-existing legacy cash/correction fixture above remains unchanged.
  const legacyBaseline=await report();
  await db.exec("create table admin_driver_payment_confirmation_events(payment_id uuid primary key)");
  const payoutMigration = await readFile("supabase/migrations/20261220224503_admin_full_payout_deposit_commission.sql", "utf8");
  await db.exec(payoutMigration.slice(payoutMigration.indexOf("create table public.driver_full_payout_settlements"), payoutMigration.indexOf("alter table public.driver_full_payout_settlements")));
  await db.exec(await readFile("supabase/migrations/20261222211500_admin_finance_full_payout_report.sql", "utf8"));
  const {full_payout:noPayouts,...legacyAfter}=await report();
  assert.deepEqual(legacyAfter,legacyBaseline,"Adding payout reporting cannot change existing legacy totals");
  assert.equal(noPayouts.full_payout_etb,null,"No recorded payout is unknown, not zero");
  for (const [n,owner,vehicle,gross,deposit,settled] of [
    [70,driver,truck,1000,20,'2026-12-31T20:59:59Z'],
    [71,driver,truck,2000,8,'2026-12-31T21:00:00Z'],
    [72,partnerDriver,id(11),3000,0,'2027-01-01T01:00:00Z'],
  ]) {
    await db.query("insert into orders values ($1,$2,$3,'delivered',$4,'2026-12-30T00:00:00Z','2026-12-31T20:30:00Z',null)", [id(n),owner,vehicle,gross]);
    await db.query("insert into admin_driver_payment_confirmation_events values ($1)",[id(n+100)]);
    await db.query(`insert into driver_full_payout_settlements
      (payment_id,order_id,driver_id,gross_etb,payout_etb,commission_etb,driver_net_etb,deposit_consumed_etb,deposit_before_etb,deposit_after_etb,commission_due_after_etb,completed_at,settled_at)
      values ($1,$2,$3,$4,$4,$4*0.02,$4*0.98,$5,$5,0,$4*0.02-$5,'2026-12-31T20:30:00Z',$6)`,[id(n+100),id(n),owner,gross,deposit,settled]);
    // A legacy/result row for the SAME order must never be added a second time.
    await db.query("insert into driver_trip_payment_results values ($1,$2,$3,'bank_telebirr',$4,$5,$6,$7)",[id(n),owner,id(n+100),gross,gross*.98,deposit,settled]);
  }
  const full = await report();
  assert.deepEqual(full.full_payout, {full_payout_etb:3000,full_payout_commission_etb:60,full_payout_deposit_applied_etb:28});
  assert.equal(full.driver.recorded_driver_net_etb,3920,"Legacy 980 + full-payout entitlements 980 + 1960, counted once");
  assert.equal(full.driver.recorded_deposit_applied_etb,34,"Legacy deposit 6 + full-payout deposit 28, counted once");
  assert.equal(full.driver.confirmed_driver_cash_etb,1000,"Gross full payout must not become direct cash collection");
  for (const dates of [['2026-12-31','2026-12-31'],['2026-12-01','2026-12-31'],['2026-01-01','2026-12-31']]) {
    assert.equal((await report(...dates)).full_payout.full_payout_etb,1000,"Settlement is scoped by Addis date, not completion date");
  }
  const january=await report('2027-01-01','2027-01-31');
  assert.deepEqual(january.full_payout,{full_payout_etb:2000,full_payout_commission_etb:40,full_payout_deposit_applied_etb:8});
  assert.equal(january.trips.completed,0,"Completed in December; payout posted in January");
  assert.equal((await report(null,null,null,truck)).full_payout.full_payout_etb,3000);
  assert.equal((await report(null,null,partnerDriver)).full_payout.full_payout_etb,3000,"Separate driver's own payout only");
  assert.equal((await report(null,null,null,id(11))).full_payout.full_payout_deposit_applied_etb,0,"Recorded zero deposit is zero, not unknown");
  // Current assignment cannot override the immutable payout's Driver identity.
  await db.query("insert into order_assignment_history values ($1,'reassign',$2,$3,$4,$5)",[id(70),driver,partnerDriver,truck,id(11)]);
  await db.query("update orders set driver_id=$1,truck_id=$2 where id=$3",[partnerDriver,id(11),id(70)]);
  assert.equal((await report()).full_payout.full_payout_etb,3000);
  assert.equal((await report(null,null,partnerDriver)).full_payout.full_payout_etb,3000);
  assert.equal((await report(null,null,null,truck)).full_payout.full_payout_etb,2000,"Ambiguous prior vehicle payout is not guessed");
  await db.query("insert into profiles(id,role,driver_status) values ($1,'ceo','active')",[id(6)]);
  await setActor(id(6));
  assert.equal((await report()).full_payout.full_payout_etb,3000,"Active CEO can read the same audited report");
  await assert.rejects(db.query("select admin_subject_trip_finance($1,$2,null,null)",[driver,truck]),/Select one subject/);
  await assert.rejects(report('2027-02-01','2027-01-01'),/valid date range/);
  for(const actor of [driver,partnerDriver,id(4),id(5),'']) {
    await setActor(actor);await assert.rejects(report(),/Active Admin or CEO/);
  }
  await setActor(admin);
  assert.equal((await db.query("select count(*)::int n from driver_full_payout_settlements")).rows[0].n,3,"Reporting cannot mutate settlement rows");
  console.log("PASS Driver roster and finance: canonical ownership, audited persistence, assignment guards, historical attribution, reporting periods and unallocated commission");
} finally {
  await db.close();
}
