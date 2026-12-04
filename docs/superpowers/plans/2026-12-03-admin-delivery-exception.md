# Admin Delivery Exception Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Active Admin/CEO can explicitly attest delivery from Orders and Finance with an immutable exception record, without releasing payment.
**Architecture:** A restricted PostgreSQL RPC records the exception then transitions the order atomically. Both current proof/reconciliation guards accept only this persisted exception or the unchanged normal proof workflow. One React form and service are reused by Orders and Finance controls.
**Tech Stack:** React/TypeScript, Supabase PostgreSQL RPC/private Storage, PGlite fixtures, Chromium/Playwright.
**Spec:** `docs/superpowers/specs/2026-12-03-admin-delivery-exception-design.md` (approved by user).

## Global Constraints
- Normal driver completion remains available with its required receiver, photo, signature and payment reconciliation.
- Never manufacture placeholder proof files or invent a driver payment report.
- Keep payment amounts, events, review metadata, commission accounting and wallet balances unchanged.
- This feature does not complete the particular live order merely by being deployed.
- Preserve ownership and any maintenance/suspension state.

## Review Focus
- Retry after a lost successful response preserves the original completion and uploads; Task 1/2 test same request and conflicting retry.
- A suspended leader or forged client audit insert cannot bypass proof guards; Task 1 tests role/privilege boundaries.
- Optional photo/signature may point outside the order or not exist; Task 1 tests all path/object combinations.
- A truck may have another active trip or become unavailable for maintenance; Task 1 tests conditional release and preserved driver ownership.
- Switching order or RPC failure must preserve input and avoid stale status in Finance; Task 2/3 browser tests pending/cancelled reads and success refresh.

### Task 1: Audited server exception
**Files:** new migration `*_admin_delivery_completion_exception.sql`; new `scripts/admin-delivery-completion-db-test.mjs`.
**Interfaces:** `public.admin_complete_delivery(p_order_id uuid,p_recipient_name text,p_reason text,p_missing_evidence_reason text,p_photo_path text,p_signature_path text,p_confirmed boolean,p_request_id uuid) returns uuid`; `public.admin_delivery_completions` contains order, request, actor/time, original driver/truck, recipient, reason, optional evidence and evidence exception reason. RLS restricts reads to active leadership. No client writes.
- [x] Write fixture tests for unauthorized/anonymous/suspended accounts; recipient/reason/confirmation validation; invalid status; missing/unrelated evidence; direct Delivered bypass; existing normal proof; idempotent and conflicting retries; rollback; unchanged money/results; truck release without ownership loss.
- [x] Run fixture and observe missing RPC failure.
- [x] Implement RPC with order/assigned-truck locking, exact evidence existence checks, immutable record, conditional truck status release and no financial DML. Add restricted helper for both existing proof guards; preserve original normal branches.
- [x] Run database fixtures and existing delivery/partner ownership regressions. Commit server task.

### Task 2: Shared form, upload service and history
**Files:** `src/services/admin-delivery-completion.service.ts`; `src/components/admin/AdminCompleteDelivery.tsx`; `scripts/admin-delivery-completion-browser-test.mjs`.
**Interfaces:** `AdminCompleteDelivery({orderId,status,onCompleted})`; service `completeAdminDelivery(input)` uploads optional image files and calls Task 1 RPC, reusing the same request and upload paths after transport failures; loader `getAdminDeliveryCompletion(orderId)` reads one authorized record for history.
- [x] Browser fixture: In Transit button; Delivered history; required recipient/reason/confirmation; missing-evidence explanation; valid photo/signature; exact RPC payload; busy and rejection/retry; unchanged held payment/release state.
- [x] Run fixture red, implement shared component/service, then run green.
- [x] Display actor/time, recipient/reason and missing-evidence explanation from the immutable record. Avoid shared form duplicate submission; preserve fields on errors. Commit UI task.

### Task 3: Orders/Finance integration and release
**Files:** `src/pages/SmartLogistics.tsx`; `src/components/admin/AdminOperationsControl.tsx`; `src/components/admin/AdminPaymentLedgerPanel.tsx`; `src/pages/AdminPaymentReview.tsx`; `package.json`; migration marker.
- [x] Add shared action to Orders Manage Order and Finance Payment Collection/order control; add direct labeled entry in Finance ledger/review that opens the shared flow. Keep existing Release as a separate action with existing guards.
- [x] On completion refresh/close parent controls and refresh Finance/order lists; show completed audit history on reopen. Test entry points and callback behavior with real components and mocked I/O.
- [x] Run TypeScript, lint, focused database/browser tests, full CI/build. Obtain final independent review and resolve findings.
- [x] Apply verified migration, check grants and untouched actual order/payment; update production marker in a separate commit only after verification.
- [ ] Push PR as hamiltontruck, wait for required CI, merge and verify production release and feature assets. Do not complete a real order or release payment while testing.
