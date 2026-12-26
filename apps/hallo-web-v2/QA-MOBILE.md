# Web V2 browser QA

1. Run `npm ci`, `npm run typecheck`, `npm run lint` and `npm run build` without live configuration.
2. Install Playwright Chromium or set CHROMIUM_PATH to a compatible local Chromium executable.
3. Start `npm run preview -- --host 127.0.0.1 --port 4173 --strictPort`.
4. In another terminal run `npm test`. Screenshots are written to qa-evidence.

The public suite covers the language selector, mobile menu, tracking handoff, registration form, protected navigation, support, console errors and production admin exclusion. The customer suite builds a temporary local bundle and intercepts network requests on reserved invalid domains. It uses a test session with empty records to exercise the responsive workspace, then denies wrong-role and mismatched ownership responses. Both suites cover 320, 360, 390, 412, 430, 768, 1024 and 1440 CSS pixels in EN, OR and AM.

Before approval use an authorized nonproduction HALLO project with two separate customer accounts. Verify registration and session expiry, cross-customer RLS and storage denial, receipt expiry, notification ownership, pricing changes, duplicate submission, real route geometry, GPS timestamps, profile persistence and platform-specific mobile zoom. The isolated tests do not establish those properties.

## Enterprise upgrade

The desktop and mobile browser suite also covers fleet selection, the interactive shipment guide, support search, order filters, dashboard period controls and mobile input sizes. The intercepted customer suite checks address selection, quote and booking confirmation, tracking map controls, shipment progress, inbox, payment filters and rejection of foreign records. Screenshots named `fixture-*` contain browser test data and are QA evidence.

The owner-only preview uses the existing HALLO GPS QA project with a public client key. Read-only checks confirmed anonymous denial for orders, payments and notifications. The project has zero customer profiles, zero active pricing rules and no deployed Edge Functions. End-to-end customer sign-in, checkout, route calculation, live location, profile persistence, receipt download and two-account privacy require an authorized QA setup with test accounts and service configuration.

The distance calculator calls HALLO pricing for a user-entered road distance and labels its result as an estimate. Confirming a booking still requires backend route and price validation.
