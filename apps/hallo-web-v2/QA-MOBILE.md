# Web V2 browser QA

1. Run `npm ci`, `npm run typecheck`, `npm run lint` and `npm run build` without live configuration.
2. Install Playwright Chromium or set CHROMIUM_PATH to a compatible local Chromium executable.
3. Start `npm run preview -- --host 127.0.0.1 --port 4173 --strictPort`.
4. In another terminal run `npm test`. Screenshots are written to qa-evidence.

The public suite covers the language selector, mobile menu, tracking handoff, registration form, protected navigation, support, console errors and production admin exclusion. The customer suite builds a temporary local bundle and intercepts network requests on reserved invalid domains. It uses a test session with empty records to exercise the responsive workspace, then denies wrong-role and mismatched ownership responses. Both suites cover 320, 360, 390, 412, 430, 768, 1024 and 1440 CSS pixels in EN, OR and AM.

Before approval use an authorized nonproduction HALLO project with two separate customer accounts. Verify registration and session expiry, cross-customer RLS and storage denial, receipt expiry, notification ownership, pricing changes, duplicate submission, real route geometry, GPS timestamps, profile persistence and platform-specific mobile zoom. The isolated tests do not establish those properties.
