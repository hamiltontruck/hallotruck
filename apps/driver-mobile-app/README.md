# HALLO Driver Mobile App

Independent TypeScript/React client for HALLO drivers. It has its own source root,
launcher, build output, authentication storage boundary, and deployment route. It
does not import or expose Customer, Partner, Admin, or CEO application screens.

## Backend boundary

This client connects to the same existing HALLO Supabase project used by every
HALLO client. It uses the public anon key, authenticated sessions, RLS, existing
RPCs, Edge Functions, Storage, and Realtime rules. Never add a service-role key
to this app or create a separate Supabase project for it.

Copy `.env.example` to `.env.local` and set both values to the existing HALLO
project:

```dotenv
VITE_SUPABASE_URL=https://YOUR_EXISTING_HALLO_PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_EXISTING_HALLO_ANON_KEY
```

`VITE_SUPABASE_FUNCTIONS_URL` is optional; the app derives it from the project
URL when omitted.

## Driver workflow

- Driver login/signup with the existing exactly six-digit signup PIN contract
- Session restoration plus database-backed Driver role and `driver_status` checks
- Driver and vehicle onboarding, private document uploads, and verification state
- Available jobs, compatible truck selection, and authorized job acceptance
- Assigned/active trip, server-backed status transitions, GPS queue, and Realtime
- Delivery proof, payment-result reporting, and trip completion
- Wallet, deposit, commission, settlement/payment visibility
- Driver profile, vehicles, documents, and verification updates

The workflow reuses existing contracts including `get_available_jobs`,
`driver_available_trucks_for_order`, `claim_order_with_truck`,
`driver_save_vehicle_profile`, `driver_finish_trip`, and the existing financial
summary/payment contracts. No database schema or production data is changed here.

## Web commands

```bash
npm install
npm run dev
npm run typecheck
npm test
npm run build
```

## Capacitor Android

The Capacitor Android project is checked in at `android/` so local and CI builds
use the same native configuration. The sync command installs the HALLO Driver
launcher icon and preserves coarse/fine location permissions required by GPS.

```bash
npm run android:sync
```

If you intentionally regenerate the native project, run `npm run android:add`
before syncing, then review and commit the generated Android changes.

The icon source is `public/driver-app-icon.png`. The sync command installs it as
the Android adaptive, round, and legacy launcher icons. It also appears as the
Driver page favicon. The sync script preserves the native location permissions
after Capacitor updates.

Open the Android project in Android Studio with `npm run android:open`, or build
a debug APK from the app directory:

```powershell
cd android
.\gradlew.bat assembleDebug
```

On macOS/Linux use `./gradlew assembleDebug`. The APK is written to
`android/app/build/outputs/apk/debug/app-debug.apk`. Re-run
`npm run android:sync` after changing web code or the icon.

The Vite build uses relative asset paths so the same output works under the
nested GitHub Pages route and Capacitor's local WebView. The build checks that
all bundled local scripts, styles, and the icon exist before syncing to Android.

The production web route is `/hallotruck/driver-mobile/`.

Driver sessions sign out locally after 30 minutes without trusted pointer, keyboard, wheel or touch activity. Token/GPS refreshes do not extend this deadline. Activity is shared across tabs for the same auth session and survives reloads; focus, visibility and page restore check elapsed time after background suspension. A fresh login receives a new deadline. This browser policy does not replace server token expiry.

The Jobs marketplace uses `get_available_jobs_v3`: matching placed orders are shown newest first. HALLO drivers can accept another order on the same service date after completing or cancelling the previous one. A driver or truck may have only one active accepted/in-transit assignment at a time. Truck compatibility, payment readiness, documents and HALLO/partner isolation still gate visibility; existing truck-selection, claim and daily-assignment guards remain authoritative.

Current assignment policy: [sequential HALLO jobs](../../docs/driver-sequential-assignment.md).
