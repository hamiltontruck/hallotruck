import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const id = (value) => "00000000-0000-4000-8000-" + String(value).padStart(12, "0");
const actor = (role) => db.query("select set_config('test.actor', $1, false)", [role]);
const search = async ({ term = null, status = null, evidence = null, from = null, through = null, page = 1, driver = null, truck = null } = {}) =>
  (await db.query("select public.admin_dispatch_history_page($1,$2,$3,$4,$5,$6,$7,$8) as result",
    [term, status, evidence, from, through, page, driver, truck])).rows[0].result;

try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema private;
    create function private.require_active_leadership(text) returns void language plpgsql as $$
    begin
      if coalesce(current_setting('test.actor', true), '') not in ('admin', 'ceo') then
        raise exception 'Active Admin or CEO required' using errcode = '42501';
      end if;
    end;
    $$;
    create table profiles(id uuid primary key, full_name text, phone text);
    create table trucks(id uuid primary key, plate_number text);
    create table partner_organizations(id uuid primary key, name text);
    create table orders(
      id uuid primary key, tracking_id text, status text, payment_status text,
      pickup_address text, dropoff_address text, driver_id uuid, truck_id uuid,
      price_etb numeric, service_date date, created_at timestamptz,
      accepted_at timestamptz, delivered_at timestamptz, cancelled_at timestamptz
    );
    create table partner_job_requests(id uuid primary key, partner_id uuid, order_id uuid, status text, created_at timestamptz);
    create table delivery_proofs(order_id uuid, photo_path text, signature_path text);
    create table admin_delivery_completions(order_id uuid, photo_path text, signature_path text);
    create table order_assignment_history(order_id uuid, old_driver_id uuid, new_driver_id uuid, old_truck_id uuid, new_truck_id uuid);
    insert into profiles values ('${id(1)}','Historic Driver','0000000001'), ('${id(2)}','Current Driver','0000000002');
    insert into trucks values ('${id(10)}','OR 42 A'), ('${id(11)}','AA 42 A');
    insert into partner_organizations values ('${id(20)}','Fixture carrier');
  `);
  await db.exec(await readFile("supabase/migrations/20261213173000_admin_dispatch_history.sql", "utf8"));
  await db.query(`insert into orders(id, tracking_id, status, payment_status, driver_id, truck_id, created_at)
    values ($1,'HT-HISTORIC','delivered','released',$2,$3,'2026-12-12 21:00:00+00'),
           ($4,'HT-PREVIOUS-DAY','cancelled','pending',$2,$3,'2026-12-12 20:59:59+00')`,
    [id(100), id(2), id(11), id(101)]);
  await db.query("insert into order_assignment_history values($1,$2,$3,$4,$5)", [id(100), id(1), id(2), id(10), id(11)]);
  await db.query("insert into partner_job_requests values($1,$2,$3,'confirmed',now())", [id(30), id(20), id(100)]);
  await db.query("insert into delivery_proofs values($1,'private-photo',null)", [id(100)]);
  await db.query("insert into admin_delivery_completions values($1,null,'private-signature')", [id(100)]);
  await db.exec(`insert into orders(id,tracking_id,status,created_at)
    select ('00000000-0000-4000-8000-' || lpad((8000 + n)::text,12,'0'))::uuid,
           'HT-PAGE-' || n, 'placed', '2026-12-13 00:00:00+00'::timestamptz
    from generate_series(1,2200) n`);

  await db.exec("set role authenticated");
  for (const role of ["customer", "partner", "driver", "suspended", ""]) {
    await actor(role);
    await assert.rejects(search(), /Active Admin or CEO/);
  }
  await actor("admin");
  const first = await search();
  const second = await search({ page: 2 });
  assert.equal(first.total, 2202);
  assert.equal(first.rows.length, 50);
  assert.equal(second.total, first.total);
  assert.equal(second.rows.some((row) => first.rows.some((item) => item.id === row.id)), false);
  assert.deepEqual((await search({ page: 45 })).rows.map((row) => row.tracking_id), ["HT-HISTORIC", "HT-PREVIOUS-DAY"]);

  for (const options of [{ term: "or42 a" }, { term: "Historic Driver" }, { term: "0000000001" },
    { term: "Fixture carrier" }, { driver: id(1) }, { truck: id(10) }]) {
    const result = await search(options);
    assert.equal(result.total, 1);
    assert.equal(result.rows[0].id, id(100));
    assert.equal(result.rows[0].has_photo, true);
    assert.equal(result.rows[0].has_signature, true);
    assert.doesNotMatch(JSON.stringify(result), /private-photo|private-signature/);
  }
  assert.equal((await search({ term: "AA42A" })).total, 2);
  assert.equal((await search({ term: "HT-%" })).total, 0);
  assert.equal((await search({ status: "delivered", evidence: "missing" })).total, 0);
  assert.equal((await search({ status: "cancelled", evidence: "missing" })).total, 1);
  assert.equal((await search({ term: "HT-HISTORIC", from: "2026-12-13", through: "2026-12-13" })).total, 1);
  assert.equal((await search({ term: "HT-PREVIOUS-DAY", from: "2026-12-13", through: "2026-12-13" })).total, 0);
  await assert.rejects(search({ from: "2026-12-14", through: "2026-12-13" }), /Invalid Dispatch/);
  await actor("ceo");
  assert.equal((await search({ evidence: "available" })).total, 1);
  await db.exec("reset role; set role anon");
  await assert.rejects(search(), /permission denied/);
  console.log("PASS Dispatch history: role access, 2,202-order pagination, historical identifiers, Addis Ababa dates and proof privacy");
} finally {
  await db.close();
}
