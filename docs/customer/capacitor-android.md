# HALLO Shipper Capacitor Android

The current `apps/customer-mobile-app` customer experience is bundled inside an Android WebView. It is separate from the older Kotlin project in `mobile/customer/android`, and from HALLO Driver. No live website is configured as `server.url`.

- Release namespace: `com.hallotruck.customer`. Debug/testing uses **HALLO Shipper Test**, `com.hallotruck.customer.preview`, version 1.0.6 (7), so a legacy app with another signing certificate cannot prevent a fresh test installation.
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

Android 1.0.3 (4) uses AndroidX Credential Manager and Google's native Sign in with Google account picker. It does not open Edge/Chrome or load Google login inside the WebView. A cancelled picker returns to the existing signed-out form; errors do not fall back to a browser. Web Google OAuth remains unchanged. Unsupported native platforms fail without opening a browser.

The app-local Capacitor plugin `HalloGoogleSignIn` requests a Google ID token with the HALLO Web OAuth client audience:

`203556584043-1dqqr9sjvkad6pbt0iq57irmf2jjgje3.apps.googleusercontent.com`

This is a public client ID, not a client secret. Each attempt generates a fresh random nonce. Google receives its SHA-256 digest; Supabase `signInWithIdToken` receives the original nonce and validates the returned identity token before establishing the existing Customer session. Customer role checks and new-account onboarding remain in the existing auth boundary. Tokens and nonces must not be logged, added to URLs, sent to diagnostics or saved by the native bridge. An in-flight native picker is limited to one request and is cancelled on Activity destruction.

### Required Google Cloud configuration

In **HALLO Logistics OAuth** (`hallo-logistics-oauth`), create an OAuth **Android** client for each distributed signing identity. Register the exact Android package and the SHA-1 fingerprint of the certificate that signs the distributed APK. Registering the CI runner's temporary debug certificate does not configure the operator-signed app. Keep the existing Web client and Supabase callback; this change requests ID tokens for that existing Web client audience and does not replace Supabase provider settings.

The previously delivered **HALLO Shipper Test 1.0.2** APK was signature-verified locally; its public signing identity is:

- Package: `com.hallotruck.customer.preview`
- SHA-1: `55:80:E4:71:05:46:41:6B:A9:F8:DA:2D:94:C1:E4:81:60:B0:C5:7A`
- SHA-256: `51:D3:6B:45:E2:5F:5A:87:3B:AC:DA:50:73:89:2D:4A:7F:A8:93:68:00:84:6B:94:B6:E5:0F:90:C5:BF:39:A6`

A new preview APK must be signed with that same operator-owned key for these values and in-place updates to remain valid. Release package `com.hallotruck.customer` needs its own production signing certificate registration; do not assume the preview fingerprint applies. Google Play builds use the Play app-signing certificate. Google Play services must be installed and usable on the test device.

After registration and propagation, test an actual account on the signed Android APK: picker cancellation, successful returning-account sign-in, new Customer onboarding, wrong-role rejection and signed-out retry. Automated token-bridge tests use synthetic credentials; they do not prove Google Console configuration or account consent. CI compiles/lints the native plugin and runs the existing native UI regression suite. Real Google authentication requires a configured signing identity and device account.

Google OAuth **brand verification** and browser-visible Supabase domains are separate configuration work. Changing native sign-in does not verify branding or hide the backend URL from web network tools. Keep the owner Search Console tag on the homepage.

### Compatibility with older APKs

The existing hosted HTTPS-to-app PKCE callbacks remain available for older APKs. Their bounded authorization-code relay still accepts only the fixed production/preview Android destinations. New Android sign-in does not use that browser handoff. PIN/email sign-in, registration and hosted password recovery keep their existing behavior.

## Optional fingerprint app lock (Android 1.0.4)

Profile includes **Fingerprint app lock**, default OFF. It protects an already signed-in Customer's app surface when returning from the background or starting the app. It is not a new account login method or a credential vault: Google/email authentication, Customer role checks, existing Supabase session storage and the thirty-minute idle sign-out remain unchanged. Browser users do not see this setting.

The app uses AndroidX BiometricPrompt with `BIOMETRIC_STRONG`. Android verifies an enrolled strong biometric (fingerprint or supported strong face authentication). The app never reads or stores biometric templates, passwords, PINs, or an additional session token. Only an account-specific ON/OFF preference is persisted in app-private preferences; a successful unlock is kept only in native memory and cleared on pause/destruction.

Turning ON or OFF requires a successful system biometric prompt. Cancellation, failure, a background transition during a prompt, or unavailable hardware cannot unlock the protected app surface. React hides the existing app content from interaction and accessibility while locked, retaining booking state in memory. This is a local UI privacy lock, not a replacement for OS screen lock or encryption of existing session storage.

If biometrics are unavailable, **Sign out and use Google/email** signs out the current Supabase session first, then clears that account's local biometric preference. It never disables the preference while leaving the same authenticated account visible. An expired/revoked server session still requires normal authentication; biometrics do not restore it. The setting is independently scoped to the signed-in account and phone.

Device acceptance must cover setup with an enrolled fingerprint, cancelled ON/OFF prompts, lock on background and cold start, successful unlock, unavailable/removed enrollment, sign-out recovery, account switching and existing session expiry. Browser fixtures mock the native biometric service and do not prove fingerprint hardware authentication. The emulator checks actual plugin registration, default state and rejection of invalid account requests without requiring an enrolled fingerprint.

## Tracking contact controls

Tracking preserves bottom-navigation clearance in the scrolling page so both Call and Chat can be reached above the navigation. The chat backdrop is above the four-tab navigation (1200 versus 1100), allowing the composer and Send button to receive real pointer input. Browser fixtures include the actual four-tab navigation CSS and check elementFromPoint hit targets, not just input bounding boxes. Chat's message row can shrink within the visible app viewport while its composer remains accessible with the keyboard. Browser fixtures cover contact hit targets and message submission at 320, 360, 390 and 430px and a reduced viewport.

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
