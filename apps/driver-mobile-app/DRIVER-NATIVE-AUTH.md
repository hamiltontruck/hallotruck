# Driver Android sign-in and app lock

Android Google sign-in uses Credential Manager, the existing public HALLO Web OAuth audience and Supabase ID-token authentication. The app never stores a Google client secret. Browser deployments keep the existing OAuth redirect. Native Google cancellation or error never falls back to an external browser.

DriverAccess still requires the database role `driver` and status `approved` for the workspace. New Google accounts complete their Driver profile and verification; this feature cannot approve a Driver or turn a Customer into a Driver. Existing thirty-minute idle expiry remains active.

The Profile fingerprint switch is OFF by default. An enrolled Android strong biometric is required to enable, disable or unlock it. Only a per-account enabled flag is persisted by the native plugin. Backgrounding or restarting locks an enabled account; cancellation leaves it locked. Trip components remain mounted to retain drafts, but their content and body-mounted delivery-proof dialogs become hidden and inert. Signing out is available as recovery and completes Supabase local sign-out before forgetting the preference. Google/email sign-in remains the authentication method.

## Preview certificate

HALLO Driver Test 1.0.1 (2) installs alongside the original Driver app because the original signing identity is not available in this workspace. The preview application ID is `com.hallotruck.driver.preview`; release application ID remains `com.hallotruck.driver`.

Create an Android OAuth client in the existing HALLO Google project with this preview application ID and the distribution certificate SHA-1:

`53:8E:90:AC:FB:FD:9E:D4:24:3F:73:10:EF:F9:21:47:F8:90:EB:30`

Certificate SHA-256:

`3C:E2:A0:9E:9B:7F:56:B3:E8:7C:AB:E1:1A:4D:01:74:E0:31:C4:89:86:1F:5A:A4:1A:F3:AF:C8:D6:07:EB:3E`

The persistent encrypted preview signing key is operator-held and is never checked into Git or bundled in the APK. CI produces a debug candidate; distribute only after signing it with the documented persistent preview certificate and verifying APK signatures, package/version, production backend and unchanged payload. Default CI debug certificates are not the distribution identity. Keep a secure backup of the key for subsequent preview updates. Do not uninstall the original Driver app to install this preview.

## Validation

Driver workflow tests and typecheck run before the Android build. Browser fixtures exercise the actual login component, native cancellation/rejection, web OAuth, actual role/approval gate, and the fingerprint gate in English, Afaan Oromoo and Amharic including stale background completion, account isolation, portal masking, retained drafts and sign-out ordering. These mock the platform and backend and cannot prove hardware authentication.

An API 35 emulator checks the bundled local login, actual native plugin registration, invalid nonce/account rejection, default disabled lock and lack of unsolicited location permission. Final acceptance needs a physical Android device: register the preview OAuth client, install the signed APK, sign in with Google without Opera/Chrome, confirm pending/suspended users cannot access jobs, then test Profile fingerprint ON/OFF, cancellation, background/resume, process restart and sign-out recovery. Check that trip, wallet and GPS behavior remains unchanged.
