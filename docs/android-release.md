# RoomMate Ledger Android release

The current local APK is [RoomMate-Ledger.apk](../artifacts/RoomMate-Ledger.apk): package `com.roommate.ledger`, version `1.0.5`, Android version code `6`. It is signed with the existing Android debug/development certificate. The SHA-256 is recorded in `artifacts/RoomMate-Ledger.apk.sha256`.

Copy the APK to the phone and install it, then sign in with the same email/username and password used on the website. The API destination is compiled into the app: this APK uses `https://roommate-ledger-api.onrender.com/api/v1`. Pushing code to GitHub or changing Vercel/Render settings does not update an APK already installed on a phone; install this file to get the updated client. The old preview APK is retained and still points to `http://10.0.2.2:8000/api/v1`, which is only useful for an Android emulator reaching a development computer.

## Verified APK

| Check | Result |
| --- | --- |
| Package, version | `com.roommate.ledger`, `1.0.5`, version code `6` |
| Backend | `https://roommate-ledger-api.onrender.com/api/v1` |
| Android ABIs | `arm64-v8a`, `x86_64`, `x86` |
| Minimum / target / compile SDK | 24 / 36 / 37 |
| Internet permission | Present |
| Cleartext traffic | Disabled in the packaged manifest |
| APK signature | v2 verified; certificate matches the previous preview |
| APK archive integrity | Passed |
| Backend secrets in client bundle | None found |
| APK size | 83,871,929 bytes |
| SHA-256 | `f90ceff2425f2fe66d2b85406f5c038c284cfbcba1ce40c1ec6a95d9772c27b8` |

The release build completed successfully and installed/launched on the isolated API 30 x86 emulator. This APK targets the hosted API URL above. The newest Request-to-Pay backend source has not been pushed or deployed, so those new payment routes require a Render backend deployment before production use.

The app stores the refresh token in Android SecureStore. Access tokens remain in memory. Expense data is stored in MongoDB Atlas through FastAPI; the APK contains no Atlas credentials or local ledger database. Authentication requests allow up to 90 seconds for the free Render instance to wake. Financial requests are not automatically resubmitted after a network timeout.

## Changes in this build

- Sign-up asks for email first, then a display name and password. Email is the primary login identity; visible display names can repeat. Existing accounts may continue to sign in with username or email.
- Password fields have show/hide controls. The app includes a forgot-password request flow; the reset link opens the web reset page.
- Home offers room creation and invitation joining when an account has no household. Invitations use email and retain support for legacy usernames.
- Super-admin users have a native administration screen for accounts, rooms, audit events and guarded full-data clearing.
- The payment centre supports requests, accept/reject/cancel, partial payment records, selected method (UPI/bank/cash/other), and recipient confirmation. It records transfers made outside the app; it does not send money.
- Member statements show net position, suggested transfers, related expenses, and settlement history. Existing split, personal privacy, reports/CSV, announcements, and room administration remain connected to FastAPI.

## Verification completed

- Backend regression suite: **59 passed** against isolated test data.
- Web browser end-to-end suite: **11 passed**, including sign-up/login/logout, room creation and invitations, duplicate visible names, password visibility, expense split methods, balance reconciliation, member statements, payment requests with partial payments and recipient confirmation, private expense access, reports/CSV, announcements, responsive navigation and super-admin data clearing.
- Mobile unit/configuration tests: **19 passed**.
- Earlier mobile client integration: **1 passed** against an isolated FastAPI service and disposable MongoDB. It exercised authentication/session rotation, rooms and invitations, split/reversal/balance/settlement, personal-expense privacy, reports/CSV, announcements, room/member administration, and clear-data protection.
- Web/mobile TypeScript checks and the Next.js production build passed; prior web API URL tests passed **16**, and Expo Doctor passed **20/20**.
- Render `/api/v1/health` and `/api/v1/health/ready` both returned success, with the configured `roommate` database ready.
- The previous v1.0.2 APK opened on an emulator, but that emulator had no network. The new v1.0.3 APK has not been installed on an emulator or physical phone, so real-account mobile login remains unverified. No real account credentials or production records were used.

The APK configuration and API-client tests verify that the app targets the hosted service, but they do not substitute for a successful sign-in on a physical phone. If version 1.0.3 shows “Cannot reach the server” on a phone with working internet, collect the installed app version and Render request-log time for diagnosis. Do not send passwords or tokens.

## Password recovery setup

Self-service recovery is implemented in FastAPI and in the web/mobile clients, but the production API will return “Email recovery is not configured” until SMTP is configured on Render. Set `PUBLIC_WEB_URL`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM`, and—if required by the provider—`SMTP_USERNAME` and `SMTP_PASSWORD` in the Render service environment. Keep SMTP credentials on Render; never put them in Vercel or Expo variables. The reset token expires after 30 minutes and can be used once.

## Build and release limits

The local release build completed successfully with Gradle. Its signing certificate is Android’s debug/development key. It is suitable for direct installation and testing, but Google Play publication requires the release signing identity and an Android App Bundle. The working tree changes and this APK are local; they have not been pushed to GitHub or redeployed from this turn. Email invitation delivery and operating-system push notifications while the app is closed are not implemented; announcements notify members in-app while they are active.

Build another APK from the repository root with Node 22.13+, Android Studio JDK and Android SDK:

```powershell
$env:JAVA_HOME = 'C:\Program Files\Android\Android Studio\jbr'
$env:ANDROID_HOME = Join-Path $env:LOCALAPPDATA 'Android\Sdk'
.\scripts\build-android.ps1 -ApiUrl https://roommate-ledger-api.onrender.com/api/v1
```
