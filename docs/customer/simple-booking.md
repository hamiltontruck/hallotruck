# Simple Customer booking

Use the supplied shipment and truck-selection screenshots as visual references: purple booking header, a compact progress indicator, large image-led vehicle cards with clear capacity/selection, map above pickup/destination fields, and a full-width Continue action that stays clear of the content.

Keep Home/navigation, route providers, server pricing, cargo rules, date validation and booking submission intact. Capacities come from the existing vehicle catalog, not numbers drawn in a reference screenshot. Use the three clean supplied Isuzu/HOWO pictures for their corresponding catalog illustrations; retain the remaining catalog assets. No new vehicle class or unverified tipper capacity is introduced.

Vercel's standalone Customer deployment previously returned 404 for shared vehicle assets. The Customer Vite build now copies the canonical vehicle directory into its standalone output; the existing Pages-compatible paths work on both hosts. A build verification compares all packaged image checksums with their canonical sources.

Validation: Customer typecheck/unit tests/build, full authenticated fixture booking journey across three languages/six widths, and a focused browser suite using the real booking/map components with a synthetic renderer/route provider. The focused suite verifies route geometry propagation, map/field/CTA geometry, selection and capacity lock, last-card clearance, compact controls, and three languages at 320×600, 390×844 and 430×900. These are UI fixtures, not live external routing or real GPS tests.
