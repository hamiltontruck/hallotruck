import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const db=new PGlite();
try{
await db.exec(`create role anon;create role authenticated;create schema private;create function private.require_active_leadership(text) returns void language plpgsql as $$begin if current_setting('test.role',true) not in ('admin','ceo') or current_setting('test.role',true) is null then raise exception 'Active leadership required';end if;end$$;
create table profiles(id uuid primary key,full_name text,phone text,driver_status text default 'approved');
create table trucks(id uuid primary key,plate_number text,gps_provider text,created_at timestamptz default now(),capacity_tons numeric,status text default 'available');
create table orders(id uuid primary key,tracking_id text,customer_name text,customer_phone text,pickup_address text,dropoff_address text,cargo_description text,vehicle_type text,price_etb numeric,status text,payment_status text,driver_id uuid,truck_id uuid,service_date date,accepted_at timestamptz,delivered_at timestamptz,cancellation_reason text,cancellation_source text,cancelled_at timestamptz,created_at timestamptz);
insert into profiles(id,full_name,phone) select md5('d'||n)::uuid,'Driver '||n,'09'||n from generate_series(1,1201)n;
insert into trucks(id,plate_number,gps_provider) select md5('t'||n)::uuid,'PLATE-'||n,null from generate_series(1,1201)n;
insert into orders(id,tracking_id,status,driver_id,truck_id,pickup_address,dropoff_address,accepted_at,created_at) select md5('o'||n)::uuid,'HT-'||n,case when n%2=0 then 'accepted' else 'in_transit' end,md5('d'||n)::uuid,md5('t'||n)::uuid,'Adama','Jijiga',now()-n*interval '1 minute',now()-n*interval '1 minute' from generate_series(1,1201)n;
insert into orders(id,tracking_id,status,created_at) values(md5('done')::uuid,'DELIVERED','delivered',now());set test.role='admin';`);
const migration=readdirSync('supabase/migrations').find(n=>n.endsWith('_admin_live_trip_search.sql'));
await db.exec(readFileSync('supabase/migrations/'+migration,'utf8'));
const fetchPage=async(page=1,search=null,status='all',selected=null)=>(await db.query('select public.admin_live_trips_page($1,$2,$3,$4) as report',[page,search,status,selected])).rows[0].report;
const report=await fetchPage();assert.equal(report.totalActive,1201);assert.equal(report.total,1201);assert.equal(report.rows.length,50);assert.equal(report.totalPages,25);assert.equal(report.selected,null);
const allIds=[];for(let page=1;page<=25;page++){const chunk=await fetchPage(page);assert(chunk.rows.length<=50);allIds.push(...chunk.rows.map(row=>row.id))}assert.equal(new Set(allIds).size,1201);
const last=await fetchPage(25);assert.equal(last.rows.length,1);assert.equal(last.rows[0].tracking_id,'HT-1201');
for(const search of ['HT-1201','PLATE1201','Driver 1201','091201']){const r=await fetchPage(1,search);assert.equal(r.rows.length,1,search);assert.equal(r.rows[0].tracking_id,'HT-1201')}
const id=(await db.query("select md5('o1201')::uuid id")).rows[0].id;const pinned=await fetchPage(1,'HT-1','accepted',id);assert.equal(pinned.selected.id,id);assert.equal(pinned.selected.driver_name,'Driver 1201');assert.equal(pinned.selected.plate_number,'PLATE-1201');
assert.equal((await fetchPage(1,'%')).rows.length,0);assert.equal((await fetchPage(9999)).page,25);assert.equal((await fetchPage(1,null,'accepted')).total,600);
await db.query("update orders set status='delivered' where id=$1",[id]);assert.equal((await fetchPage(1,null,'all',id)).selected,null);
await db.exec("set test.role='driver'");await assert.rejects(fetchPage(),/leadership/);await db.exec("set test.role='ceo'");assert.equal((await fetchPage()).totalActive,1200);
assert.equal((await db.query("select has_function_privilege('anon','public.admin_live_trips_page(integer,text,text,uuid)','execute') allowed")).rows[0].allowed,false);
console.log('PASS 1,201 active trips: bounded pages, exact counts, tail search by trip/plate/driver/phone, literal search, pinned selection outside filters, completed selection and leadership authorization');
}finally{await db.close()}
