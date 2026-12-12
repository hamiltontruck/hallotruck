# HALLO Shipper Capacitor Android

The current `apps/customer-mobile-app` customer experience is bundled inside an Android WebView. It is separate from the older Kotlin project in `mobile/customer/android`, and from HALLO Driver. No live website is configured as `server.url`.

- Application: HALLO Shipper, `com.hallotruck.customer`, version 1.0.0 (1).
- Android 8.0/API 26 and newer. Capacitor 9.2.0; Java 21; Node 24.
- The HALLO Shipper branding master supplies adaptive, round and legacy launcher icons and the Android splash.
- Optional foreground location is requested only when the customer chooses My Location. Manual address search remains available. There is no background location permission.
- Android Back closes the active information dialog, backs through the visible booking step, returns other customer pages to Home, or minimizes Home/login. It preserves the booking draft.
- WebView margins follow system bars, display cutouts and the keyboard. Backups and cleartext network traffic are disabled. Receipt/photo selection uses the system file picker.

## Build

From `apps/customer-mobile-app`:

```sh
npm ci
npm run android:sync
cd android
./gradlew testDebugUnitTest lintDebug assembleDebug
```

`npm run android:open` opens the project in Android Studio. The existing Android SDK must include platform/build-tools 37. The customer APK uses the existing HALLO production public Supabase configuration, not a service-role key. Production packaging validates the project hostname and public key type. No credentials or keystore are committed.

## Google sign-in

Native sign-in opens a browser Custom Tab, with PKCE enabled in the native Supabase client. Its HTTPS return URL is:

`https://hamiltontruck.github.io/hallotruck/customer-mobile/?native_auth=1`

The published Customer page relays only a bounded authorization code to the fixed `com.hallotruck.customer://auth/callback` Android intent. The native client exchanges the code using its own stored verifier; implicit access/refresh tokens and arbitrary redirect destinations are never relayed. The HTTPS return URL must be allowed in Supabase Auth redirect URLs, alongside the existing Customer web return URLs. Publishing this web callback is required before distributing an APK with Google sign-in.

PIN/email sign-in and registration continue to use the existing Customer role boundary. Password recovery opens the hosted Customer recovery flow so email links never point at Android localhost. Google account consent needs a real account and is not exercised by the automated unauthenticated startup test.

## CI and distribution

`Customer Capacitor Android` validates production configuration, runs Customer tests, syncs all native plugins, runs Android lint/unit tests, assembles the installable debug APK, and runs an Android emulator startup test. That test checks the bundled localhost origin, Android platform, login, information dialog, native Back, and absence of an unsolicited location grant.

The workflow artifact `hallo-shipper-capacitor-debug` contains the APK for device testing. This is a debug-signed build, not a Play Store release. Publishing to Google Play needs a release signing identity and Play Console configuration. Do not ship a private API key or commit signing secrets.
