import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const id = (number) => `00000000-0000-0000-0000-${String(number).padStart(12, "0")}`;
const admin = id(1);
const order = id(2);
const payment = id(3);
const receipt = (actor, paymentId, key) => `${actor}/${order}/${paymentId}/${id(key)}.pdf`;
const attach = (paymentId, path) => db.query("select public.admin_attach_payment_receipt($1, $2)", [paymentId, path]);

try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create schema private;
    create schema storage;
    create function auth.uid() returns uuid language sql stable
      as 'select current_setting(''test.actor'', true)::uuid';
    create function private.is_admin_or_ceo() returns boolean language sql stable
      as 'select auth.uid() = ''${admin}''::uuid';
    create table storage.objects (bucket_id text, name text, primary key(bucket_id, name));
    create table public.payments (
      id uuid primary key, order_id uuid not null, event text not null,
      amount_etb numeric not null, provider text not null, provider_ref text not null,
      receipt_path text, raw_payload jsonb
    );
    insert into public.payments values
      ('${payment}', '${order}', 'initiated', 30000, 'telebirr', 'TEST-REF', null, '{"source":"admin"}'),
      ('${id(4)}', '${order}', 'released', 10, 'telebirr', 'TEST-RELEASED', null, null),
      ('${id(5)}', '${order}', 'initiated', 10, 'cash', 'TEST-CASH', null, null),
      ('${id(6)}', '${order}', 'initiated', 10, 'telebirr', 'TEST-DRIVER', null, '{"source":"driver_collection"}'),
      ('${id(11)}', '${order}', 'held_escrow', 30000, 'telebirr', 'TEST-HELD', null, '{"source":"admin"}');
  `);
  const migration = new URL("../supabase/migrations/20261203163000_admin_attach_payment_receipt.sql", import.meta.url);
  await db.exec(await readFile(migration, "utf8"));

  const validPath = receipt(admin, payment, 7);
  const secondPath = receipt(admin, payment, 8);
  const heldPath = receipt(admin, id(11), 12);
  for (const path of [validPath, secondPath, heldPath]) {
    await db.query("insert into storage.objects values ('payment-receipts', $1)", [path]);
  }
  await db.exec("set role anon");
  await assert.rejects(attach(payment, validPath), /permission denied/);
  await db.exec("reset role; set role authenticated");
  await db.query("select set_config('test.actor', $1, false)", [id(9)]);
  await assert.rejects(attach(payment, validPath), /Admin or CEO access required/);

  await db.query("select set_config('test.actor', $1, false)", [admin]);
  await assert.rejects(attach(payment, receipt(id(9), payment, 7)), /Invalid payment receipt path/);
  await assert.rejects(attach(payment, receipt(admin, id(4), 7)), /Invalid payment receipt path/);
  await assert.rejects(attach(payment, receipt(admin, payment, 10)), /upload was not found/);
  for (const paymentId of [id(4), id(5), id(6)]) {
    await assert.rejects(attach(paymentId, receipt(admin, paymentId, 7)), /Only pending or held escrow non-cash customer payments/);
  }

  await attach(id(11), heldPath);
  await attach(id(11), heldPath);
  await attach(payment, validPath);
  await attach(payment, validPath);
  await assert.rejects(attach(payment, secondPath), /already has a receipt/);
  await db.exec("reset role");
  const held = (await db.query("select * from public.payments where id=$1", [id(11)])).rows[0];
  assert.equal(held.event, 'held_escrow');
  assert.equal(Number(held.amount_etb), 30000);
  assert.equal(held.provider_ref, 'TEST-HELD');
  assert.equal(held.receipt_path, heldPath);
  const { rows: [row] } = await db.query("select * from public.payments where id = $1", [payment]);
  assert.equal(row.event, "initiated");
  assert.equal(Number(row.amount_etb), 30000);
  assert.equal(row.order_id, order);
  assert.equal(row.provider, "telebirr");
  assert.equal(row.provider_ref, "TEST-REF");
  assert.equal(row.receipt_path, validPath);
  assert.equal(row.raw_payload.source, "admin");
  assert.equal(row.raw_payload.receipt_attached_by, admin);
  assert.ok(row.raw_payload.receipt_attached_at);
  assert.equal((await db.query("select count(*)::int as count from public.payments")).rows[0].count, 5);
  await db.exec(`
    grant usage on schema storage to authenticated;
    grant select, delete on storage.objects to authenticated;
    alter table storage.objects enable row level security;
    alter table public.payments enable row level security;
    create policy "fixture owner can see objects" on storage.objects for select to authenticated using (true);
    create policy "payment receipts customer cleanup" on storage.objects for delete to authenticated using (true);
  `);
  await db.exec(await readFile(new URL("../supabase/migrations/20261204201200_preserve_attached_payment_evidence.sql", import.meta.url), "utf8"));
  await db.exec("set role authenticated");
  await assert.rejects(db.query("select receipt_path from public.payments"), {code: "42501"});
  const remove = (path) => db.query("delete from storage.objects where name=$1 returning name", [path]);
  assert.equal((await remove(validPath)).rows.length, 0, "linked evidence survives lost ledger access");
  assert.equal((await remove(secondPath)).rows.length, 1, "the owner can still clean up an unlinked upload");
  console.log("Admin receipt attachment preserves the existing payment and keeps verification separate");
} finally {
  await db.close();
}
