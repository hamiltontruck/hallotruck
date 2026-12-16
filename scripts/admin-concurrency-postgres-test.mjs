import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { id, installDispatchFleetFixture } from "./admin-dispatch-fleet-db-fixture.mjs";

const url = new URL(process.env.HALLO_TEST_DATABASE_URL);
const clientModule = process.env.HALLO_PG_CLIENT_MODULE;
if (!clientModule || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
    !url.pathname.startsWith("/hallo_qa_")) {
  throw new Error("Use a disposable local PostgreSQL database named hallo_qa_* and provide a pg module path");
}
const { default: pg } = await import(pathToFileURL(clientModule));
const setup = new pg.Client({ connectionString: url.href });
const first = new pg.Client({ connectionString: url.href });
const second = new pg.Client({ connectionString: url.href });

async function overlap(lockSql, lockArgs, contenderSql, contenderArgs) {
  await first.query("begin");
  try {
    const winner = await first.query(lockSql, lockArgs);
    const contender = second.query(contenderSql, contenderArgs).then(value => ({ value }), error => ({ error }));
    let observed = false;
    for (let attempt = 0; attempt < 100; attempt++) {
      const { rows } = await setup.query("select pg_catalog.pg_blocking_pids($1) as blockers", [second.processID]);
      if (rows[0].blockers.includes(first.processID)) { observed = true; break; }
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.ok(observed, "The contender must actually block on the first backend");
    await first.query("commit");
    return { winner, contender: await contender };
  } catch (error) {
    await first.query("rollback");
    throw error;
  }
}

try {
  await Promise.all([setup.connect(), first.connect(), second.connect()]);
  const { rows } = await setup.query("select to_regclass('public.trucks') as trucks");
  assert.equal(rows[0].trucks, null, "The disposable database must be empty");
  await installDispatchFleetFixture({ exec: (sql) => setup.query(sql) });
  await setup.query(`
    alter table trucks add column plate_key text unique, add column gps_provider text, add column gps_external_id text;
    update trucks set plate_key = 'QA-' || right(id::text, 2);
    create function private.normalize_fleet_plate(text) returns text language sql as $$ select upper(btrim($1)) $$;
    create table fleet_audit_events(entity_type text, entity_id uuid, truck_id uuid, partner_id uuid,
      subject_driver_id uuid, event_type text, reason text, old_values jsonb, new_values jsonb, actor_id uuid, source text);
  `);
  for (const migration of ["20261128015726_admin_link_fleet_gps.sql", "20261128015948_mask_fleet_gps_audit_identifiers.sql"]) {
    await setup.query(await readFile(new URL("../supabase/migrations/" + migration, import.meta.url), "utf8"));
  }
  for (const client of [first, second]) {
    await client.query("set role authenticated");
    await client.query("select set_config('test.actor',$1,false)", [id(1)]);
  }
  const assign = "select public.admin_assign_fleet_driver($1,$2,'QA concurrent assignment')";
  const driver = await overlap(assign, [id(8), id(4)], assign, [id(9), id(4)]);
  assert.match(driver.contender.error?.message ?? "", /already assigned/);
  assert.equal((await setup.query("select count(*)::int as n from trucks where driver_id=$1", [id(4)])).rows[0].n, 1);

  const link = "select public.admin_link_fleet_gps($1,$2)";
  const gps = await overlap(link, ["QA-08", "123456789012345"], link, ["QA-09", "123456789012345"]);
  assert.equal(gps.contender.error?.code, "23505");
  const audit = (await setup.query("select new_values, actor_id from fleet_audit_events")).rows;
  assert.equal(audit.length, 1);
  assert.equal(audit[0].actor_id, id(1));
  assert.equal(JSON.stringify(audit[0]).includes("123456789012345"), false);

  const confirm = "select (public.admin_confirm_partner_job_request($1,$2)).status";
  const dispatch = await overlap(confirm, [id(11), id(12)], confirm, [id(11), id(13)]);
  assert.equal(dispatch.winner.rows[0].status, "confirmed");
  assert.equal(dispatch.contender.value?.rows[0].status, "confirmed");
  assert.deepEqual((await setup.query("select status, truck_id, driver_id from orders")).rows, [
    { status: "accepted", truck_id: id(6), driver_id: id(3) },
  ]);
  assert.equal((await setup.query("select count(*)::int as n from partner_activity_log")).rows[0].n, 1);
  // Exercise the historical database trigger with two recording transactions.
  await setup.query(`
    create type public.payment_event as enum ('initiated','held_escrow','released','failed','refunded');
    create table public.payments(id uuid primary key, order_id uuid not null references orders(id),
      provider text not null, provider_ref text, event public.payment_event, created_at timestamptz default now());
    insert into public.orders (id, tracking_id, status) values ('${id(21)}', 'QA-OTHER', 'placed');
  `);
  const paymentMigration = await readFile(new URL("../supabase/migrations/20260830022800_harden_payment_reference_integrity.sql", import.meta.url), "utf8");
  const triggerEnd = paymentMigration.indexOf("-- All payment mutations");
  assert.ok(triggerEnd > 0);
  await setup.query(paymentMigration.slice(0, triggerEnd) + "commit;");
  await Promise.all([first.query("reset role"), second.query("reset role")]);
  const payment = "insert into public.payments(id, order_id, provider, provider_ref, event) values ($1,$2,$3,$4,'initiated')";
  const duplicate = await overlap(payment, [id(22), id(5), "Telebirr", " QA-REF "],
    payment, [id(23), id(21), " telebirr ", "qa-ref"]);
  assert.equal(duplicate.contender.error?.code, "23505");
  assert.equal((await setup.query("select count(*)::int as n from public.payments")).rows[0].n, 1);
  console.log("PASS concurrent normalized provider-reference uniqueness across two orders");
  console.log("PASS separate PostgreSQL connections: driver and IMEI conflicts, replayed dispatch, single assignment and audit");
} finally {
  await Promise.allSettled([first.end(), second.end(), setup.end()]);
}
