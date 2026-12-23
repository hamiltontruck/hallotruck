# HALLO Admin PR #578 release readiness

**Overall FAIL.** Hosted integration remains a release blocker. Supabase restored the designated Frankfurt HALLO GPS QA project `rmnjhdlbhfcmlvzqtblm` to `ACTIVE_HEALTHY`. The management connection reported PostgreSQL 17.12, zero public tables, one confirmed Auth user, and no payment receipt bucket or tested Admin functions. The Cloud environment had no staging account or Traccar secret bindings. The project was inspected read-only after restoration. Its schema, accounts, positions, and mappings were left untouched.

## Independent QA

| Gate | Evidence |
| --- | --- |
| PASS — Payment Collection | Server-side 25-row pagination with stable ID tie-breaking, filter counts, literal historical search, ledger/correction totals, and role protection. Disposable database coverage exercised all 126 orders, including an old order found by provider reference, customer, phone and tracking number. |
| PASS — Assignment and status persistence | Disposable database tests covered assigned, inactive and available transitions, active-trip locks and reuse of the persisted driver link. |
| PASS — Separate PostgreSQL connections | PostgreSQL 17.12 showed a blocked second backend for competing driver assignments, IMEI links and confirmation requests. The first two rejected the duplicate. Both confirmation callers read the same confirmed request with one canonical assignment and one audit event. A fourth race through the existing payment reference trigger rejected a normalized duplicate across two orders, leaving one payment. |
| PASS — PR #550 compatibility | The original Traccar-only uniqueness index, normalized plate lookup and masking migration were exercised in the native concurrency fixture. A competing IMEI write produced one actor-attributed event without the full identifier. [PR #550](https://github.com/hamiltontruck/hallotruck/pull/550) |
| PENDING — Hosted GPS evidence | Retained prior owner-confirmed physical hardware evidence from PR #548. The existing read-only Traccar reader and Admin bridge are documented in PRs #529 and #551. Current software checks can verify freshness, tracking and plate search, and follow with fixtures. Current authenticated device-to-Admin telemetry remains pending. [PR #548](https://github.com/hamiltontruck/hallotruck/pull/548) · [PR #529](https://github.com/hamiltontruck/hallotruck/pull/529) · [PR #551](https://github.com/hamiltontruck/hallotruck/pull/551) |

- Root lint, build, complete business regression and production dependency audit passed. The final root dependency audit reported zero known vulnerabilities, including development dependencies. Vite and its associated build dependencies were updated within the existing manifest constraints. Responsive Admin fixture checks passed at 320, 390, 768, 1024 and 1440 pixels, along with targeted Finance, delivery, receipt and GPS Chromium tests.
- The original Chromium timeout in the cross-role login/signup smoke no longer reproduced in the Playwright runner. The narrow legacy Customer recovery form also passed at 320, 360, 390 and 412 pixels after its overflow was fixed. The complete browser suite and GitHub workflow results are tracked on the draft PR.
- The production migration parity gate is expected to fail while the repository requires `20261204203100` and the confirmed production marker remains `20261203211722`. No marker was advanced.

## Staging prerequisites and bindings

Provision only the designated HALLO GPS QA project. Use a separately approved staging setup to install the repository schema and PR migrations, the private `payment-receipts` bucket and policies, and the `admin-hardware-gps` Edge Function. Confirm a QA-only fixture for each role below, two available Fleet trucks and one approved driver, an accepted Partner request, and disposable orders with pending payments. Preserve the existing hardware configuration. The Admin bridge requires a canonical truck row and Traccar mapping corresponding to `qa-phase2-truck-001` and `hallo-qa-test-001`; keep the actual device identifier in the restricted staging mapping.

| Scope | Exact names and configuration |
| --- | --- |
| Cloud QA runner | `HALLO_QA_SUPABASE_URL=https://rmnjhdlbhfcmlvzqtblm.supabase.co` and `HALLO_QA_SUPABASE_PUBLISHABLE_KEY` from this project. |
| Cloud QA role secrets | `HALLO_QA_ADMIN_EMAIL`, `HALLO_QA_ADMIN_PASSWORD`, `HALLO_QA_CEO_EMAIL`, `HALLO_QA_CEO_PASSWORD`, `HALLO_QA_SUSPENDED_ADMIN_EMAIL`, `HALLO_QA_SUSPENDED_ADMIN_PASSWORD`, `HALLO_QA_CUSTOMER_EMAIL`, `HALLO_QA_CUSTOMER_PASSWORD`, `HALLO_QA_DRIVER_EMAIL`, `HALLO_QA_DRIVER_PASSWORD`, `HALLO_QA_PARTNER_EMAIL`, `HALLO_QA_PARTNER_PASSWORD`. |
| Root Vite preview | Set `VITE_SUPABASE_URL` from `HALLO_QA_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` from the staging publishable key, and `VITE_SUPABASE_FUNCTIONS_URL=https://rmnjhdlbhfcmlvzqtblm.supabase.co/functions/v1`. Set `VITE_MAPTILER_KEY` to the authorized browser map key for real tiles. |
| Supabase Edge secrets | Bind the existing read-only Traccar bearer token as `TRACCAR_API_TOKEN` on the staging function. The Edge runtime supplies `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. Keep the service-role key and Traccar token out of Cloud browser bindings and all `VITE_*` variables. |

Allow HTTPS and WSS on `rmnjhdlbhfcmlvzqtblm.supabase.co` for Auth, API, browser Realtime, storage and Edge requests. Allow HTTPS on `api.maptiler.com` in the browser for the map style and tiles. The staging Edge Function needs HTTPS to its fixed upstream `traccar-qa-qa.up.railway.app`. If using Supabase management from the Cloud computer, allow `api.supabase.com`. Local regression, native concurrency and fixture browser tests require no access to production endpoints.

After confirming fixture accounts, run `node scripts/admin-hosted-auth-qa.mjs` for real sign-in and collection RPC authorization. Then use the staging Vite preview for participant-scoped table and storage RLS, Fleet transitions, Dispatch persistence, receipt attachment and duplicate payment rejection. In Live trips, compare the mapped device’s latest valid Traccar fix timestamp and coordinate with HALLO, search by plate and tracking number, and verify follow as fixes arrive. Real LIVE requires a valid fix within two minutes, STALE lasts through thirty minutes, and older fixes are OFFLINE. Use the fix time and status returned by the QA devices.

For native concurrency, point `HALLO_TEST_DATABASE_URL` at an empty loopback PostgreSQL database named `hallo_qa_*`, set `HALLO_PG_CLIENT_MODULE` to the absolute path of the installed `pg` module entrypoint, and run `node scripts/admin-concurrency-postgres-test.mjs`. The test verifies actual blocking with `pg_blocking_pids`.

Customer V4 and Driver V4 app sources and lockfiles were preserved. No production access or changes, merge, or deployment occurred.
