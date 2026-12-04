import assert from "node:assert/strict";
import { id, installDispatchFleetFixture } from "./admin-dispatch-fleet-db-fixture.mjs";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const confirm = (request, key) => db.query("select (public.admin_confirm_partner_job_request($1, $2)).status", [id(request), id(key)]);
const assign = (truck, driver) => db.query("select public.admin_assign_fleet_driver($1,$2,'Fleet audit')", [id(truck), driver ? id(driver) : null]);
const status = (truck, value) => db.query("select public.admin_set_truck_operational_status($1,$2,'Fleet audit')", [id(truck), value]);

try {
  await installDispatchFleetFixture(db);
  await db.exec("set role anon");
  await assert.rejects(confirm(11, 12), {code: "42501"});
  await db.exec("set role authenticated");
  await db.query("select set_config('test.actor',$1,false)", [id(2)]);
  await assert.rejects(confirm(11, 12), {code: "42501"});
  await assert.rejects(assign(8, 4), {code: "42501"});
  await db.query("select set_config('test.actor',$1,false)", [id(1)]);
  for (const key of [12, 12, 13]) assert.equal((await confirm(11, key)).rows[0].status, "confirmed");
  await assert.rejects(confirm(99, 12), /belongs to another Partner job/);
  await assert.rejects(status(6, "inactive"), /active trip/);
  await assert.rejects(assign(6, 4), /active trip/);
  await assert.rejects(status(8, "assigned"), /Assign a driver/);
  await assign(8, 4);
  await assert.rejects(assign(9, 4), /already assigned/);
  await status(8, "inactive");
  await assert.rejects(assign(8, 4), /Available fleet vehicle not found/);
  await status(8, "available");
  await assign(8, 4);
  await db.exec("reset role");
  assert.deepEqual((await db.query("select status,truck_id,driver_id from orders")).rows, [
    {status: "accepted", truck_id: id(6), driver_id: id(3)},
  ]);
  assert.deepEqual((await db.query("select actor_id,action from partner_activity_log")).rows, [
    {actor_id: id(1), action: "partner_job_confirmed"},
  ]);
  assert.deepEqual((await db.query("select status,driver_id from trucks where id=$1", [id(8)])).rows, [
    {status: "assigned", driver_id: id(4)},
  ]);
  console.log("PASS Admin dispatch replay, canonical assignment, single audit and Fleet status/driver guards");
} finally {
  await db.close();
}
