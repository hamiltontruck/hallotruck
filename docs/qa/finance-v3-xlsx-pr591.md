# PR #591 Finance V3 XLSX acceptance gates

This PR extends the existing dependency-free OOXML writer with a text **Plate Number** column immediately after Driver, retaining all nine existing columns. It exports **only the currently loaded page**, not every matching record or KPI aggregation. The filename is `hallo-finance-v3-page.xlsx`; the binary MIME is `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`. CSV and PDF/Print remain supported.

## Repeatable evidence

- `node --experimental-strip-types --test scripts/admin-finance-v3-xlsx-test.mjs`: ZIP central/local records, CRCs, typed numeric amounts, safe formula-like text, leading zeros, Unicode, empty and 100-row cases.
- `node scripts/finance-dashboard-v3-e2e-smoke.mjs`: preserves PR #592's payment-confirmation controls and EN/OR/AM assertions while checking the XLSX handler.
- `node scripts/finance-v3-xlsx-browser-qa.mjs`: real Chromium download events and saved files from the production Finance component with a **synthetic** 5,000-record fixture. Exercises 50/100-row pages, page two, provider/driver/customer/route/truck/global and refunded KPI filters, historical all-time versus today, empty output, multilingual content at 320/360/390/412/430px, CSV, Print invocation and headless PDF rendering with independent tracking/plate text assertions. A Finance-scoped print override prevents unrelated global print visibility rules from producing blank Finance pages. Remote requests are intercepted or aborted. This is not genuine hosted authentication.
- `node scripts/finance-v3-xlsx-access-qa.mjs`: real AdminGate and Finance route with a deliberately synthetic Auth transport. Anonymous users cannot see export; active Admin/CEO are admitted; suspended Admin, Driver, Customer and Partner are denied. This is not a real Supabase sign-in.
- `python3 scripts/finance-v3-xlsx-validate.py`: independent openpyxl and ZIP/CRC validation, every exported row against the browser fixture source, numeric types and totals, original and EAT timestamps, Unicode and leading-zero references. The UI displays rounded whole ETB; XLSX preserves the original numeric decimal amount.
- `/usr/bin/python3 scripts/finance-v3-xlsx-libreoffice.py`: genuine headless LibreOffice Calc import, decimal SUM evaluation, numeric descending sorting, provider and text-plate filtering, save and reopen. Requires LibreOffice Calc and Python UNO.

The dedicated **Finance V3 XLSX fixture and LibreOffice QA** workflow installs the independent office engine and uploads `finance-v3-xlsx-qa`. JSON results distinguish synthetic fixtures from hosted QA. Screenshots and sample XLSX/CSV/PDF files are in that artifact. A green fixture/office workflow does not satisfy the hosted or physical-device gates.

## Genuine hosted QA: secure setup

The only allowed hosted project is **HALLO GPS QA**, `https://rmnjhdlbhfcmlvzqtblm.supabase.co`. Do not use production credentials or production URLs. Read-only inspection found the QA Finance RPC and an existing synthetic Admin account; this PR does not provision or alter that account, schema, or financial data.

Bind these through an approved runtime secret manager, or enter them interactively in a private terminal. Never paste passwords/tokens into chat, workflow YAML, source, screenshots, test artifacts, or a committed `.env` file.

- `QA_ADMIN_EMAIL`: existing synthetic `hallo-admin-qa-admin-…@example.test` account.
- `QA_ADMIN_PASSWORD`: its existing password. Do not reset or guess it.
- Alternatively, `QA_ADMIN_STORAGE_STATE`: an explicitly authorized Playwright state file for that same QA Admin, stored outside Git with mode `0600`. It contains credentials and must never be uploaded as evidence.
- `HALLO_QA_SUPABASE_URL`: exact QA URL above.
- `HALLO_QA_SUPABASE_PUBLISHABLE_KEY`: QA project's **publishable/anon** key. Never use a service-role key in the browser.

An interactive password prompt avoids shell-history and echo leakage:

```bash
read -rp 'Existing synthetic QA Admin email: ' QA_ADMIN_EMAIL
read -rsp 'QA Admin password (hidden): ' QA_ADMIN_PASSWORD
printf '\n'
export QA_ADMIN_EMAIL QA_ADMIN_PASSWORD
export HALLO_QA_SUPABASE_URL=https://rmnjhdlbhfcmlvzqtblm.supabase.co
# Inject HALLO_QA_SUPABASE_PUBLISHABLE_KEY from your approved binding.
```

Build an unpublished local app with only the QA public configuration. Keep login secrets out of the build subprocess:

```bash
env -u QA_ADMIN_EMAIL -u QA_ADMIN_PASSWORD \
  VITE_SUPABASE_URL="$HALLO_QA_SUPABASE_URL" \
  VITE_SUPABASE_ANON_KEY="$HALLO_QA_SUPABASE_PUBLISHABLE_KEY" npm run build
# Run in a second private terminal, with login secrets unset there:
npm run preview -- --host 127.0.0.1 --port 4197 --strictPort
# From the terminal with approved runtime bindings:
CHROME_BIN=/usr/bin/chromium node scripts/finance-v3-xlsx-hosted-qa.mjs
python3 scripts/finance-v3-xlsx-validate.py verification/finance-v3-xlsx-hosted
unset QA_ADMIN_PASSWORD QA_ADMIN_EMAIL
```

The hosted runner permits only loopback app requests and the exact QA project, opens Admin → Finance V3, signs in through the real UI (or uses explicitly bound state), waits for a genuine profile and Finance RPC response, and downloads the workbook. Missing bindings exit with **BLOCKED**. The runner does not seed records or modify financial data. Hosted filter/pagination coverage also requires a suitable approved QA dataset; do not infer it from the larger synthetic fixture.

## Outstanding acceptance gates

Keep PR #591 **Draft** while required acceptance remains unverified:

- **BLOCKED:** real hosted Admin login and exported data comparison if credentials/session are not bound. Fixture authorization does not replace this.
- **BLOCKED until genuine hosted QA runs:** real plate-source comparison. The Finance RPC is unchanged; after it authorizes a report, bounded read-only queries resolve loaded rows through `orders.truck_id → trucks.id → plate_number`, subject to existing RLS. This never looks up a truck by its current driver. Missing order, assignment, registration or plate yields a blank XLSX cell and localized Unavailable in the ledger. Lookup errors fail the report and disable export. No migration or database write is introduced.
- **BLOCKED:** Microsoft Excel Android and WPS Office Android until the actual app/device checks are performed. State device/app versions and results explicitly. Do not equate desktop Calc with Android compatibility.
- Desktop Microsoft Excel is untested unless explicitly exercised. A passing genuine LibreOffice run satisfies the alternative desktop-engine check, not a Microsoft Excel claim.

Review workbook totals as sums of the exported payment-event page. They need not equal all-record or released-revenue KPIs. Original timestamps retain the source text; the additional Excel date is explicitly EAT/UTC+3. Header translations are unchanged; Unicode data rendering is checked in EN, Afaan Oromoo and Amharic.

No Driver V4, Customer V4, GPS, Partner, production Supabase records, or migrations are changed. PR #592 is retained from current main. Do not merge or deploy this PR to Netlify, Vercel or GitHub Pages.

## Plate source and historical assignment semantics

`getFinanceV3OrderPlates` reads at most the 100 distinct orders in the loaded page, then only their referenced truck IDs. Each completed order retains its own truck link when the driver starts using a different truck. Two orders for the same driver can therefore export different plates. Reassignment of an order itself follows that order's recorded assignment; this is not a speculative driver-current lookup or a plate snapshot as of payment creation. If an assignment was cleared, a vehicle deleted, or historical records were never retained, the value stays blank. The feature cannot reconstruct lost history or freeze past edits to a vehicle registration without an existing snapshot source; none is invented.

The ledger labels Plate Number and Unavailable are localized in English, Afaan Oromoo and Amharic. Plate values are Unicode text and are never numerically coerced. Workbook headers remain English, consistent with the other existing columns. CSV keeps its existing eight-column format; PDF/Print includes the updated ledger. Amounts remain column E, Driver F, Plate Number G, Route H, original timestamp I and EAT date J. Autofilter covers A:J.

## Manual Android acceptance — currently BLOCKED

Download `historical-assignments.xlsx` and `page-1-100.xlsx` from the latest `finance-v3-xlsx-qa` Actions artifact. These are actual browser downloads using explicit synthetic transport/component fixtures, not authenticated hosted QA. When QA Admin bindings are available, repeat these steps with `authenticated-page.xlsx` from the real designated QA session as well.

Perform the following independently in Microsoft Excel Android and WPS Office Android. Record device model, Android version, app name/version, workbook filename and commit SHA; capture screenshots without credentials.

1. Open the downloaded file in the named app; confirm there is no repair/corruption warning and ten separate columns appear.
2. Confirm Driver and Plate Number are adjacent. Verify exact text `00-OR 063439`, `0007-AA`, `አአ-00123`, and blank missing values. Leading zeros, spaces, hyphens and Ethiopic glyphs must remain intact; no scientific notation or numeric conversion.
3. In `historical-assignments.xlsx`, the same driver has two different plates from two recorded order truck IDs. Confirm the current-driver decoy `WRONG-CURRENT` is absent.
4. Check all tracking IDs, references, amounts, routes and dates against `browser-results.json` and ledger screenshots (or the actual authenticated QA ledger). The 100-row page contains 100 data rows, totals ETB 104,975.00, and does not include every matching record. Original files have no totals row: enter `=SUM(E2:E101)` in a copy to verify the total. Check amounts are numeric with two decimal places, not text.
5. Sort the full A:J range by Amount ETB descending, keeping each driver/plate/tracking ID on its original row. Use the header filters on provider and plate; compare the remaining rows to the source manifest.
6. Save a separate `.xlsx` copy, close it fully, reopen it and repeat plate, Unicode, amount and total checks. Also open `empty.xlsx` and verify its header-only structure.
7. Mark PASS only with the observed results and screenshots for that specific device/app. Otherwise record FAIL with the exact symptom or BLOCKED if the app/device is unavailable. LibreOffice success does not establish Android app compatibility.

For genuine hosted historical reassignment QA, use approved synthetic orders with persisted distinct truck IDs for the same driver, including a driver whose current truck differs. Verify the read-only source associations and exported/displayed plates. Do not mutate production or infer this check from fixture PASS results.
