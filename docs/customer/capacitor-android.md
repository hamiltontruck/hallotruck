# HALLO Shipper Capacitor Android

The current `apps/customer-mobile-app` customer experience is bundled inside an Android WebView. It is separate from the older Kotlin project in `mobile/customer/android`, and from HALLO Driver. No live website is configured as `server.url`.

- Release namespace: `com.hallotruck.customer`. Debug/testing uses **HALLO Shipper Test**, `com.hallotruck.customer.preview`, version 1.0.2 (3), so a legacy app with another signing certificate cannot prevent a fresh test installation.
- Android 8.0/API 26 and newer. Capacitor 8.7.1; Java 21; Node 24.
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

`npm run android:open` opens the project in Android Studio. The existing Android SDK must include platform/build-tools 36. The customer APK uses the existing HALLO production public Supabase configuration, not a service-role key. Production packaging validates the project hostname and public key type. No credentials or keystore are committed.

## Google sign-in

Native sign-in opens a browser Custom Tab, with PKCE enabled in the native Supabase client. Its HTTPS return URL is:

`https://hamiltontruck.github.io/hallotruck/customer-mobile/?native_auth=1`

The isolated Test app uses `?native_auth=preview` and the fixed `com.hallotruck.customer.preview://auth/callback` intent. `App.getInfo()` chooses the proper return URL; arbitrary destinations are rejected.

The published Customer page relays only a bounded authorization code to the fixed `com.hallotruck.customer://auth/callback` Android intent. The native client exchanges the code using its own stored verifier; implicit access/refresh tokens and arbitrary redirect destinations are never relayed. The HTTPS return URL must be allowed in Supabase Auth redirect URLs, alongside the existing Customer web return URLs. Publishing this web callback is required before distributing an APK with Google sign-in.

PIN/email sign-in and registration continue to use the existing Customer role boundary. Password recovery opens the hosted Customer recovery flow so email links never point at Android localhost. Google account consent needs a real account and is not exercised by the automated unauthenticated startup test.

## CI and distribution

`Customer Capacitor Android` validates production configuration, runs Customer tests, syncs all native plugins, runs Android lint/unit tests, assembles the installable debug APK, and runs an Android emulator startup test. That test checks the bundled localhost origin, Android platform, login, information dialog, native Back, and absence of an unsolicited location grant.

The workflow artifact `hallo-shipper-preview-ci-candidate` contains a temporary CI candidate. Its default debug key is ephemeral: do not distribute it for updates. The emulator installs a canonical fixture with an independent signing certificate, confirms a second canonical certificate produces `INSTALL_FAILED_UPDATE_INCOMPATIBLE`, then launches the preview app alongside the fixture. Both fixtures are built in the same job, so no expiring artifact is required. This is a debug-signed build, not a Play Store release. Publishing to Google Play needs a release signing identity and Play Console configuration. Do not ship a private API key or commit signing secrets.

## Persistent test signing

Delivered preview APKs must be re-signed with the same operator-owned private testing key. It stays outside Git; keystores are ignored and must never be committed, cached publicly or attached to public workflow artifacts. The current GitHub connector cannot administer repository signing secrets, so CI candidates are signed privately after download. Release signing and developer identity verification remain owner-controlled.

`tools/android/CustomerPreviewSigner.java` uses Google's `com.android.tools.build:apksig:8.13.0` library. With Java 21 and that official JAR, run:

```sh
java --class-path /secure/tools/apksig-8.13.0.jar tools/android/CustomerPreviewSigner.java candidate.apk HALLO-Shipper-Test-1.0.2.apk /secure/preview.p12 /secure/password-file hallo-customer-preview
java --class-path /secure/tools/apksig-8.13.0.jar tools/android/CustomerPreviewSigner.java --verify HALLO-Shipper-Test-1.0.2.apk
```

Passwords are read from private files and never command-line values. The signer replaces previous signatures, verifies the output, and prints only the public certificate fingerprint. Two independent CI APKs were re-signed and verified with the same certificate during this fix. Keep a secure backup of the private key before relying on preview updates; a lost key cannot update an already installed app. The production release key must be separate.

## Native keyboard layout

Capacitor SystemBars handles system-bar and IME insets (`insetsHandling: native`). MainActivity must not add another keyboard-height margin or consume those insets on the WebView. The previous custom listener subtracted IME height a second time, leaving a large blank area above the keyboard.

The native emulator suite opens real Email and numeric PIN keyboards, checks single keyboard resize and the available login scroll surface, swipes the form, reaches Sign in, and checks height restoration after hiding the keyboard. Before/open/closed screenshots are uploaded.

An intentionally broken legacyKeyboardFixture MainActivity is selected only by customerCanonicalFixture and never by a distributed preview. The smoke script verifies that the old handler fails the height assertion before running the corrected app and signature coexistence checks. Test 1.0.2 uses the same operator-held certificate as 1.0.1, preserving installed app data on update.
