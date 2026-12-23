# Admin order schedule and dispatch visibility

Orders shows service date separately from the immutable creation timestamp. Manage Order loads current service date, verified payment eligibility and the latest 20 date changes for that order. Before assignment, an active Admin/CEO may change a quoted/placed order's service date to today or later in Ethiopia, with a 5–500 character reason. Assigned, in-transit, delivered and cancelled orders cannot be changed by this action. History stores actor, time, old/new dates and reason, is read-protected to active leadership and cannot be rewritten. A stale expected date rejects conflicting updates; an identical committed retry returns its prior audit entry.

Saving refreshes canonical Orders data and stays in Manage Order so the Admin can then select a truck and driver. It changes neither original creation time, payment method/ledger, nor assignment/status. The existing server payment and eligibility guards remain authoritative. Assignment is visibly disabled while eligibility is loading or Bank/Telebirr is not fully verified. The form explains why such an order is absent from available driver jobs. Quoted/placed orders are in Orders; Active trips requires assignment.

## Confirmed production case

HT-2026-89C2EC was placed, unassigned, service date 2026-11-24, selected Bank/Telebirr, unpaid ETB 93,450, with zero payment records. `order_payment_ready_for_dispatch` returned false. The available-job function filters through that payment guard; the assignment trigger rejects it for the same reason. The past service date is not the predicate hiding this order. Abiyu Nagash was approved, had no other active trip, and his available Isuzu 5 Ton 3-44641 matched type/capacity and passed document checks.

No live order is rescheduled, paid or assigned as part of implementation/testing. The operator chooses the actual new service date; Finance must verify genuine Bank/Telebirr payment separately.

## Verification

PGlite tests exercise authorization including suspended/non-leadership users, past dates, assigned/completed status, stale updates, committed retries, audit RLS/immutability, and unchanged money/assignment. Browser tests run the real component/service with external I/O mocked, cover error/input retention and refresh, and check built CSS at 320/390/430/768px. Actual Orders integration tests cover save then assign when payment permits, and save while assignment remains blocked for unpaid Bank/Telebirr. Existing delivery entrypoints and full business regression are also run.

## Permission correction

Production kept `order_payment_ready_for_dispatch` revoked from direct authenticated calls. The first UI incorrectly called that internal helper, so its mocked browser tests missed the actual grant boundary. The correction adds `admin_order_dispatch_ready`, guarded by the existing authoritative active-leadership check, and leaves the internal helper inaccessible. The regression now executes as the authenticated database role with the internal helper revoked, verifies Admin success/non-leadership denial, and has browser I/O explicitly deny the old call.

HT-2026-7FE1EF is a different, cash order with a null service date. Legacy available loads can show it; V4 deliberately requires a service date. Manage Order now explains this and its existing audited reschedule action accepts a previously null date. No service date or assignment is invented for either live order.
