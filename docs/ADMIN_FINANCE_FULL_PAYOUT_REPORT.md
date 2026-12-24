# Admin finance: full payout presentation

The December 20 full-payout migration already integrates settlement rows into `admin_subject_trip_finance` net entitlement and deposit totals, suppressing duplicate Driver result rows for the same settled order. This follow-up exposes gross payout and its booked commission/deposit coverage explicitly in a separate Admin report block.

Migration: `20261222211500_admin_finance_full_payout_report.sql`. It replaces only the read-only reporting RPC, retains its active Admin/CEO guard and grants, and adds `full_payout` to the existing JSON result. It does not change settlement, wallet, payment or commission records. Production migration and release require separate owner approval under issue #584.

| Metric | Authoritative amount | Period |
| --- | --- | --- |
| Full payout to Driver (gross) | Sum `payout_etb` | Settlement `settled_at` |
| Booked full-payout commission | Sum stored `commission_etb` | Settlement `settled_at` |
| Commission covered by deposit at payout | Sum stored `deposit_consumed_etb` | Settlement `settled_at` |

All periods use Africa/Addis_Ababa, inclusive start and exclusive next-day end. A December completion paid on January 1 belongs to December trip counts and January payout totals. Lifetime has no date filter. Never recalculate historic commission from a current rate. The settlement records already enforce the booked 2% policy.

The new figures are a breakdown, not extra money to add to existing totals. Existing net entitlement and deposit usage already include these rows. Full gross payout is distinct from net economic entitlement and direct customer cash collection. Deposit coverage is the amount recorded at settlement, not today's deposit balance or commission outstanding. Refunds/reversals remain in their existing sections; original immutable payout audit amounts are not rewritten into net payouts.

Driver attribution uses the settlement's canonical Driver identity. Vehicle attribution remains conservative: a changed/ambiguous vehicle assignment is not guessed. Driver-level commission submissions/balances remain unallocated to a truck. Aggregate each source separately to avoid receipt/accrual joins multiplying payout rows. No matching recorded settlement returns unknown (`null`); a recorded zero deposit is zero. Older RPC results without the additive block also display unknown, allowing the frontend to remain compatible while the migration awaits approval.

Validation covers the actual SQL report against a disposable PGlite schema with the real settlement table definition, including legacy cash/refunds/corrections, duplicated result rows, full/partial/zero deposit use, daily/monthly/yearly/lifetime boundaries, reassignment, separate Driver/vehicle scopes, denied actors and permitted CEO access. Browser fixtures exercise the actual report with compiled application CSS in EN/OM/AM at seven widths, check gross/net/deposit labels and missing-schema fallback. Fixtures do not establish hosted production values.
