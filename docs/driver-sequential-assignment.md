# HALLO sequential assignments — 2026-12-01

A free, approved HALLO driver can assign and accept another matching order after finishing or cancelling an earlier assignment, including on the same service date. A historical delivered/cancelled order does not consume that day's eligibility.

Only one accepted/in-transit assignment may be active for a HALLO driver or truck at a time, across service dates. The database guard serializes assignment updates for both identities and covers status-only reactivation, direct Admin updates and self-claim RPCs. Existing assigned legacy rows without dates remain completable; new assignments still require a service date.

Ownership, capacity/type, documents, exclusive customer requests, payment readiness, commission settlement and role checks remain authoritative. Orders, payments and history are not rewritten to make a driver eligible. The existing Partner calendar policy is preserved.

This supersedes the old one-assignment-per-calendar-day requirement for HALLO drivers. The Driver app's existing RPC contracts remain compatible; server eligibility refresh removes the historical daily restriction and restores truck selection.
