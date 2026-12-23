# HALLO Admin production release plan

Status on 14 December 2026 is **blocked before production approval**. Record approval against the exact commits, migration checksums and recovery point in the PR release record. The intended release destination is the existing production Supabase project and GitHub Pages. Netlify publishing settings still require authoritative confirmation.

## Migration order and dependencies

| Stage | Migration | Dependencies and release effects |
| --- | --- | --- |
| #578 | `20261204201000_admin_partner_confirmation_replay.sql` | Replaces the existing confirmation RPC. Requires Partner request, organization, fleet and audit relations, order and Fleet references, approval and documents checks, and the confirmation request key. Confirms a job once even on retry. |
| #578 | `20261204201100_admin_fleet_transition_serialization.sql` | Replaces status and driver assignment RPC bodies. Requires the existing truck and order status contracts, driver profiles and leadership guard. Locks vehicle and assignment changes. |
| #578 | `20261204201200_preserve_attached_payment_evidence.sql` | Adds the private unlinked-receipt helper and replaces the existing Storage cleanup policy. Depends on `storage.objects`, the private payment receipt bucket, and `payments.receipt_path`. Preserves attached evidence. |
| #578 | `20261204203100_admin_payment_collection_page.sql` | Adds the paginated Admin report. Depends on order, payment and immutable correction records and the leadership predicate. The new web view directly calls this RPC. |
| #589 | `20261213173000_admin_dispatch_history.sql` | Adds the authorized Dispatch history query. Requires the active leadership guard, prior assignments, delivery proofs, Admin completion records, and Driver, truck and Partner relations. |
| #589 | `20261213173100_admin_fleet_driver_operations.sql` | Adds private status tables, roster and vehicle history RPCs, and guard triggers on orders and trucks. Requires canonical roster ownership and active leadership. |
| #589 | `20261213173200_admin_subject_trip_finance.sql` | Adds Admin period reports. Requires assignment attribution, driver receipts and commissions, payment corrections, and the commission accrual and driver summary RPCs. External driver payouts remain unknown without an authoritative settlement source. |

Production catalog inspection found the required pre-existing relations and helpers. It found four absent #578 migration entries, three older replacement RPC bodies, and two absent #578 routines. All three #589 entries and its new history, status and finance objects are absent. The exact seven SQL files ran in order on an isolated reconstruction of current main. No production records were used. The replay had 208 pre-release SQL inputs and excluded outbound schedules. The pre-release QA backup restored successfully and a synthetic recovery row read back.


## Reviewed migration checksums

- `20261204201000_admin_partner_confirmation_replay.sql` · `2bf1ea6785450dbce139a1caa8e3c160ad4662f1c8d1006c593839eaf15b7f2b`
- `20261204201100_admin_fleet_transition_serialization.sql` · `848a37252ec910955865a92802ec669fcbe4d9ed3b10f5189c4af709f47442ce`
- `20261204201200_preserve_attached_payment_evidence.sql` · `462f8d06d210e54d6bf55aae608bda3af0580835e71ce4e312b44831bd94d321`
- `20261204203100_admin_payment_collection_page.sql` · `57c6564591ecb8279088dde80252f7284980f412d3b6a9d4996de171989dd18e`
- `20261213173000_admin_dispatch_history.sql` · `49c0e82e764b05fe276517f53c72905845fd2d868f5802f43587c8bb77add06a`
- `20261213173100_admin_fleet_driver_operations.sql` · `f03fb512ddda221f0eb28d6c8cd99c7099f8d788cc405a6806307b6376e3fdf0`
- `20261213173200_admin_subject_trip_finance.sql` · `3311261eada1df02c90fdabc91cb37f281dba217454b0afba3fe83be4cd2edab`

## Mandatory pre-release checks

1. Confirm current baseline and candidate Git SHAs, and recompute SHA256 for the exact SQL files. Verify the protected main ruleset and current `test` and `build` results. Keep both PRs draft pending approval.
2. Confirm the effective Netlify production branch, linked Git repository, build status and automatic publication mode against the account settings. The latest observed `hallotruck` Netlify production deploy was sourced from main. The connector omits publishing controls. If Netlify can publish the release, require the owner to confirm that its publish path enforces the same compatibility gate or approve an explicit publishing hold before any main push.
3. Bind `HALLO_PAGES_SUPABASE_READ_TOKEN` as a scoped secret for the production project in the GitHub Actions `github-pages` environment. Require that environment to restrict deployments to `main` and confirm its reviewer settings. The deploy job runs the gate before publishing. The build job has no access to the production catalog token. Authorize read access to both the Management API migration-history and read-only SQL endpoints. Confirm the Pages build URL targets the same production project. Use an owner-authorized preflight outside the release workflow to verify permission without dispatching production Pages. Never put the token in a Vite variable or paste it into tickets or chat. The gate requires exact entries for all ordered files except the documented unrecorded historical baseline at main `94b917b1`. Those inherited exceptions do not include any candidate migration. Keep the exception list fixed for new releases. Any later correction to an exception requires reviewed provenance.
4. Record the production backup or PITR point, UTC timestamp, retention, and approved recovery project. Confirm a current database backup is restorable in a restricted recovery environment and record who can restore it. Database backups cover Storage metadata. Confirm the private receipt and delivery objects have a separate recovery mechanism. Keep all backups and their contents in approved private storage. The successful rehearsal covers synthetic PostgreSQL restore mechanics only. Production backup and restore availability are still unverified.
5. Capture the exact production definitions and grants of the three replaced RPCs and the existing receipt cleanup policy in the restricted change record. Capture the last-known-good Pages run, source SHA and artifact digest. Recheck any artifact expiry. The verified source recovery path recreates a protected rollback PR from the currently deployed source. Never force-push main or bypass production CI.

## Owner-approved execution

1. Obtain separate owner approval for the production SQL and #578 release. Confirm the authorized production database connection points to the correct project. Before any DDL, rerun the read-only preflight and stop if existing definitions, schema prerequisites or already applied versions differ from the reviewed state.
2. Apply the four #578 files in their listed order with the approved migration operator. Use the exact version identities. All four source files can run in one database transaction with stop-on-error and a reviewed migration-recording step. Record each version only when its exact SQL succeeded. If the chosen operator cannot apply these out-of-order versions and record their exact identities safely, hold and review an explicit forward migration instead. Never push the entire pending repository migration queue or repair ledger entries to make an unapplied migration appear complete.
3. Confirm all four version entries and the active RPC signatures, replacement bodies, execution grants and receipt policy using the live catalog. Run authorized production read-only leadership and Payment Collection smoke and check the unchanged GPS bridge status. Any failed object, grant or smoke test stops the release.
4. Merge #578 only after production compatibility, publishing controls and required checks are verified. Watch the main Pages run through the live schema compatibility gate, build, browser checks, artifact and deployment. Verify the public release SHA and authorized Admin smoke. Check Netlify only if its settings identify it as an active destination.
5. Rebase #589 onto the actual updated main. Retain both test lists and the Dispatch link when resolving `package.json` and `src/pages/AdminPartnerDispatch.tsx`. Rerun required CI, combined Admin regressions, isolated authenticated QA, and the post-rebase schema rehearsal. Compare the final migration files and checksums against the reviewed set. Obtain a separate production migration and release approval for #589, then apply and verify its three migrations before #589 can publish.

## Recovery and abort criteria

- A failed transaction stops the release. Inspect the live catalog and ledger before any retry. No partial or ledger-only repair is authorized by this plan.
- If a web regression occurs, hold any further publish action. Revert the web release through a protected PR and run required checks and the live compatibility gate. Use the recorded deployment artifact only if it remains available and the runtime remains compatible with the current schema.
- If database behavior regresses after a committed migration, hold affected Admin writes and prefer reviewed forward DDL that restores behavior. Preserve all original payment, assignment, GPS and audit records. Production PITR or restoring onto the live project requires separate incident approval and an assessed write-loss window. Rehearse recovery on a separate restricted target first.
- The production GPS Edge Function is outside these migration and workflow changes. Prior physical testing remains valid. Isolated live GPS remains unverified without the QA bridge, the approved read-only binding and a confirmed device mapping. Preserve Google Auth, Customer V4, Driver V4 and Android Capacitor.

[Release preflight evidence](https://github.com/hamiltontruck/hallotruck/pull/578#issuecomment-7685888359)
