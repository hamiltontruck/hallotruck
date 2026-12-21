import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { spawn, execFileSync } from "node:child_process";

const { API_URL: origin, ANON_KEY: anon, SERVICE_ROLE_KEY: service, DB_URL: db } = process.env;
assert.ok(origin && anon && service && db, "Missing runner-local Supabase bindings");
assert.match(origin, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/);

function sql(query) {
  return execFileSync("psql", [db, "-XqAt", "-v", "ON_ERROR_STOP=1", "-c", query], { encoding: "utf8" }).trim();
}

async function request(path, { token = anon, key = anon, method = "GET", body, raw = false } = {}) {
  const response = await fetch(origin + path, {
    method,
    headers: {
      apikey: key,
      Authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { "Content-Type": raw ? "application/pdf" : "application/json" }),
    },
    body: body === undefined || raw ? body : JSON.stringify(body),
  });
  const text = await response.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: response.status, data };
}

const rpc = (name, token, body = {}) => request(`/rest/v1/rpc/${name}`, { token, body, method: "POST" });
const uuid = value => {
  assert.match(value, /^[0-9a-f-]{36}$/i);
  return `'${value}'::uuid`;
};
function isOk(response, operation) {
  assert.ok(response.status >= 200 && response.status < 300,
    `${operation} failed with HTTP ${response.status} and code ${response.data?.code ?? "none"} message: ${response.data?.message ?? "none"}`);
  return response.data;
}
async function account(role, status) {
  const email = `qa-${role}-${randomUUID()}@example.test`;
  const password = `A!1-${randomUUID()}`;
  const user = isOk(await request("/auth/v1/admin/users", {
    method: "POST", token: service, key: service,
    body: { email, password, email_confirm: true, app_metadata: { role } },
  }), "create synthetic account");
  sql(`insert into public.profiles values (${uuid(user.id)},'${role}','Fixture ${role}','${status}')`);
  const signIn = isOk(await request("/auth/v1/token?grant_type=password", {
    method: "POST", body: { email, password },
  }), "password sign-in");
  return { id: user.id, token: signIn.access_token };
}
const admin = await account("admin", "active");
const driver = await account("driver", "approved");
const suspended = await account("admin", "suspended");
const bucket = "driver-commission-receipts";
const pdf = "%PDF-1.4\nSynthetic PR592 receipt\n%%EOF\n";
const upload = (actor, path) => request(`/storage/v1/object/${bucket}/${path}`, {
  token: actor.token, method: "POST", raw: true, body: pdf,
});
const sign = (actor, path) => request(`/storage/v1/object/sign/${bucket}/${path}`, {
  token: actor.token, method: "POST", body: { expiresIn: 60 },
});
const receiptFor = order => `${admin.id}/admin-driver-payment/${order}/${randomUUID()}.pdf`;
const order = () => {
  const id = randomUUID();
  sql(`insert into public.orders(id,driver_id,status,price_etb,delivered_at,payment_status)
      values (${uuid(id)},${uuid(driver.id)},'delivered',1000,now(),'held_escrow')`);
  return id;
};
const callFor = (id, payment, custody, method, reference, receipt) => ({
  p_order_id: id, p_driver_id: driver.id, p_payment_id: payment,
  p_custody: custody, p_amount_etb: 1000, p_method: method, p_transaction_id: reference,
  p_receipt_path: receipt, p_reason: "Synthetic verified evidence",
});
const confirm = (actor, body) => rpc("admin_confirm_driver_payment", actor.token, body);
const heldOrder = order();
const heldPayment = randomUUID();
sql(`insert into public.payments (id,order_id,provider,provider_ref,amount_etb,event)
  values (${uuid(heldPayment)},${uuid(heldOrder)},'telebirr','qa-customer',1000,'held_escrow')`);
const receipt = receiptFor(heldOrder);
isOk(await upload(admin, receipt), "private receipt upload");
assert.ok((await upload(driver, `${driver.id}/admin-driver-payment/${heldOrder}/${randomUUID()}.pdf`)).status >= 400);
assert.ok((await sign(driver, receipt)).status >= 400);
const signed = isOk(await sign(admin, receipt), "Admin signed receipt URL");
assert.match(signed.signedURL, /^\/object\/sign\//);
const downloaded = await fetch(origin + "/storage/v1" + signed.signedURL);
assert.equal(downloaded.status, 200);
assert.equal(await downloaded.text(), pdf);
sql(`update public.profiles set driver_status='suspended' where id=${uuid(admin.id)}`);
assert.ok((await sign(admin, receipt)).status >= 400, "Suspended uploader retained Admin receipt access");
sql(`update public.profiles set driver_status='active' where id=${uuid(admin.id)}`);


const held = callFor(heldOrder, heldPayment, "hallo", "telebirr", "qa-hallo", receipt);
for (const actor of [driver, suspended, { token: anon }]) {
  assert.ok((await confirm(actor, held)).status >= 400, "Unauthorized confirmation");
}
const ambiguousPayout = await confirm(admin, { ...held, p_method: "bank" });
assert.equal(ambiguousPayout.data.code, "22023", "An escrow payout must identify the issuing bank");
const reusedCollection = await confirm(admin, { ...held, p_transaction_id: "qa-customer" });
assert.equal(reusedCollection.data.code, "23505", "Incoming payment reference accepted as payout evidence");
sql(`insert into public.driver_payment_confirmation_events
(order_id, assigned_driver_id, payment_id,
confirmation_type, confirmed_amount_etb,
provider, provider_ref, actor_id)
values (${uuid(heldOrder)}, ${uuid(driver.id)},
${uuid(heldPayment)}, 'payment_confirmed',
1000, 'telebirr', 'qa-customer',
${uuid(driver.id)})`);

assert.equal(isOk(await confirm(admin, held), "escrow confirmation"), heldPayment);
assert.equal(isOk(await confirm(admin, held), "lost-response confirmation retry"), heldPayment);
assert.equal(sql(`select commission_etb || ':' || driver_net_etb from public.admin_driver_payment_confirmation_events where payment_id=${uuid(heldPayment)}`), "20.00:980.00");
assert.equal(sql(`select amount_etb from public.payments where id=${uuid(heldPayment)}`), "1000");

const directOrder = order();
const directReceipt = receiptFor(directOrder);
isOk(await upload(admin, directReceipt), "direct receipt");
const direct = callFor(directOrder, null, "driver", "awash_bank", "qa-direct", directReceipt);
const directIds = await Promise.all([confirm(admin, direct), confirm(admin, direct)]);
assert.equal(isOk(directIds[0], "first concurrent confirmation"), isOk(directIds[1], "concurrent retry"));
assert.equal(sql(`select count(*) from public.payments where order_id=${uuid(directOrder)}`), "1");
assert.equal(sql(`select count(*) from public.driver_commission_charges where order_id=${uuid(directOrder)}`), "1");

const duplicateOrder = order();
const duplicateReceipt = receiptFor(duplicateOrder);
isOk(await upload(admin, duplicateReceipt), "duplicate case receipt");
const duplicate = await confirm(admin, callFor(duplicateOrder, null, "driver", "telebirr", "QA-CUSTOMER", duplicateReceipt));
assert.equal(duplicate.data.code, "23505");
assert.equal(sql(`select count(*) from public.payments where order_id=${uuid(duplicateOrder)}`), "0");

for (const [legacyProvider, newProvider] of [["cbe", "cbe"], ["bank", "awash_bank"]]) {
  const historicalOrder = order();
  const reference = `qa-historical-${legacyProvider}`;
  sql(`insert into public.payments(order_id,provider,provider_ref,amount_etb,event)
      values (${uuid(historicalOrder)},'${legacyProvider}','${reference}',1000,'held_escrow')`);
  const retry = await confirm(admin, callFor(duplicateOrder, null, "driver", newProvider, reference, duplicateReceipt));
  assert.equal(retry.data.code, "23505", "Historical Bank reference was reused");
}

const cashOrder = order();
const cashPayment = randomUUID();
sql(`insert into public.payments (id,order_id,provider,amount_etb,event)
  values (${uuid(cashPayment)},${uuid(cashOrder)},'cash_to_driver',1000,'released');
  insert into public.driver_commission_charges(payment_id,driver_id,order_id,gross_etb,commission_etb,source)
  values (${uuid(cashPayment)},${uuid(driver.id)},${uuid(cashOrder)},1000,20,'cash_to_driver')`);
const cashReceipt = receiptFor(cashOrder);
isOk(await upload(admin, cashReceipt), "cash receipt");
isOk(await confirm(admin, callFor(cashOrder, cashPayment, "driver", "cash", "qa-cash-evidence", cashReceipt)), "cash confirmation without provider reference");
assert.equal(sql(`select original_provider_reference is null from public.admin_driver_payment_confirmation_events where payment_id=${uuid(cashPayment)}`), "t");

const walletDue = async () => Number(isOk(await rpc("my_driver_commission_summary", driver.token), "Driver wallet")[0].balance_etb);
assert.equal(await walletDue(), 40);
const driverSummary = isOk(await rpc("driver_financial_summary", driver.token, { p_driver_id: driver.id }), "Driver financial summary");
assert.equal(Number(driverSummary[0].commission_due_etb), 40);
isOk(await rpc("driver_report_payment_not_received", driver.token, {
  p_payment_id: heldPayment, p_reason: "Synthetic dispute",
}), "post-confirmation Driver dispute");
assert.equal(sql(`select payment_status from public.orders where id=${uuid(heldOrder)}`), "released");
assert.equal(await walletDue(), 40);
assert.equal(sql(`select count(*) from public.driver_trip_payment_results where order_id=${uuid(heldOrder)} and commission_etb=0`), "1");
assert.equal(sql(`select count(*) from public.driver_commission_audit where action='admin_settled_payment_disputed'
 and details->>'order_id'='${heldOrder}' and details->>'payment_status'='released' and (details->>'commission_etb')::numeric=0`), "1");


const reverse = (amount, type) => rpc("admin_reverse_payment", admin.token, {
  p_payment_id: heldPayment, p_amount_etb: amount, p_reason: "Synthetic customer refund",
  p_correction_type: type, p_request_key: randomUUID(),
});
isOk(await reverse(500, "partial_refund"), "partial refund");
assert.equal(Number(isOk(await rpc("driver_financial_summary", driver.token, { p_driver_id: driver.id }), "Wallet released gross")[0].gross_released_etb), 2500);
const finance = async () => isOk(await rpc("admin_finance_v3_report", admin.token), "Finance totals").summary;
assert.equal(Number((await finance()).commissionCredited), 10);
assert.equal(Number((await finance()).commissionPaid), 10);
assert.equal(await walletDue(), 40);
isOk(await reverse(500, "full_refund"), "remaining full refund");
assert.equal(Number(isOk(await rpc("driver_financial_summary", driver.token, { p_driver_id: driver.id }), "Wallet released gross")[0].gross_released_etb), 2000);
assert.equal(Number((await finance()).commissionCredited), 20);
assert.equal(Number((await finance()).commissionPaid), 0);
assert.equal(Number((await finance()).outstandingCommission), 40);
assert.equal(await walletDue(), 40);
assert.equal(sql(`select count(*) from public.driver_commission_withholding_credits where source_payment_id=${uuid(heldPayment)}`), "2");

const remove = path => request(`/storage/v1/object/${bucket}`, {
  token: admin.token, method: "DELETE", body: { prefixes: [path] },
});
sql(`update storage.objects set created_at=now()-interval '8 days'
 where bucket_id='driver-commission-receipts' and name like '%/admin-driver-payment/%'`);
await remove(receipt);
assert.equal((await sign(admin, receipt)).status, 200, "Linked receipt must survive cleanup");
isOk(await remove(duplicateReceipt), "expired unlinked receipt cleanup");
assert.ok((await sign(admin, duplicateReceipt)).status >= 400, "Expired orphan still accessible");

const existingOrder = order();
const existingPayment = randomUUID();
sql(`insert into public.payments(id,order_id,provider,provider_ref,amount_etb,event,raw_payload)
  values (${uuid(existingPayment)},${uuid(existingOrder)},'cbe','qa-existing-cbe',1000,'released','{"source":"driver_collection"}');
  insert into public.driver_commission_charges(payment_id,driver_id,order_id,gross_etb,commission_etb,source)
  values (${uuid(existingPayment)},${uuid(driver.id)},${uuid(existingOrder)},1000,20,'driver_collection')`);
const existingReceipt = receiptFor(existingOrder);
isOk(await upload(admin, existingReceipt), "existing Bank evidence upload");
const unrelatedEvidence = await confirm(admin, callFor(existingOrder, existingPayment, "driver", "cbe", "qa-other", existingReceipt));
assert.ok(unrelatedEvidence.status >= 400, "Unrelated Bank reference attached to an existing payment");
const existing = callFor(existingOrder, existingPayment, "driver", "cbe", "qa-existing-cbe", existingReceipt);
sql(`update private.payment_reference_registry set legacy_conflict=true where canonical_payment_id=${uuid(existingPayment)}`);
assert.equal((await confirm(admin, existing)).data.code, "23505", "Conflicting historical Bank payment was confirmed");
sql(`update private.payment_reference_registry set legacy_conflict=false where canonical_payment_id=${uuid(existingPayment)}`);
const overlapOrder = order();
const overlapPayment = randomUUID();
sql(`begin;
  alter table public.payments disable trigger payments_bank_alias_guard;
  insert into public.payments(id,order_id,provider,provider_ref,amount_etb,event)
    values (${uuid(overlapPayment)},${uuid(overlapOrder)},'bank','qa-existing-cbe',1000,'held_escrow');
  alter table public.payments enable trigger payments_bank_alias_guard;
  commit`);
assert.equal((await confirm(admin, existing)).data.code, "23505", "Existing CBE payment overlaps with a legacy Bank payment");
sql(`delete from private.payment_reference_registry where canonical_payment_id=${uuid(overlapPayment)};
  delete from public.payments where id=${uuid(overlapPayment)}`);
assert.equal(isOk(await confirm(admin, existing), "canonical existing Bank reference"), existingPayment);


const audit = await request("/rest/v1/admin_driver_payment_confirmation_events?select=payment_id,actor_id,confirmed_at", { token: admin.token });
assert.equal(isOk(audit, "Admin audit read").length, 4);
assert.deepEqual(isOk(await request("/rest/v1/admin_driver_payment_confirmation_events?select=payment_id", { token: driver.token }), "Driver RLS read"), []);

// Hold an actual payment writer's order lock, then observe the competing RPC wait.
async function waitFor(query, operation) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (sql(query) === "t") return;
    await new Promise(resolve => setTimeout(resolve, 30));
  }
  throw new Error(operation + " was not observed");
}
function holdPaymentTransaction(query) {
  const claims = JSON.stringify({ sub: admin.id, role: "authenticated", app_metadata: { role: "admin" } });
  const transaction = "begin; select set_config('request.jwt.claims', '" + claims + "', true);" + query;
  const child = spawn("psql", [db, "-Xq", "-v", "ON_ERROR_STOP=1", "-c", transaction,
    "-c", "select pg_sleep(5)", "-c", "commit"], {
    env: { ...process.env, PGAPPNAME: "pr592_lock_holder" }, stdio: ["ignore", "ignore", "pipe"],
  });
  return new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", code => code === 0 ? resolve() : reject(new Error("Synthetic payment writer failed")));
  });
}
const mixedOrder = order();
const mixedPayment = randomUUID();
sql(`insert into public.payments (id,order_id,provider,provider_ref,amount_etb,event)
  values (${uuid(mixedPayment)},${uuid(mixedOrder)},'telebirr','qa-mixed-source',1000,'held_escrow')`);
const mixedReceipt = receiptFor(mixedOrder);
isOk(await upload(admin, mixedReceipt), "mixed-operation receipt");
const mixed = callFor(mixedOrder, mixedPayment, "hallo", "telebirr", "qa-mixed-evidence", mixedReceipt);
const recorded = holdPaymentTransaction(`select public.admin_record_payment(${uuid(mixedOrder)},'telebirr','qa-mixed-source',1000,'held_escrow')`);
const holderSleeping = "select exists(select 1 from pg_stat_activity where application_name='pr592_lock_holder' and query like '%pg_sleep%')";
const paymentBlocked = "select exists(select 1 from pg_stat_activity where cardinality(pg_blocking_pids(pid))>0)";
await waitFor(holderSleeping, "record-payment transaction");
const confirming = confirm(admin, mixed);
await waitFor(paymentBlocked, "confirmation waiting for recording");
await recorded;
assert.equal(isOk(await confirming, "confirmation after recording"), mixedPayment);

const confirmingAgain = holdPaymentTransaction(`select public.admin_confirm_driver_payment(
  ${uuid(mixedOrder)}, ${uuid(driver.id)}, ${uuid(mixedPayment)}, 'hallo', 1000, 'telebirr',
  'qa-mixed-evidence', '${mixedReceipt}', 'Synthetic verified evidence')`);
await waitFor(holderSleeping, "confirmation retry transaction");
const reversing = rpc("admin_reverse_payment", admin.token, {
  p_payment_id: mixedPayment, p_amount_etb: 100, p_reason: "Synthetic mixed-operation refund",
  p_correction_type: "partial_refund", p_request_key: randomUUID(),
});
await waitFor(paymentBlocked, "correction waiting for confirmation");
await confirmingAgain;
isOk(await reversing, "correction after confirmation");
assert.equal(sql(`select count(*) from public.admin_driver_payment_confirmation_events where payment_id=${uuid(mixedPayment)}`), "1");
assert.equal(sql(`select count(*) from public.driver_commission_withholding_credits where source_payment_id=${uuid(mixedPayment)}`), "1");

console.log("PASS mixed recording, confirmation and correction locks");
console.log("PASS local Supabase Auth, receipt access, duplicate and concurrent confirmations, dispute, refund credits, wallet and audit");

const reviewOrder = order();
const reviewPayment = randomUUID();
sql(`insert into public.payments(id,order_id,provider,provider_ref,amount_etb,event,receipt_path)
  values (${uuid(reviewPayment)},${uuid(reviewOrder)},'cbe','qa-review-source',1000,'initiated','synthetic-customer-evidence')`);
const reviewReceipt = receiptFor(reviewOrder);
isOk(await upload(admin, reviewReceipt), "review and confirmation receipt");
const reviewing = holdPaymentTransaction(`select public.admin_review_customer_payment(${uuid(reviewPayment)}, true)`);
await waitFor(holderSleeping, "payment review transaction");
const afterReview = confirm(admin, callFor(reviewOrder, reviewPayment, "hallo", "cbe", "qa-reviewed-payout", reviewReceipt));
await waitFor(paymentBlocked, "confirmation waiting for verification");
await reviewing;
assert.equal(isOk(await afterReview, "confirmation after verification"), reviewPayment);
console.log("PASS concurrent customer payment review and driver payment confirmation");


const fractionalOrder = order();
const fractionalPayment = randomUUID();
sql(`update public.orders set price_etb=100 where id=${uuid(fractionalOrder)};
  insert into public.payments(id,order_id,provider,provider_ref,amount_etb,event)
  values (${uuid(fractionalPayment)},${uuid(fractionalOrder)},'telebirr','qa-fractional-source',100,'held_escrow')`);
const fractionalReceipt = receiptFor(fractionalOrder);
isOk(await upload(admin, fractionalReceipt), "fractional refund receipt");
isOk(await confirm(admin, { ...callFor(fractionalOrder, fractionalPayment, "hallo", "telebirr", "qa-fractional-payout", fractionalReceipt), p_amount_etb: 100 }), "fractional escrow");
for (let attempt = 0; attempt < 2; attempt++) {
  isOk(await rpc("admin_reverse_payment", admin.token, {
    p_payment_id: fractionalPayment, p_amount_etb: 0.24, p_reason: "Synthetic fractional refund",
    p_correction_type: "partial_refund", p_request_key: randomUUID(),
  }), "fractional refund");
}
assert.equal(sql(`select sum(amount_etb) from public.driver_commission_withholding_credits where source_payment_id=${uuid(fractionalPayment)}`), "0.01");
assert.equal(sql(`select count(*) from public.driver_commission_audit where action='commission_reversed'
 and details->>'source_payment_id'='${fractionalPayment}' and (details->>'amount_etb')::numeric=0.01`), "1");

const mobileOrder = order();
const mobilePayment = randomUUID();
sql(`insert into public.payments(id,order_id,provider,provider_ref,amount_etb,event)
  values (${uuid(mobilePayment)},${uuid(mobileOrder)},'telebirr','qa-mobile-source',1000,'held_escrow')`);
const mobileReceipt = receiptFor(mobileOrder);
isOk(await upload(admin, mobileReceipt), "mobile payout race receipt");
const incomingOrder = order();
const mobilePayout = holdPaymentTransaction(`select public.admin_confirm_driver_payment(
  ${uuid(mobileOrder)}, ${uuid(driver.id)}, ${uuid(mobilePayment)}, 'hallo', 1000, 'mpesa',
  'qa-mobile-race', '${mobileReceipt}', 'Synthetic verified evidence')`);
await waitFor(holderSleeping, "mobile payout transaction");
const incoming = rpc("admin_record_payment", admin.token, {
  p_order_id: incomingOrder, p_provider: "mpesa", p_provider_ref: "qa-mobile-race", p_amount_etb: 1000, p_event: "held_escrow",
});
await waitFor(paymentBlocked, "incoming mobile payment waiting for its reference");
await mobilePayout;
assert.equal((await incoming).data.code, "23505", "Incoming mobile payment duplicated a committed payout");
assert.equal(sql(`select count(*) from public.payments where order_id=${uuid(incomingOrder)}`), "0");
console.log("PASS cumulative fractional refunds, Wallet net released amount and cross-flow mobile reference serialization");

const deliveryArgs593 = { p_page: 1, p_page_size: 100 };

const deliveryReport593 = isOk(
  await rpc("admin_delivery_reconciliation_report",
    admin.token, deliveryArgs593),
  "Admin delivery evidence report"
);

assert.ok(Array.isArray(deliveryReport593.rows));

for (const actor of [driver, suspended]) {
  const denied = await rpc(
    "admin_delivery_reconciliation_report",
    actor.token, deliveryArgs593
  );
  assert.ok(denied.status >= 400 && denied.status < 500,
    "Unauthorized delivery report access");
}

console.log("PASS PR 593 authenticated delivery report access");

const evidenceOrder593 = order();

sql(`insert into public.admin_delivery_completions
(order_id, request_id, actor_id, actor_name,
 recipient_name, reason, photo_path, signature_path,
 original_driver_id, original_truck_id)
values (
 ${uuid(evidenceOrder593)}, gen_random_uuid(),
 ${uuid(admin.id)}, 'Fixture Admin',
 'QA Recipient', 'Existing delivery evidence QA',
 'qa/delivery-photo.jpg',
 'qa/delivery-signature.png',
 ${uuid(driver.id)}, gen_random_uuid()
)`);

const evidenceReport593 = isOk(
  await rpc("admin_delivery_reconciliation_report",
    admin.token, deliveryArgs593),
  "Existing Admin delivery evidence"
);

const evidenceRow593 = evidenceReport593.rows.find(
  row => row.id === evidenceOrder593
);

assert.ok(evidenceRow593);
assert.equal(evidenceRow593.hasProof, true);
assert.equal(evidenceRow593.missingProof, false);
assert.equal(evidenceRow593.missingTripPaymentResult, true);

console.log("PASS PR 593 authenticated existing delivery evidence");


// Apply the prospective policy only after all legacy settlement scenarios pass.
// The harness asserts a loopback-only Supabase endpoint before any writes.
sql(readFileSync(new URL("../supabase/migrations/20261220224503_admin_full_payout_deposit_commission.sql", import.meta.url), "utf8"));
const fullDriver = await account("driver", "approved");
const fullOrder = randomUUID();
const fullPayment = randomUUID();
sql(`insert into public.orders(id,driver_id,status,price_etb,delivered_at,payment_status,selected_payment_method)
  values(${uuid(fullOrder)},${uuid(fullDriver.id)},'delivered',93450,now(),'held_escrow','bank_telebirr');
  insert into public.driver_commission_deposits values(${uuid(fullDriver.id)},47668,'active');
  insert into public.payments(id,order_id,provider,provider_ref,amount_etb,event)
  values(${uuid(fullPayment)},${uuid(fullOrder)},'cbe','qa-full-customer-http',93450,'held_escrow');`);
const fullReceipt = receiptFor(fullOrder);
isOk(await upload(admin,fullReceipt), "full gross private payout receipt");
const fullArgs = {...callFor(fullOrder,fullPayment,"hallo","cbe","qa-full-payout-http",fullReceipt),
  p_driver_id:fullDriver.id,p_amount_etb:93450};
for (const actor of [fullDriver,suspended]) {
  assert.ok((await confirm(actor,fullArgs)).status>=400,"Unauthorized full payout accepted");
}
assert.ok((await rpc("admin_confirm_driver_payment",anon,fullArgs)).status>=400);
for (const response of await Promise.all([confirm(admin,fullArgs),confirm(admin,fullArgs)])) {
  assert.equal(isOk(response,"concurrent full gross confirmation"),fullPayment);
}
let fullRead;
for (let attempt=0;attempt<50;attempt++) {
  fullRead = await request("/rest/v1/driver_full_payout_settlements?select=*",{token:fullDriver.token});
  if(fullRead.status===200) break;
  await new Promise(resolve=>setTimeout(resolve,100));
}
const fullRows = isOk(fullRead,"Driver full payout RLS read");
assert.equal(fullRows.length,1);
for (const [key,value] of Object.entries({payout_etb:93450,commission_etb:1869,driver_net_etb:91581,
  deposit_consumed_etb:1869,deposit_after_etb:45799,commission_due_after_etb:0})) {
  assert.equal(Number(fullRows[0][key]),value,key);
}
assert.deepEqual(isOk(await request("/rest/v1/driver_full_payout_settlements?select=payment_id",{token:driver.token}),"Unrelated Driver RLS"),[]);
assert.ok((await request("/rest/v1/driver_full_payout_settlements?select=payment_id")).status>=400);
assert.ok((await request("/rest/v1/driver_full_payout_settlements",{token:fullDriver.token,method:"POST",body:fullRows[0]})).status>=400);
assert.equal(sql(`select count(*) from public.driver_commission_charges where payment_id=${uuid(fullPayment)}`),"1");
assert.equal(sql(`select count(*) from public.driver_commission_payments where withholding_payment_id=${uuid(fullPayment)}`),"0");
const fullSummary = isOk(await rpc("driver_financial_summary",fullDriver.token,{p_driver_id:fullDriver.id}),"Driver full payout wallet")[0];
assert.equal(Number(fullSummary.available_deposit_etb),45799);
assert.equal(Number(fullSummary.commission_charged_etb),1869);
assert.equal(Number(fullSummary.gross_released_etb),93450);
console.log("PASS authenticated local Supabase full gross payout, concurrent exact-once deposit charge, real receipt upload and Driver/Admin access control");

// Driver-owned bank collection is separate from the unchanged HALLO/Admin workflow.
const adminBeforeDirect = sql(`select string_agg(md5(prosrc),',' order by proname) from pg_proc where proname in
  ('admin_confirm_driver_payment','admin_review_customer_payment','admin_release_confirmed_driver_payment')`);
sql(readFileSync(new URL('../supabase/migrations/20261221175048_driver_direct_bank_collection.sql',import.meta.url),'utf8'));
assert.equal(sql(`select string_agg(md5(prosrc),',' order by proname) from pg_proc where proname in
  ('admin_confirm_driver_payment','admin_review_customer_payment','admin_release_confirmed_driver_payment')`),adminBeforeDirect);
sql(`alter table public.driver_trip_payment_results add column if not exists payment_id uuid references public.payments(id),
  add column if not exists collected_at timestamptz,add column if not exists commission_due_after_etb numeric;`);
const bankDriver = await account('driver','approved');
const driverBankOrder = randomUUID();
const driverBankDuplicateOrder = randomUUID();
const platformBankOrder = randomUUID();
sql(`insert into public.driver_commission_deposits values(${uuid(bankDriver.id)},1000,'active');
  insert into public.orders(id,driver_id,status,price_etb,delivered_at,payment_status,selected_payment_method)
  values(${uuid(driverBankOrder)},${uuid(bankDriver.id)},'delivered',25100,now(),'unpaid','bank_telebirr'),
  (${uuid(driverBankDuplicateOrder)},${uuid(bankDriver.id)},'delivered',25100,now(),'unpaid','bank_telebirr'),
  (${uuid(platformBankOrder)},${uuid(bankDriver.id)},'delivered',25100,now(),'held_escrow','bank_telebirr');
  insert into public.payments(order_id,provider,provider_ref,amount_etb,event)
  values(${uuid(platformBankOrder)},'cbe','qa-driver-protected-platform',25100,'held_escrow');`);
const driverBankArgs = {p_order_id:driverBankOrder,p_provider:'cbe',p_reference:'qa-direct-driver-reference',p_amount_etb:25100,p_note:null};
for (const actor of [admin,driver,suspended]) assert.ok((await rpc('driver_confirm_direct_bank_payment',actor.token,driverBankArgs)).status>=400);
assert.ok((await rpc('driver_confirm_direct_bank_payment',anon,driverBankArgs)).status>=400);
assert.ok((await rpc('driver_confirm_direct_bank_payment',bankDriver.token,{...driverBankArgs,p_amount_etb:25099})).status>=400);
const driverBankResults = await Promise.all([rpc('driver_confirm_direct_bank_payment',bankDriver.token,driverBankArgs),rpc('driver_confirm_direct_bank_payment',bankDriver.token,driverBankArgs)]);
assert.equal(isOk(driverBankResults[0],'Driver direct Bank collection'),isOk(driverBankResults[1],'Driver idempotent direct Bank retry'));
assert.equal(sql(`select count(*) from public.driver_commission_charges where order_id=${uuid(driverBankOrder)}`),'1');
assert.equal(sql(`select amount_collected||':'||commission_etb||':'||driver_net_etb||':'||deposit_consumed_etb from public.driver_trip_payment_results
  where order_id=${uuid(driverBankOrder)} and result_type='bank_telebirr'`),'25100:502.00:24598.00:502.00');
assert.equal(sql(`select raw_payload->>'collection_custody' from public.payments where order_id=${uuid(driverBankOrder)}`),'driver');
const bankDriverSummary = isOk(await rpc('driver_financial_summary',bankDriver.token,{p_driver_id:bankDriver.id}),'Driver collection wallet')[0];
assert.equal(Number(bankDriverSummary.available_deposit_etb),498);
assert.ok((await rpc('driver_confirm_direct_bank_payment',bankDriver.token,{...driverBankArgs,p_order_id:driverBankDuplicateOrder})).status>=400,'Duplicate bank reference accepted');
assert.equal(sql(`select count(*) from public.payments where order_id=${uuid(driverBankDuplicateOrder)}`),'0');
assert.ok((await rpc('driver_confirm_direct_bank_payment',bankDriver.token,{...driverBankArgs,p_order_id:platformBankOrder,p_reference:'another-driver-reference'})).status>=400,'HALLO platform receipt converted to a direct driver collection');
assert.equal(sql(`select event from public.payments where order_id=${uuid(platformBankOrder)}`),'held_escrow');
console.log('PASS authenticated direct Driver Bank collection: exact single deposit charge, duplicate reference rejection, ownership, lost-response retry and unchanged HALLO/Admin escrow workflow');

const historicalDriverOrder = randomUUID();
sql(`insert into public.orders(id,driver_id,status,price_etb,delivered_at,payment_status,selected_payment_method)
 values(${uuid(historicalDriverOrder)},${uuid(bankDriver.id)},'delivered',25100,now(),'unpaid','bank_telebirr');
 insert into public.driver_trip_payment_results(order_id,assigned_driver_id,actor_id,result_type,amount_collected,payment_method,completed_at)
 values(${uuid(historicalDriverOrder)},${uuid(driver.id)},${uuid(driver.id)},'payment_not_received',0,'bank_telebirr',now())`);
assert.ok((await rpc('driver_confirm_direct_bank_payment',bankDriver.token,{...driverBankArgs,p_order_id:historicalDriverOrder,p_reference:'qa-historical-driver'})).status>=400);
assert.equal(sql(`select count(*) from public.payments where order_id=${uuid(historicalDriverOrder)}`),'0');
console.log('PASS historical Driver reassignment cannot redirect another Driver collection');
