# Customer Home refresh

The existing Customer V4 blue palette and navigation remain. Home now leads with a localized booking hero, a current-order card and four working shortcuts. Support remains a direct action; the misleading My Quotes shortcut (which opened Orders) is removed. The separate English-only marketing banner is replaced by localized hero copy.

The current-order card prioritizes in-transit, accepted, then placed orders across the returned customer-owned orders. It does not discard an older active trip just because three newer orders were delivered. Tracking receives that exact order ID. Recent orders remain the latest three. No GPS status, delivery promise or payment balance is invented.

Loading failures show a localized error and retry action instead of the empty-account message. Existing customer session validation, ownership filtering, payment records and booking flow are unchanged.

Validation: Customer unit/contract suite, typecheck, production build, and React/Chromium fixture coverage in English, Afaan Oromoo and Amharic at 320/390/430/768px. Browser checks cover exact tracking target, booking and utility navigation, failed reads/retry, empty accounts, touch targets and horizontal overflow. Fixtures do not establish authenticated production account behavior.
