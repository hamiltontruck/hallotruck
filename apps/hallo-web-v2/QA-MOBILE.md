# V2 mobile visual parity checklist

Source of truth: MagicPath HALLO Web V2 Premium Logistics Landing and Admin/CEO Executive Control Center V2.

Test **both** `/` and `/admin-design` at 320, 360, 390, and 412 CSS pixels.

- [ ] No horizontal overflow or clipped controls
- [ ] Logo, EN/OR/AM selector, navigation and mobile menu accessible
- [ ] Landing hero typography, map illustration and role tabs match MagicPath
- [ ] Admin sidebar opens and closes without covering critical actions
- [ ] Dashboard tables and charts are readable or intentionally horizontally scrollable
- [ ] Keyboard navigation, focus states and minimum touch targets
- [ ] Clearly visible design-only / illustrative-data notice
- [ ] No live-data, revenue, GPS or booking claims without backend verification

Capture screenshots and attach evidence before marking parity PASS.
Netlify V2 preview is independent; do not point the V1 Netlify site at this folder.


## 2026-12-13 — Home QA implementation, pending browser evidence

Branch: `qa/hallo-web-v2-home-magicpath-20261213` (branched ONLY from `feat/hallo-web-v2-foundation`; do not merge or rebase with `main`).

Implementation scope: **Home landing only**. Synced latest MagicPath Home component and CSS; localized navigation, role panels, process, network and closing sections in EN/OR/AM; added four separate role choices (Customer, Driver, Partner, Admin/CEO), with Admin's route pointing only to existing design-only `/admin-design`; added keyboard left/right role selection, escape closing mobile menu, reduced motion respecting scroll, and responsive four-role layout. Existing Admin sample-data concept remains unchanged.

**Validation status:** code changes were made in a QA branch; rendered/browser screenshots and real mobile interaction tests have **NOT** been completed. Do not mark visual parity PASS yet. Netlify Agent Runner could not be used because the connected team reported insufficient credits. GitHub Actions V2 typecheck and build must pass before any preview is approved.

Mandatory checks before approval:
- [ ] GitHub V2 typecheck and isolated build PASS.
- [ ] Browser renders Home at 320, 360, 390, 412, 430, 768 and 1024px, no horizontal overflow.
- [ ] EN/OR/AM all sections, slide titles, and role cards visually verified.
- [ ] Mobile dropdown toggle, keyboard Escape, focus order and keyboard arrow navigation between role tabs.
- [ ] Hero slider manual interaction and reduced-motion behavior.
- [ ] Admin/CEO preview remains accessible at /admin-design, with only sample data shown.
- [ ] Netlify deploy preview is nonproduction, private, and does not expose backend production data.
- [ ] No changes to V1/V4, production database, main, Supabase or live deployment.

Do not merge, publish, or claim full QA PASS without browser test evidence and user approval.
