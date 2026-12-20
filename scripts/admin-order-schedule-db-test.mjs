import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const db=new PGlite();const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
try{
await db.exec(`create role anon;create role authenticated;create schema auth;create schema private;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.actor',true),'')::uuid$$;
create table profiles(id uuid primary key,role text,driver_status text);
create function private.require_active_leadership(text) returns void language plpgsql security definer as $$begin if not exists(select 1 from public.profiles where id=auth.uid() and role in('admin','ceo') and driver_status is distinct from 'suspended') then raise exception 'Active Admin or CEO required';end if;end$$;
insert into profiles values('${id(1)}','admin',null),('${id(2)}','driver','approved'),('${id(3)}','admin','suspended'),('${id(4)}','ceo',null);
create table orders(id uuid primary key,status text,driver_id uuid,truck_id uuid,service_date date,payment_status text,price_etb numeric);
insert into orders values('${id(10)}','placed',null,null,'2026-11-24','unpaid',93450),('${id(11)}','accepted','${id(2)}',null,current_date,'paid',100),('${id(12)}','delivered',null,null,current_date,'paid',100);
`);
const file=(await readdir('supabase/migrations')).find(f=>f.endsWith('_admin_order_service_date.sql'));
if(file)await db.exec(await readFile('supabase/migrations/'+file,'utf8'));
assert.ok((await db.query("select to_regprocedure('public.admin_reschedule_order(uuid,date,date,text)') rpc")).rows[0].rpc,'Audited Admin service-date RPC must exist');
await db.exec(`create function public.order_payment_ready_for_dispatch(uuid) returns boolean language sql stable security definer set search_path='' as $$select exists(select 1 from public.orders where id=$1 and payment_status='paid')$$;revoke all on function public.order_payment_ready_for_dispatch(uuid) from public,anon,authenticated;`);
const fix=(await readdir('supabase/migrations')).find(f=>f.endsWith('_admin_schedule_eligibility_access.sql'));
if(fix)await db.exec(await readFile('supabase/migrations/'+fix,'utf8'));
assert.ok((await db.query("select to_regprocedure('public.admin_order_dispatch_ready(uuid)') rpc")).rows[0].rpc,'Active-leadership dispatch eligibility endpoint must exist');
await db.query("select set_config('test.actor',$1,false)",[id(1)]);await db.exec('set role authenticated');
await assert.rejects(db.query('select public.order_payment_ready_for_dispatch($1)',[id(10)]),/permission denied/);
assert.equal((await db.query('select public.admin_order_dispatch_ready($1) ready',[id(10)])).rows[0].ready,false);
assert.equal((await db.query('select public.admin_order_dispatch_ready($1) ready',[id(11)])).rows[0].ready,true);
for(const n of [null,2,3]){await db.query("select set_config('test.actor',$1,false)",[n?id(n):'']);await assert.rejects(db.query('select public.admin_order_dispatch_ready($1)',[id(10)]),/Admin|CEO/);}
await db.exec('reset role');
const actor=async n=>db.query("select set_config('test.actor',$1,false)",[n?id(n):'']);
const today=(await db.query("select (now() at time zone 'Africa/Addis_Ababa')::date::text d")).rows[0].d;
const call=(n=10,date=today,old='2026-11-24',reason='Customer confirmed the new service date')=>db.query('select admin_reschedule_order($1,$2,$3,$4) id',[id(n),date,old,reason]);
for(const n of [null,2,3]){await actor(n);await assert.rejects(call(),/Admin|CEO/);}
await actor(1);await assert.rejects(call(10,today,'2026-11-24','bad'),/reason/i);
await assert.rejects(call(10,'2026-01-01'),/past/i);await assert.rejects(call(10,null),/date/i);
await assert.rejects(call(10,today,'2026-11-25'),/changed|refresh/i);
await assert.rejects(call(11,today,today),/unassigned|placed/i);await assert.rejects(call(12,today,today),/unassigned|placed/i);
const audit=(await call()).rows[0].id;assert.ok(audit);
assert.equal((await call()).rows[0].id,audit,'Lost response retry returns the original audit');
const order=(await db.query('select service_date::text,payment_status,price_etb,status,driver_id,truck_id from orders where id=$1',[id(10)])).rows[0];
assert.deepEqual(order,{service_date:today,payment_status:'unpaid',price_etb:'93450',status:'placed',driver_id:null,truck_id:null});
const row=(await db.query('select * from admin_order_schedule_history')).rows[0];assert.equal(row.actor_id,id(1));assert.equal(row.reason,'Customer confirmed the new service date');
await assert.rejects(db.exec("update admin_order_schedule_history set reason='overwrite'"),/immutable/i);
await assert.rejects(db.exec('delete from admin_order_schedule_history'),/immutable/i);
await db.exec('set role authenticated');await actor(2);assert.equal((await db.query('select * from admin_order_schedule_history')).rows.length,0);
await actor(1);assert.equal((await db.query('select * from admin_order_schedule_history')).rows.length,1);
await assert.rejects(db.exec("insert into admin_order_schedule_history(order_id) values('"+id(10)+"')"),/permission/i);
await db.exec('reset role');await actor(4);await assert.rejects(call(10,today,'2026-11-24'),/changed|refresh/i);
await db.query("insert into orders values($1,'placed',null,null,null,'unpaid',100)",[id(13)]);await call(13,today,null);assert.equal((await db.query('select service_date::text d from orders where id=$1',[id(13)])).rows[0].d,today,'Admin can schedule a legacy order without an existing date');
console.log('Admin service-date authorization, stale-update/retry, audit privacy and unchanged dispatch/payment tests passed.');
}finally{await db.close();}
