import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const db=new PGlite();
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
try{
await db.exec(`create role anon;create role authenticated;create role service_role;create schema private;
create type public.order_status as enum ('placed','accepted','in_transit','delivered','cancelled');
create table orders(id uuid primary key,status public.order_status default 'placed',selected_payment_method text,price_etb numeric,driver_id uuid,truck_id uuid,payment_status text default 'unpaid');
create table payments(order_id uuid,provider text,amount_etb numeric,event text);
create table partner_orders(canonical_order_id uuid);
create function private.legacy_refund_restoration_total(uuid) returns numeric language sql as $$select 0::numeric$$;
`);
// Load deployed definitions, then the actual policy migration under test.
const baseline=await readFile('supabase/migrations/20260902065000_legacy_over_refund_restoration.sql','utf8');
await db.exec(baseline.slice(baseline.indexOf('create or replace function public.order_payment_ready_for_dispatch'),baseline.indexOf('-- Keep the existing API surface.')));
const trigger=await readFile('supabase/migrations/20260828200000_align_dispatch_with_selected_payment_method.sql','utf8');
await db.exec(trigger.slice(trigger.indexOf('create or replace function public.enforce_verified_payment_before_dispatch'),trigger.indexOf('notify pgrst')));
await db.exec('create trigger dispatch_guard before insert or update on orders for each row execute function public.enforce_verified_payment_before_dispatch()');
await db.exec(await readFile('supabase/migrations/20261212183925_customer_flexible_payment_dispatch.sql','utf8'));
for(const [n,method] of [[1,'cash'],[2,'bank_telebirr'],[3,'bank_telebirr'],[4,null],[5,'unknown'],[6,'bank_telebirr']])await db.query('insert into orders(id,selected_payment_method,price_etb) values($1,$2,100)',[id(n),method]);
await db.query('insert into partner_orders values($1)',[id(6)]);
await db.query("insert into payments values($1,'cash',100,'held_escrow')",[id(3)]);
const ready=async n=>(await db.query('select order_payment_ready_for_dispatch($1) ready',[id(n)])).rows[0].ready;
for(const n of [1,2,3]){assert.equal(await ready(n),true);await db.query("update orders set driver_id=$2,status='accepted' where id=$1",[id(n),id(50)]);}
for(const n of [4,5,6]){assert.equal(await ready(n),false);await assert.rejects(db.query("update orders set driver_id=$2,status='accepted' where id=$1",[id(n),id(50)]));}
assert.equal(await ready(99),false);
await db.query("insert into payments values($1,'telebirr',100,'initiated')",[id(6)]);assert.equal(await ready(6),false,'Partner initiated payment is not verified');
await db.query("update payments set event='held_escrow' where order_id=$1",[id(6)]);assert.equal(await ready(6),true,'Partner verified prepayment stays supported');
await db.query("update orders set status='accepted',driver_id=$2 where id=$1",[id(6),id(50)]);
await db.query("insert into orders(id,selected_payment_method,price_etb,status,driver_id) values($1,'bank_telebirr',100,'accepted',$2)",[id(7),id(50)]);
assert.equal((await db.query("select count(*)::int n from orders where payment_status<>'unpaid'")).rows[0].n,0,'Dispatch never marks customer paid');
assert.equal((await db.query('select count(*)::int n from payments')).rows[0].n,2,'Dispatch never creates payments');
for(const role of ['anon','authenticated']){await db.exec('set role '+role);await assert.rejects(db.query('select order_payment_ready_for_dispatch($1)',[id(2)]),/permission denied/);await db.exec('reset role');}
console.log('PASS Cash/Bank/Telebirr unpaid dispatch; insert/update; strict Partner prepayment; invalid methods; unchanged ledger; private execute boundary');
}finally{await db.close();}
