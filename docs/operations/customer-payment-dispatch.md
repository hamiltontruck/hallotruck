# Customer payment method and dispatch

Cash, Bank and Telebirr are collection channels, not mandatory prepayment contracts. HALLO customer orders may appear in matching drivers' jobs and be accepted without a verified advance. The customer and assigned driver agree when collection happens: advance, after loading or after delivery.

The compatibility-named `order_payment_ready_for_dispatch` predicate now permits both supported customer methods. Its direct client EXECUTE remains revoked. Admin uses the existing leadership-guarded endpoint. The assignment trigger applies the same customer policy, including inserts. Partner canonical orders keep their existing verified non-cash prepayment rule.

This does not create payments, change balances, mark invoices paid, release escrow, alter commission charges, approve drivers, waive documents, or bypass truck type/capacity/ownership and active-trip checks. HALLO commission collection timing has not been changed by this fix.

Admin can update unassigned placed/quoted service dates through the existing audited schedule control. A past date must be confirmed with the customer rather than silently moved to today. Finance retains recording, verification, corrections and refunds.

## Production verification, 2026-12-12

Migration: `20261212183925_customer_flexible_payment_dispatch`.

All four reported orders (166C71, B1007A, 0956EC, 89C2EC) now pass the payment-method dispatch predicate with their original financial records intact. In a read-only transaction using Adil's driver context, `get_available_jobs_v3` returns 0956EC with no acceptance block; his Trailer matches this Trailer job. Other reported jobs require an Isuzu 5 Ton and do not match this truck.

Adil OR 63439 was restored from stale onboarding `inactive` to `available` after checking driver approval, five verified identity documents (required front expiries current), three verified vehicle documents and no active driver/truck trip. The original driver link and 45-ton capacity were preserved. Fleet audit records the user-requested restoration. The unrelated test truck stays inactive.

## Validation

- Actual migration SQL tests: unpaid Bank/Telebirr and Cash, assignment insert/update, unsupported/missing methods, unchanged ledger and client privilege boundary.
- Actual marketplace and claim RPCs in isolated PostgreSQL: unpaid transfer orders visible/claimable; inactive truck/document guards remain effective.
- Full business regressions, Admin schedule browser test, Customer information browser test, root build/lint and Customer tests/build.
