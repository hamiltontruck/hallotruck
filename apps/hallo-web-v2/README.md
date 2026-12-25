# HALLO Smart Premium Web V2

Run `npm ci`, then `npm run dev` in this directory. The app uses hash navigation so a static host can serve every customer route. The admin design remains development-only.

Supply the authorized QA project's public Vite settings at build time through the environment. Use `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and `VITE_MAPTILER_KEY`. Never put privileged credentials in a Vite build. Without Supabase settings the public site works and authentication is disabled.

The customer workspace checks the authenticated user, customer role and record ownership. Supabase RLS and function authorization remain the security boundary. Receipt links expire after five minutes. Payment summaries group ledger events separately. A submitted payment does not imply settlement.

Address search uses MapTiler. Pricing uses quote-route and calculate_transport_quote_v2. Confirmation uses customer-booking with a request UUID and expected quote. This function recomputes the route and price and currently invokes customer_create_booking_v1. Its public body does not accept service dates. Only same-day orders are offered. Tracking polls customer_get_live_trip every 30 seconds and displays a planned HGV polyline with the timestamped GPS fix when available.

See [browser QA](QA-MOBILE.md) for reproducible checks. Do not connect QA to production or merge without owner approval.
