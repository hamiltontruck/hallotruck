import { readFile } from "node:fs/promises";

export const id = (n) => "00000000-0000-0000-0000-" + String(n).padStart(12, "0");

export async function installDispatchFleetFixture(db) {
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create schema private;
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('test.actor',true),'')::uuid $$;
    create table profiles(id uuid primary key, role text, driver_status text);
    create type order_status as enum ('placed','accepted','in_transit','delivered');
    create table orders(id uuid primary key, tracking_id text, status order_status,
      driver_id uuid, truck_id uuid, vehicle_type text, cargo_weight_tons numeric,
      accepted_at timestamptz, delivered_at timestamptz);
    create table trucks(id uuid primary key, partner_id uuid, driver_id uuid,
      status text, vehicle_type text, capacity_tons numeric, updated_at timestamptz);
    create table partner_organizations(id uuid primary key, status text);
    create table partner_fleet_vehicles(id uuid primary key, partner_id uuid,
      truck_id uuid, assigned_driver_id uuid, status text);
    create table partner_job_requests(id uuid primary key, order_id uuid, partner_id uuid,
      selected_truck_id uuid, selected_partner_vehicle_id uuid, selected_driver_id uuid,
      status text, confirmation_request_key uuid unique, confirmed_by uuid,
      confirmed_at timestamptz, updated_at timestamptz);
    create table partner_activity_log(partner_id uuid,actor_id uuid,action text,
      entity_type text,entity_id text,metadata jsonb);
    create function truck_type_can_fulfill(text,text) returns boolean language sql as $$ select $1=$2 $$;
    create function dispatch_documents_valid(uuid,uuid) returns boolean language sql as $$ select true $$;
    insert into profiles values ('${id(1)}','admin','approved'), ('${id(2)}','admin','suspended'),
      ('${id(3)}','driver','approved'), ('${id(4)}','driver','approved');
    insert into orders values ('${id(5)}','QA-TEST','placed',null,null,'truck',2,null,null);
    insert into trucks values ('${id(6)}','${id(7)}','${id(3)}','available','truck',3,null),
      ('${id(8)}',null,null,'available','truck',3,null), ('${id(9)}',null,null,'available','truck',3,null);
    insert into partner_organizations values ('${id(7)}','active');
    insert into partner_fleet_vehicles values ('${id(10)}','${id(7)}','${id(6)}','${id(3)}','available');
    insert into partner_job_requests(id,order_id,partner_id,selected_truck_id,selected_partner_vehicle_id,selected_driver_id,status)
      values ('${id(11)}','${id(5)}','${id(7)}','${id(6)}','${id(10)}','${id(3)}','accepted');
  `);
  const auth = await readFile("supabase/migrations/20260829173000_harden_suspended_leadership_authorization.sql", "utf8");
  await db.exec(auth.slice(auth.indexOf("create or replace function private.is_admin_or_ceo()"), auth.indexOf("revoke all on function private.require_active_leadership")));
  for (const migration of ["20261204201000_admin_partner_confirmation_replay.sql","20261204201100_admin_fleet_transition_serialization.sql"]) {
    await db.exec(await readFile("supabase/migrations/" + migration, "utf8"));
  }
}
