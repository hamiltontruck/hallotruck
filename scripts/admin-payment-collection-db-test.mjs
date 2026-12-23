import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const page = async (number, filter, search = null) => (
  await db.query("select public.admin_payment_collection_page($1,$2,$3) as result", [number, filter, search])
).rows[0].result;

try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema private;
    create function private.is_admin_or_ceo() returns boolean language sql stable
      as $$ select current_setting('fixture.role', true) in ('admin','ceo') $$;
    create table orders (id integer primary key, created_at timestamptz, status text, price_etb numeric,
      tracking_id text, customer_name text, customer_phone text, pickup_address text, dropoff_address text,
      vehicle_type text, payment_status text, driver_id uuid, truck_id uuid, accepted_at timestamptz, delivered_at timestamptz);
    create table payments (id integer primary key, order_id integer, event text, provider text,
      provider_ref text, amount_etb numeric, created_at timestamptz default now());
    create table financial_corrections (order_id integer, source_payment_id integer, correction_type text, amount_etb numeric);
    insert into orders(id,created_at,status,price_etb,tracking_id,customer_name,customer_phone) select i, now() + i * interval '1 minute',
      case when i = 1 then 'delivered' else 'placed' end, 100, 'HT-' || i,
      case when i = 1 then 'Historic Account' else 'Customer' end,
      case when i = 1 then '0901234567' else null end from generate_series(1,126) i;
    insert into payments(id, order_id, event, provider, provider_ref, amount_etb) values
      (1, 1, 'released', 'bank', 'OLD-REFERENCE-%_', 50),
      (2, 1, 'initiated', 'bank', 'pending-reference', 30),
      (3, 2, 'refunded', 'bank', 'old-refund', 40),
      (4, 3, 'held_escrow', 'bank', 'held-reference', 100),
      (5, 4, 'released', 'bank', 'extra-reference', 120);
    insert into financial_corrections values (2, 3, 'legacy_refund_restoration', 10);
  `);
  await db.exec(await readFile(new URL("../supabase/migrations/20261204203100_admin_payment_collection_page.sql", import.meta.url), "utf8"));
  await db.exec("set role anon");
  await assert.rejects(page(1, "all"), { code: "42501" });
  await db.exec("set role authenticated; set fixture.role='suspended'");
  await assert.rejects(page(1, "all"), { code: "42501" });
  await db.exec("set fixture.role='customer'");
  await assert.rejects(page(1, "all"), { code: "42501" });
  await db.exec("set fixture.role='admin'");
  await assert.rejects(page(1, "unknown"), { code: "22023" });
  const first = await page(1, "all");
  const last = await page(99, "all");
  assert.equal(first.total, 126);
  assert.equal(first.rows.length, 25);
  assert.equal(last.page, 6);
  assert.equal(last.rows.length, 1);
  const ids = [];
  for (let number = 1; number <= 6; number++) ids.push(...(await page(number, "all")).rows.map(row => row.order.id));
  assert.equal(new Set(ids).size, 126);
  for (const query of ["old-reference-%_", "historic account", "901234567", "ht-1"]) {
    const historic = (await page(1, "pending", query)).rows[0];
    assert.equal(historic.order.id, 1);
    assert.equal(historic.summary.verifiedPaid, 50);
    assert.equal(historic.summary.pendingVerification, 30);
    assert.equal(historic.summary.balanceToPay, 50);
  }
  const queue = await page(1, "action");
  assert.deepEqual(queue.rows.map(row => row.order.id), [2, 1]);
  assert.equal(queue.counts.anomaly_amount, 30);
  assert.equal(queue.counts.outstanding, 50);
  assert.equal(queue.rows[0].refunds[0].restored, 10);
  assert.equal((await page(1, "paid")).rows[0].order.id, 3);
  assert.equal((await page(1, "overpaid")).rows[0].summary.customerCredit, 20);
  await db.exec("set fixture.role='ceo'");
  assert.equal((await page(1, "all", "missing")).total, 0);
  console.log("PASS Payment Collection: ACL, pagination across 126 orders, literal historical search, ledger classification and correction totals");
} finally {
  await db.close();
}
