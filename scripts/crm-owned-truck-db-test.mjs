import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
const db = new PGlite();
try {
  await db.exec(`
    create schema private;
    create function private.require_active_leadership(text) returns void language plpgsql as $$begin
      if current_setting('test.leadership', true) is distinct from 'yes' then raise exception 'Leadership required'; end if;
    end$$;
    create table profiles(id uuid, driver_code text, full_name text, phone text, email text, driver_status text, rating_avg numeric, created_at timestamptz, role text);
    create table trucks(id uuid, driver_id uuid, created_by uuid, plate_number text, vehicle_type text, model text, status text, updated_at timestamptz);
    create table driver_verification_files(driver_id uuid, truck_id uuid, document_key text, status text, expiry_date date);
    create table orders(driver_id uuid, created_at timestamptz);
    insert into profiles(id,driver_code,role,driver_status) values
      ('00000000-0000-4000-8000-000000000001','OWNER','driver','approved'),
      ('00000000-0000-4000-8000-000000000002','ASSIGNED','driver','approved'),
      ('00000000-0000-4000-8000-000000000003','EMPTY','driver','pending');
    insert into trucks values
      ('10000000-0000-4000-8000-000000000001',null,'00000000-0000-4000-8000-000000000001','OWNED','Truck 22 Ton','Model','available',now()),
      ('10000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000002',null,'ASSIGNED','Trailer','Model','busy',now()-interval '1 day'),
      ('10000000-0000-4000-8000-000000000003',null,'00000000-0000-4000-8000-000000000002','NEWER-OWNED','Trailer','Model','available',now());
    insert into driver_verification_files values
      ('00000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','vehicle_registration','verified',null);
  `);
  const migration = readdirSync('supabase/migrations').find(name => name.endsWith('_crm_owned_truck_plate.sql'));
  await db.exec(readFileSync(`supabase/migrations/${migration}`, 'utf8'));
  await assert.rejects(db.query('select admin_driver_registry_report()'), /Leadership required/);
  await db.exec("set test.leadership = 'yes'");
  const report = (await db.query('select admin_driver_registry_report() as report')).rows[0].report;
  const byCode = Object.fromEntries(report.drivers.map(driver => [driver.driverCode, driver]));
  assert.equal(byCode.OWNER.plateNumber, 'OWNED');
  assert.equal(byCode.OWNER.vehicleType, 'Truck 22 Ton');
  assert.equal(byCode.OWNER.requiredDocumentsSubmitted, 1);
  assert.equal(byCode.OWNER.requiredDocumentsVerified, 1);
  assert.equal(byCode.ASSIGNED.plateNumber, 'ASSIGNED');
  assert.equal(byCode.EMPTY.plateNumber, null);
  assert.equal(report.totalDrivers, 3);
  console.log('PASS CRM report: released owned plate, vehicle documents, assigned-truck priority, missing vehicle, leadership guard');
} finally {
  await db.close();
}
