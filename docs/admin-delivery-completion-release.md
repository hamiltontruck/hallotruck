# Audited Admin delivery completion

Orders → Manage Order, Finance → Payment Collection, Finance ledger and Payment Review use the same **Admin complete delivery** form. Active Admin/CEO must enter the real recipient and operational reason and attest receipt of the goods. Photo/signature are optional only with a missing-evidence explanation. Full proof normalizes that explanation to null; closing clears hidden file selections and confirmation.

The server stores an immutable, role-protected attestation, locks/rechecks the active actor after queued order/truck locks, and admits only its same-transaction assignment/timestamp-bound exception through the existing completion guards. Normal driver proof and reconciliation remain required. Completion does not create a payment result or release escrow. Maintenance/overdue trucks stay non-dispatchable; permanent driver ownership remains.

Data refresh outlives a form and uses current parent loaders, while closing is limited to the original mounted selection. Another selected order keeps its entered values. Committed evidence is private to leadership and protected from cleanup/replacement. Only its original active uploader can clean up unused request-bound evidence; unknown commit outcomes retain proof and request identity for retry.

## Verification

- Database RED→GREEN: authorization, suspension between checks, direct status bypass, normal proof/reconciliation, immutable audit, same/conflicting retries, rollback, exact paths/MIME, scoped storage cleanup, linked evidence protection, truck maintenance/ownership/conflicts and unchanged money/results.
- Chromium RED→GREEN: StrictMode, required fields, rejection preserves input, RPC/upload response-loss retries, hidden evidence values, form unmount, Orders/collection/ledger/review entry points, changing selected orders and ledger pages. Built-CSS widths 320/390/430/768.
- Full business regression, lint, strict TypeScript and production build passed after review fixes.
- Migration applied and production marker verified before frontend release. Live anonymous call denied; client audit writes denied; RLS enabled. No completed attestations were created while testing. The actual HT-2026-0A7802B6 remained In Transit with ETB 30,000 Held Escrow.
- Security advisor delta: one intentionally authenticated, guarded SECURITY DEFINER RPC; existing unrelated findings unchanged. Authenticated hosted attestation on a real order is deliberately an operator action, not an automated smoke test.

## Review decisions

The independent whole-branch review identified four Important findings, fixed in one regression-backed pass: maintenance release, invalidation after unmount, unused Storage cleanup authorization, and suspension while queued.

The review's hidden explanation/invisible File retention issue was regraded from Minor to Important because immutable records could include a private file or explanation no longer shown by the final form. It was fixed in the same pass. Tradeoff: evidence must be reselected after closing the form. No minors remain deferred.

## Workflow rulings

- The cloud skill ledger was maintained manually because its bundled scripts have no local executable path. The cost of an error is progress bookkeeping; git commits and fresh test logs remain the evidence.
- Supabase CLI was unavailable, so the migration filename came from the actual UTC clock and the connected migration API deployed it. The cost of a mismatch is migration-history/tooling drift; the live RPC/grants/state and production marker were checked explicitly.
