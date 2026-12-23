import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, readdir } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { build } from "esbuild";
import { chromium } from "playwright-core";

const bundle = await build({
  stdin: { resolveDir: process.cwd(), loader: "tsx", contents: `
    import { createRoot } from 'react-dom/client';
    import { HashRouter, Routes, Route } from 'react-router-dom';
    import { AdminDispatchHistory } from './src/pages/AdminDispatchHistory';
    import { AdminFleetVehicleHistory } from './src/pages/AdminFleetVehicleHistory';
    import { AdminFleetDrivers } from './src/pages/AdminFleetDrivers';
    import { AdminSubjectTripFinance } from './src/pages/AdminSubjectTripFinance';
    createRoot(document.getElementById('root')).render(<HashRouter><Routes>
      <Route path="/admin/dispatch-history" element={<AdminDispatchHistory/>}/>
      <Route path="/admin/fleet-vehicle-history" element={<AdminFleetVehicleHistory/>}/>
      <Route path="/admin/fleet-drivers" element={<AdminFleetDrivers/>}/>
      <Route path="/admin/trip-finance" element={<AdminSubjectTripFinance/>}/>
    </Routes></HashRouter>);
  ` }, bundle: true, write: false, jsx: "automatic", format: "iife", plugins: [{
    name: "isolated-admin-fixture",
    setup(builder) {
      builder.onResolve({ filter: /LanguageProvider$/ }, () => ({ path: "language", namespace: "fixture" }));
      builder.onResolve({ filter: /supabase\.client$/ }, () => ({ path: "supabase", namespace: "fixture" }));
      builder.onResolve({ filter: /\/admin\.service$/ }, () => ({ path: "evidence", namespace: "fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path }) => ({ contents: path === "language" ? `
        export const useLanguage = () => ({language: new URLSearchParams(location.search).get('lang') || 'en'});
        export const LanguageSwitcher = () => null;
      ` : path === "evidence" ? `
        export async function openDeliveryProof(){throw Error('Fixture: access denied')}
        export async function openPaymentReceipt(){throw Error('Fixture: expired link')}
      ` : `
        let active = true;
        export const supabase = {
          async rpc(name, input) {
            if(name === 'admin_dispatch_history_page') return {data:{total:51,page:input.p_page,rows:[{
              id:'order',tracking_id:input.p_search || 'HT-FIXTURE',status:'delivered',payment_status:'released',pickup_address:'Addis Ababa',
              dropoff_address:'Adama',driver_id:'driver',driver_name:'Fixture driver',truck_id:'truck',plate_number:'AA 123',
              created_at:'2026-12-12T21:00:00Z',delivered_at:'2026-12-13T08:00:00Z',price_etb:1000
            }]}};
            if(name === 'admin_vehicle_history_page') return {data:{page:1,total:1,rows:[{id:'truck',plate_number:'AA 123',status:'available',registered_at:'2026-12-01T09:00:00Z'}]}};
            if(name === 'admin_fleet_driver_roster_page') return {data:{page:1,total:1,rows:[{
              id:'driver',full_name:input.p_scope === 'partner' ? 'Partner fixture' : 'HALLO fixture',
              driver_status:'approved',active,truck_id:'truck',plate_number:'AA 123',registered_at:'2026-12-01T09:00:00Z'
            }]}};
            if(name === 'admin_set_driver_operational_status'){ active=input.p_active; return {data:active}; }
            if(name === 'admin_subject_trip_finance') return {data:{
              subject:{name:'Fixture report',registration:'2026-12-01T09:00:00Z'},unresolved_attribution:1,
              trips:{trips:4,completed:3},ledger:{released_etb:1000},driver:{confirmed_driver_cash_etb:600,recorded_driver_net_etb:11760,recorded_deposit_applied_etb:140},
              ...(location.search.includes("legacy") ? {} : {full_payout:{full_payout_etb:12000,full_payout_commission_etb:240,full_payout_deposit_applied_etb:140}}),
              commission:{effective_commission_etb:20},lifetime_commission_outstanding_etb:5
            }};
            throw Error('Unexpected fixture RPC '+name);
          },
          from(table) {
            const result = table === 'admin_delivery_completions' ? {data:{photo_path:'fixture-photo'}} :
              table === 'delivery_proofs' ? {data:null} :
              table === 'payments' ? {data:[{id:'payment',provider:'cash',amount_etb:1000,event:'released'}]} : {data:[]};
            const query={select(){return query},eq(){return query},order(){return query},
              maybeSingle(){return Promise.resolve(result)},then(resolve,reject){return Promise.resolve(result).then(resolve,reject)}};
            return query;
          }
        };
      ` }));
    },
  }],
});
const cssFile = (await readdir("dist/assets")).find((name) => name.endsWith(".css"));
assert.ok(cssFile, "Run the root build before browser QA");
const css = await readFile("dist/assets/" + cssFile, "utf8");
const server = createServer((_request, response) => {
  response.setHeader("Content-Type", "text/html");
  response.end('<meta name="viewport" content="width=device-width,initial-scale=1"><style>' + css +
    '</style><div id="root"></div><script>' + bundle.outputFiles[0].text + '</script>');
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
let browser;
try {
  const executablePath = [process.env.HALLO_CHROME_BIN, process.env.CHROME_BIN, "/usr/bin/google-chrome", "/usr/bin/chromium"]
    .filter(Boolean).find((candidate) => spawnSync(candidate, ["--version"], { encoding: "utf8" }).status === 0);
  browser = await chromium.launch({ executablePath, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const base = "http://127.0.0.1:" + server.address().port + "/";
  async function noOverflow() {
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  }
  for (const width of [320, 360, 390, 412, 430, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [language, heading] of [["en","Dispatch history"],["om","Seenaa ramaddii"],["am","የምደባ ታሪክ"]]) {
      await page.goto(base + "?lang=" + language + "#/admin/dispatch-history");
      await page.getByRole("heading", { name: heading, exact: true }).waitFor();
      await page.getByRole("button", { name: /HT-FIXTURE/ }).click();
      await page.getByRole("heading", { name: "HT-FIXTURE", exact: true }).waitFor();
      await noOverflow();
      await page.goto(base + "?lang=" + language + "#/admin/fleet-drivers");
      await page.getByRole("heading", { name: "HALLO fixture" }).waitFor();
      await noOverflow();
      await page.goto(base + "?lang=" + language + "#/admin/fleet-vehicle-history");
      await page.getByRole("heading", { name: "AA 123", exact: true }).waitFor();
      await noOverflow();
      await page.goto(base + "?lang=" + language + "#/admin/trip-finance?driver=driver");
      await page.getByRole("heading", { name: "Fixture report" }).waitFor();
      const payouts=page.locator('[data-finance-block="fullPayout"]');
      await payouts.waitFor();
      assert.deepEqual(await payouts.locator('dd').allTextContents(),[12000,240,140].map(n=>n.toLocaleString(language)+' ETB'));
      assert((await page.locator('[data-finance-block="driver"]').textContent()).includes((11760).toLocaleString(language)), 'Net entitlement stays separate from gross payout');
      await noOverflow();
    }
  }
  await page.goto(base+'?legacy=1#/admin/trip-finance?driver=driver');
  await page.getByRole('heading',{name:'Fixture report'}).waitFor();
  assert.deepEqual(await page.locator('[data-finance-block="fullPayout"] dd').allTextContents(),Array(3).fill('Not recorded or not attributable'));

  await page.goto(base + "#/admin/fleet-drivers");
  await page.getByRole("button", { name: "Partner drivers", exact: true }).click();
  await page.getByRole("heading", { name: "Partner fixture" }).waitFor();
  await page.getByRole("button", { name: "Change operational status" }).click();
  await page.getByLabel("Reason", { exact: true }).fill("Verified fixture reason");
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await page.getByText("Inactive", { exact: true }).filter({ visible: true }).last().waitFor();
  await page.goto(base + "#/admin/dispatch-history");
  await page.getByRole("button", { name: /HT-FIXTURE/ }).click();
  await page.getByRole("button", { name: "Open evidence", exact: true }).click();
  await page.getByRole("alert").filter({ hasText: "Unavailable or access denied" }).waitFor();
  await page.goto(base + "#/admin/dispatch-history?tracking=HT-FIRST");
  await page.getByRole("button", { name: /HT-FIRST/ }).click();
  await page.getByRole("heading", { name: "HT-FIRST", exact: true }).waitFor();
  await page.goto(base + "#/admin/dispatch-history?tracking=HT-SECOND");
  await page.getByRole("button", { name: /HT-SECOND/ }).waitFor();
  assert.equal(await page.getByRole("textbox", {name: "Tracking ID, plate, driver or Partner"}).inputValue(), "HT-SECOND");
  assert.equal(await page.getByRole("heading", { name: "HT-FIRST", exact: true }).count(), 0);
  assert.deepEqual(errors, []);
  console.log("PASS Admin history, reports and driver rosters in EN/OR/AM across seven widths, including evidence denial and Fleet confirmation fixtures");
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}
