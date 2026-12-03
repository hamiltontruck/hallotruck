# Audited Admin delivery completion in Orders and Finance

## Agreed intent
Provide the Admin/CEO completion action requested in both Orders and Finance when a driver cannot finish delivery in the app. This feature does not complete the particular live order merely by being deployed. The operator must attest that goods were actually received.

The user chose these entry points after discussing a separate Admin completion flow: Orders → Manage Order; Finance → Open order / Payment Collection. Normal driver completion remains available with its required receiver, photo, signature and payment reconciliation.

## Approaches
1. Directly change an order to Delivered: rejected because it bypasses evidence, reconciliation and accountability.
2. Require the existing driver proof form for every Admin exception: preserves the current guard but cannot resolve missing signature/photo or a driver app failure.
3. Add a restricted, explicitly audited Admin exception: recommended, and matches the flow discussed with the user. Preserve normal guards and admit only a valid server-recorded exception through a separate RPC.

## Form and entry points
Use one shared form labeled **Admin complete delivery** in Orders → Manage Order and Finance → Open order / Payment Collection. Show it only for In Transit orders. Finance ledger offers the same action through its order control, avoiding a different completion workflow.

Require the actual recipient name, an operational reason explaining why Admin is completing on behalf of the driver, and a checkbox confirming delivery actually occurred. Allow real photo/signature evidence; require a specific missing-evidence reason if either is omitted. Never manufacture placeholder proof files or invent a driver payment report. Capture only evidence supplied by the operator.

Require a final explicit form submit labeled **Confirm delivered**. Busy state prevents duplicate submission; rejection preserves entered values. After success refresh order/finance status and show the recorded Admin completion details. Escrow release, refunds, recording payments and payment verification remain separate actions.

## Server boundary and history
Create a dedicated completion-exception record tied to an order with immutable actor, timestamp, recipient, reasons, original driver/truck assignment, optional evidence paths and request identity. The table has RLS, leadership-only reads and no client insert/update/delete rights. The RPC requires active Admin/CEO through the existing server-side leadership guard. Drivers, customers, partner roles, suspended leaders and anonymous callers cannot use it.

Validate recipient and reason bounds, confirmation, exact object paths and existence of any supplied files. Lock the order and accept only In Transit, assigned orders. Do not replace an existing normal delivery proof. Handle a committed retry idempotently using the request identity without overwriting evidence or history. Reject a different attempt after completion.

Adapt both existing delivery guards to permit a valid persisted Admin exception while retaining all normal driver proof and payment-reconciliation requirements. This must not become a general switch or client-supplied bypass. Use only persisted, restricted exception evidence; the exception replaces the normal completion evidence requirement, not payment-release checks.

Do not fabricate a driver_trip_payment_results row, payment confirmation or cash receipt. A delivery completed administratively without driver reconciliation remains visibly identified as such and does not automatically authorize releasing escrow. Keep payment amounts, events, review metadata, commission accounting and wallet balances unchanged. Free the truck only when it is still occupied by this trip and there is no conflicting active trip; preserve ownership and any maintenance/suspension state.

## Validation and release
Database tests: active-leader authorization; incomplete/invalid form; missing or unrelated storage files; invalid statuses; regular driver completion still requires full proof/reconciliation; direct Delivered update without proof/exception rejected; exception cannot be inserted/edited by clients; duplicate/repeated completion; atomic rollback; no payment/result/wallet changes; existing assignment preserved in history and conflicting truck usage respected.

Browser fixtures: Orders and Finance entry points, missing-evidence guidance, validation, busy/retry behavior, shared RPC submission, refresh after success, recorded exception display, mobile widths and separate Release action. Fixtures must not complete or release the real order.

Run lint, TypeScript, relevant database/browser regressions and required CI. Apply and verify the additive migration, update the production migration marker only after verification, merge and verify the deployed release. Authenticated manual operation on a real trip remains an operator action after release.

## Implementation choices
Use the existing React frontend, Supabase private storage, PostgreSQL RPC and leadership authorization. Exact SQL table/function naming, component factoring and bounded string limits are implementation details. Do not introduce an additional identity provider, GPS source or payment channel.
