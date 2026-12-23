import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  driverDepositConsumedEtb,
  formatWalletEtb,
  normalizeDriverCommissionSummary,
  normalizeDriverFinancialSummary,
  normalizeDriverWalletTrips,
  mergeDriverWalletSettlements,
  walletResultLabel,
} from "../.test-dist-wallet/driver-wallet.model.js";

const serviceSource = readFileSync(new URL("../src/driver/driver-wallet.service.ts", import.meta.url), "utf8");
const sessionSource = readFileSync(new URL("../src/driver/driver-session.ts", import.meta.url), "utf8");
const componentSource = readFileSync(new URL("../src/driver/DriverWalletView.tsx", import.meta.url), "utf8");
const appSource = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");

test("normalizes complete financial summary without false defaults", () => {
  const summary = normalizeDriverFinancialSummary([{
    completed_trips: 4,
    gross_released_etb: "120000",
    commission_charged_etb: 2400,
    commission_paid_etb: 500,
    admin_deposit_etb: 10000,
    available_deposit_etb: 8100,
    commission_due_etb: 0,
  }]);
  assert.equal(summary.completedTrips, 4);
  assert.equal(summary.availableDepositEtb, 8100);
  assert.throws(() => normalizeDriverFinancialSummary([]), /unavailable/);
  assert.throws(() => normalizeDriverFinancialSummary([{ completed_trips: 1 }]), /invalid/);
});

test("derives only the deposit actually consumed from the deposit balance", () => {
  assert.equal(driverDepositConsumedEtb({ adminDepositEtb: 35_000, availableDepositEtb: 15_462 }), 19_538);
  assert.equal(driverDepositConsumedEtb({ adminDepositEtb: 10_000, availableDepositEtb: 12_000 }), 0);
});

test("normalizes commission summary and requires a boolean job lock", () => {
  const summary = normalizeDriverCommissionSummary({
    balance_etb: 0,
    charged_etb: 2500,
    approved_paid_etb: 500,
    pending_etb: 0,
    blocked: false,
  });
  assert.equal(summary.blocked, false);
  assert.throws(() => normalizeDriverCommissionSummary({ balance_etb: 0, blocked: "false" }), /blocked/);
});

test("normalizes only valid self-scoped trip result rows", () => {
  const trips = normalizeDriverWalletTrips([{
    id: "result-1",
    order_id: "order-1",
    result_type: "cash_received",
    amount_collected: 50000,
    payment_method: "cash",
    completed_at: "2026-08-31T10:00:00Z",
    commission_etb: 1000,
    driver_gross_etb: 50000,
    driver_net_etb: 49000,
    deposit_consumed_etb: 1000,
    commission_due_after_etb: 0,
    orders: { tracking_id: "HT-2026-1", pickup_address: "Adama", dropoff_address: "Finfinnee", vehicle_type: "dry_cargo", distance_km: 88.5, price_etb: 50000, cargo_description: "Coffee", selected_payment_method: "cash", accepted_at: "2026-08-31T08:00:00Z", delivered_at: "2026-08-31T10:00:00Z", truck_id: "truck-1" },
  }, { id: "broken" }]);
  assert.equal(trips.length, 1);
  assert.equal(trips[0].netEtb, 49000);
  assert.equal(trips[0].trackingId, "HT-2026-1");
  assert.equal(trips[0].vehicleType, "dry_cargo");
  assert.equal(trips[0].distanceKm, 88.5);
  assert.equal(trips[0].cargoDescription, "Coffee");
  assert.equal(trips[0].acceptedAt, "2026-08-31T08:00:00Z");
});

test("formats unknown money without a false zero", () => {
  assert.equal(formatWalletEtb(null), "—");
  assert.equal(formatWalletEtb(1234.6), "ETB 1,235");
  assert.equal(walletResultLabel("payment_not_received"), "Payment outstanding");
});

test("wallet service uses canonical self-scoped production sources", () => {
  assert.match(serviceSource, /driver_financial_summary/);
  assert.match(serviceSource, /my_driver_commission_summary/);
  assert.match(serviceSource, /driver_trip_payment_results/);
  assert.match(serviceSource, /\.eq\("assigned_driver_id", expectedUserId\)/);
  for (const field of ["vehicle_type", "distance_km", "price_etb", "cargo_description", "selected_payment_method", "accepted_at", "delivered_at", "truck_id"]) {
    assert.match(serviceSource, new RegExp(field));
  }
  assert.match(serviceSource, /requireExpectedDriverSession/);
  assert.match(sessionSource, /user\.id !== expectedUserId/);
  assert.doesNotMatch(serviceSource, /service_role|user_metadata|app_metadata/);
});

test("wallet realtime subscriptions remain Driver-filtered", () => {
  for (const table of [
    "driver_commission_deposits",
    "driver_commission_charges",
    "driver_commission_payments",
    "driver_payment_confirmations",
    "driver_trip_payment_results",
  ]) assert.match(serviceSource, new RegExp(table));
  assert.match(serviceSource, /driver_id=eq\.\$\{userId\}/);
  assert.match(serviceSource, /assigned_driver_id=eq\.\$\{userId\}/);
});

test("wallet component loads sources independently and preserves confirmed snapshots", () => {
  assert.match(componentSource, /settleDriverSourcesWithin/);
  assert.match(componentSource, /inFlightRef/);
  assert.match(componentSource, /queuedRefreshRef/);
  assert.match(componentSource, /requestIdRef/);
  assert.match(componentSource, /setFinancial\(financialResult\.value\)/);
  assert.match(componentSource, /setCommission\(commissionResult\.value\)/);
  assert.match(componentSource, /setTrips\(tripsResult\.value\)/);
});

test("Driver wallet delegates collection and commission actions to guarded services", () => {
  assert.match(componentSource, /DriverCommissionPaymentPanel/);
  assert.match(componentSource, /language={language}/);
  assert.doesNotMatch(componentSource, /DriverPendingPaymentActions/);
  assert.doesNotMatch(componentSource, /submitDriverCommissionPayment|confirmDriverTripPayment|reportDriverTripPaymentNotReceived/);
  assert.match(componentSource, /fetchDriverCommissionPayments/);
  assert.match(componentSource, /fetchDriverWalletTrips/);
});

test("App routes only Driver wallet to the production wallet view", () => {
  assert.match(appSource, /DriverWalletView/);
  assert.doesNotMatch(appSource, /CustomerPaymentsView|role === "customer"/);
});


test("full Admin payout replaces outstanding card without double counting or hiding deposit use", () => {
  const orders = { tracking_id: "HT-QA", pickup_address: "Adama", dropoff_address: "Jimma", delivered_at: "2026-12-21T01:09:27Z" };
  const outstanding = {id:"old",order_id:"trip",result_type:"payment_not_received",payment_method:"bank_telebirr",completed_at:orders.delivered_at,
    amount_collected:0,driver_gross_etb:0,driver_net_etb:0,commission_etb:0,deposit_consumed_etb:0,commission_due_after_etb:0,orders};
  const settlement = {payment_id:"payment",order_id:"trip",gross_etb:93450,payout_etb:93450,
    commission_etb:1869,driver_net_etb:91581,deposit_consumed_etb:1869,commission_due_after_etb:0,orders};
  const [trip] = mergeDriverWalletSettlements([outstanding],[settlement]);
  assert.equal(mergeDriverWalletSettlements([outstanding],[settlement]).length,1);
  assert.equal(trip.payoutEtb,93450);
  assert.equal(trip.netEtb,91581);
  assert.equal(trip.depositConsumedEtb,1869);
  assert.equal(trip.amountCollectedEtb,0);
  assert.equal(trip.resultType,"bank_telebirr");
  assert.throws(()=>mergeDriverWalletSettlements([outstanding],[{...settlement,payout_etb:91581}]),/inconsistent/);
  assert.equal(mergeDriverWalletSettlements([outstanding],[])[0].resultType,"payment_not_received");
});


test("direct Bank collection replaces only its own outstanding card and shows actual collection", () => {
 const orders={tracking_id:"HT-DIRECT",pickup_address:"Adama",dropoff_address:"Chiro",delivered_at:"2026-12-21T17:00:00Z"};
 const negative={id:"negative",order_id:"trip",result_type:"payment_not_received",payment_method:"bank_telebirr",completed_at:orders.delivered_at,
   amount_collected:0,driver_gross_etb:0,driver_net_etb:0,commission_etb:0,deposit_consumed_etb:0,commission_due_after_etb:0,orders};
 const positive={...negative,id:"positive",result_type:"bank_telebirr",amount_collected:25100,driver_gross_etb:25100,driver_net_etb:24598,commission_etb:502,deposit_consumed_etb:502,
   payments:{raw_payload:{source:"driver_collection",collection_custody:"driver",driver_declared_received:true}}};
 const rows=mergeDriverWalletSettlements([negative,positive],[]);
 assert.equal(rows.length,1);assert.equal(rows[0].directBankCollection,true);assert.equal(rows[0].amountCollectedEtb,25100);assert.equal(rows[0].depositConsumedEtb,502);
 assert.equal(mergeDriverWalletSettlements([negative,{...positive,payments:null}],[]).length,2,"Existing HALLO history must not be reclassified as Driver cash");
});
