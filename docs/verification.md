# Verification report

## Request-to-pay Android emulator verification - 20 November 2026

Latest workflow verification supersedes the earlier “Android device interaction: Not verified” entries below for the request-to-pay feature. Backend suite: **70 passed**; native API/session tests: **19 passed**; native TypeScript passed. On an isolated API 30 x86 emulator, all eight request-to-pay screens passed with the ₹84.50 → ₹34.50 partial-settlement scenario. Direct payment cancellation, reported failure, duplicate UTR rejection, corrected UTR retry, receiver confirmation, and two-party reversal also passed. Reversal restored the direct-payment amount while preserving the earlier ₹50 request. See [request-to-pay verification](request-to-pay.md) and ignored `artifacts/android-workflow-results.json` / `artifacts/android-direct-results.json`.

The UPI app was a local no-transfer test fixture, so no actual bank transfer or provider verification is claimed. The emulator build is QA-only. Real-device UPI handoff, live service deployment of the added API routes, and production login/financial flow remain to be verified after the backend is deployed. Source remains local and has not been pushed.

## Full-stack QA and Android login follow-up - 16 November 2026

The current local Android release is [RoomMate Ledger v1.0.3](android-release.md), package `com.roommate.ledger`, version code `4`. The packaged app targets the live HTTPS FastAPI API, matches the previous preview's signing certificate, includes both ARM64 and x86-64, and contains no database connection string. Render health/readiness returned success with the Atlas `roommate` database ready.

The latest checks passed: **59 backend tests**, **11 browser end-to-end tests**, and **19 mobile API/session tests**. Web and mobile TypeScript checks and the Next.js production build passed. The Android release build succeeded; APK metadata, API configuration, signature, archive integrity, and SHA-256 sidecar were checked. The 11 browser journeys include signup/login/logout, room creation/invitation acceptance, split calculations and balance reconciliation, member statements, payment requests with partial cash settlement and recipient confirmation, personal-expense privacy, announcements, exports, responsive navigation, and protected admin data clearing.

No real account credentials or production ledger data were used in these tests. A successful login on a physical Android phone was not tested in this run; the previous emulator had no network. Install the new v1.0.3 APK before retesting. Source and APK remain local and have not been pushed or redeployed. Password-reset email still requires SMTP configuration. Other PRD roadmap items—budgets, savings goals, bill/shopping lists, AI insights, provider-backed payment initiation, and push delivery—remain unimplemented; see [implementation notes](implementation.md).

## Hosted Android APK follow-up - 14 November 2026

The user supplied an authenticated production web dashboard, confirming web sign-in works. The old Android APK was inspected and contained the emulator API URL in `assets/app.config`. The app now defaults to the actual Render HTTPS backend, validates public URL configuration, allows longer authentication startup time, and uses version 1.0.1/code 2. Completed settlement badges use the backend's actual `completed` status.

The APK release build passed, with 655 tasks and a 3,338-module Hermes bundle. Direct package inspection verified the Render API, version/package, ARM64/x86-64, SDK metadata, disabled cleartext traffic, no emulator API fallback, no private backend values, ZIP integrity and checksum. Its verified signing certificate matches the old preview. The file is `artifacts/RoomMate-Ledger.apk`; the previous preview is retained as an old emulator-targeted artifact.

All 19 mobile unit/configuration tests passed, TypeScript passed, and Expo's dependency compatibility check passed. A full real-mobile-client integration test against isolated FastAPI and temporary real MongoDB passed household, expense/split/reversal, balance/settlement, personal privacy, report/CSV, announcement/unread, membership/settings and session workflows. Tests did not write real Atlas accounts or ledger records. The actual deliverable APK installed and launched on an isolated emulator; its native login and registration forms reached the hosted API and displayed expected validation responses for empty forms. No real credentials or production accounts were used. Valid-account and full financial tap-through on a physical phone remain unverified. See [Android release report](android-release.md) for exact scope and evidence.

## New production domain CORS follow-up - 14 November 2026

**Latest status:** fresh login and registration probes now pass CORS for both stable production domains and return expected 422 validation errors for empty bodies. The user confirmed the failing browser address is `https://room-jtt3p6vbh-room-810f.vercel.app`; that individual deployment origin still returns preflight 400 and `ORIGIN_REJECTED` 403. Use `https://room-room-810f.vercel.app` for registration and login. The user has not pushed the latest local edits; the working production-origin allowlist was applied independently through Render's environment. Evidence: ignored `artifacts/production-registration-connectivity.json`. No production account was created.

The supplied request log contains 141 successful readiness checks, five rejected refresh preflights and four rejected login preflights. Live probes confirmed that Render permits `https://room-six-murex.vercel.app` but rejects `https://room-room-810f.vercel.app` with preflight 400 and login 403 `ORIGIN_REJECTED`. The new branch and deployment aliases are also rejected. This explains the browser connection error while the database remains healthy.

The Render Blueprint now explicitly permits the two stable production domains. No wildcard origin access was added. The complete backend suite passed **53 tests against temporary real MongoDB**, including successful authentication, cookie refresh, token validation and logout from each allowed production origin, and rejected preflight/login from an untrusted origin. Python lint passed. The live environment now permits both stable production origins; a repository edit alone does not change that running configuration.

The original production website's deployed client now uses the actual Render URL, and its API proxy readiness returns 200. An Edge browser check submitted a nonexistent account and verified an actual login request returned 401 and displayed the invalid-credentials message instead of a connection error. No real credentials, accounts or ledger records were used or created. The new production domain redirects anonymous probes to Vercel login; its authenticated UI and valid account login were not inspected. Successful production account login, dashboard reload and logout remain unverified. Evidence: ignored `artifacts/vercel-new-domain-connectivity.json`, `artifacts/vercel-new-domain-client-routing.json`, `artifacts/production-browser-invalid-login.json` and `artifacts/cors-domain-backend-tests.log`.

## Render deployment follow-up - 14 November 2026

**Latest status:** the user's subsequent manual deployment of `eb94563` succeeded at 20:11 IST. Fresh public checks returned health 200, readiness 200 with database `roommate`, correct OpenAPI identity and login route, expected empty-body login validation 422, and credentialed CORS preflight 200 for the production website. `Test-ProductionApi.ps1` passed without requesting credentials. Earlier startup failure details remain unknown, but the hosted backend is now ready.

At that stage, the Vercel proxy still returned 404 for readiness and empty login requests, and its browser bundle lacked the actual Render URL. Those routing checks are superseded by the successful original-site connectivity checks above. Actual production account login, protected dashboard, browser refresh and logout remain unverified. No production records or credentials were used in those earlier probes. Evidence: ignored `artifacts/render-success-api-probes.json` and `artifacts/vercel-production-client-routing.json`.

The subsequent deployment of commit `eb94563` contains the Atlas and port changes. Its newly supplied log confirms a successful Docker image build and a running service on port 10000, followed by repeated readiness 503 responses and a timeout. This rules out a build failure and confirms port alignment. The startup diagnostic event is missing from the excerpt, so the exact Render database exception remains unknown. A fresh local Atlas connectivity check passed; public backend health/readiness probes timed out. No new application code fix or additional regression run is claimed for this log review.

The supplied dashboard identifies `https://roommate-ledger-api.onrender.com` and shows a failed deployment of commit `a4b612e`. The attached application logs repeatedly return HTTP 503 from `/api/v1/health/ready`; this code requires database connection, indexes and bootstrap to succeed before readiness is enabled. The excerpt does not include the remote database exception. Public health, readiness, OpenAPI and empty login requests timed out from this workspace. No production login success is claimed.

The Docker start command and container health check now honor `PORT`, with an 8000 default for local containers. The Render Blueprint assigns port 10000. Failed initialization logs a sanitized stage, exception type, code and suggested action while keeping readiness at 503. Five regression cases cover invalid credentials, server selection timeout, permissions, index conflicts and bootstrap failure; they verify that private exception text never appears in logs.

The backend suite at that stage passed **52 tests against temporary real MongoDB**. Python lint passed. Docker/Blueprint configuration was checked statically; Docker is unavailable locally, so no local image build or container execution is claimed. The supplied Render logs independently confirm the remote image build. No frontend or Android code changed in that follow-up. See [production deployment instructions](production-login.md) for the Render settings, Atlas outbound allowlist, current service URL and verification commands. Those source changes are deployed as `eb94563`; subsequent public readiness passed. Evidence: ignored `artifacts/render-deployment-backend-tests.log` and `artifacts/render-latest-deployment-probes.json`.

## Atlas-only storage follow-up — 14 November 2026

The updated private credentials passed Atlas authentication. Existing records were backed up and copied to the verified empty Atlas `roommate` database; record counts and expense reconciliation passed. The running app was restarted against Atlas, and readiness reported `{"status":"ready","database":"roommate"}`. The old persistent local MongoDB process was stopped. Normal startup now uses `scripts/atlas-dev.mjs`; the former local-database entrypoint and configuration defaults have been removed. See [Atlas-only storage](atlas-storage.md).

Automated regression checks continue to use disposable test databases, with an explicit environment and restricted database names. They do not write synthetic accounts or expenses to Atlas.

The Atlas-only follow-up passed **47 backend tests**, **9 browser tests**, Python lint, startup syntax checks and a real rejected-local-URI startup check. After the regression tests, every imported Atlas document was compared with the private recovery export and matched, including account password hashes. The website returned HTTP 200, Atlas readiness returned HTTP 200 for `roommate`, and the old local MongoDB port 27018 was closed. Evidence: ignored `artifacts/atlas-storage-verification.json` and `artifacts/atlas-only-qa.log`.

## Production login follow-up

The production-login configuration changes have their own [diagnosis and verification report](production-login.md). The earlier follow-up passed 16 URL/configuration tests, the Next.js production build, 32 backend tests against temporary real MongoDB, the existing 8 browser tests with direct API routing, and the new focused authentication browser test. The Render service URL is now identified, but hosted readiness and successful live browser login are still required; local passing tests do not establish production completion.

Verified on **13 November 2026**, Windows, in `C:\Boys_Expence`. Announcement API checks ran on 12 November; the final web build, browser checks, Android build, and packaging were refreshed on 13 November.

## Completed checks

| Check | Actual result |
| --- | --- |
| Backend unit/API/security/operations tests with isolated mock database | **30 passed** |
| Same backend suite against temporary real MongoDB 8.2.1 | **30 passed** |
| Financial concurrent submissions | 12 simultaneous requests produced one expense and one set of embedded splits |
| Financial example | ₹900 split three ways produced +₹600/−₹300/−₹300; two confirmed ₹300 settlements returned all balances to zero |
| Password/session controls | Argon2id, forced initial change, prior-session invalidation, refresh rotation/replay detection, logout passed |
| Room access and invitations | Wrong recipient, expiry, reuse, outsiders, role permissions, and final admin protection passed |
| Private spending | Cross-user and administrator access denied; room totals exclude personal expenses |
| Monthly dates | Kolkata UTC settlement boundary tests passed |
| Backup/restore | Round-trip into a new database passed; existing/live database overwrite refused |
| Next.js production build | **Passed**, including TypeScript and static generation |
| Edge browser suite | **8 passed** on the final web implementation |
| Browser flows | Bootstrap/password change, room creation, UI invitations, all three split methods, refresh persistence, private editing/deletion, recipient confirmation, CSV download, member announcement posting, recipient popup and bell badge, read acknowledgment, final admin guard, member navigation, offline save failure, retry, and guarded full-data reset |
| Full-data reset | Non-admin, wrong confirmation phrase, and wrong password rejected; valid reset emptied all non-system collections and invalidated the administrator session. UI test used only the temporary synthetic QA database. |
| Announcement permissions and privacy | Active members can post; other active members receive private unread state; the author receives no self-notification; outsider access denied; read acknowledgment changes only the recipient's unread state |
| API contract | OpenAPI snapshot regenerated with 47 paths, including unread announcements, recipient read acknowledgment, and full-data reset |
| Responsive layouts | Checked at 1440, 768, 390, and 320 pixels; no document horizontal overflow; screenshots recorded after data loaded |
| Premium mobile experience | Lavender/purple design tokens, rounded card and control system, safe-area-aware web navigation dock, working center Add action, and More drawer; phone/tablet/desktop navigation and small-screen layout passed browser checks |
| Keyboard dialog behavior | Escape closes dialog; focus management implemented; browser errors checked |
| Shared client money checks | Parser rejects invalid inputs; equal/percentage previews conserve every paisa; zero exact/percentage shares supported |
| Android TypeScript | **Passed** with Expo-aligned TypeScript 6 and React types |
| Expo SDK dependency compatibility | **Dependencies are up to date** |
| Android Metro/Hermes JavaScript export | **Passed** (3337 modules, approximately 5.2 MB Hermes bundle) |
| Expo native project generation | **Passed**, package `com.roommate.ledger` |
| Android release APK | **Passed**, rebuilt with the premium theme, live Home categories/activity, center Add navigation, member announcements, and in-app alerts: package `com.roommate.ledger` 1.0.0, minimum SDK 24, target SDK 36, compile SDK 37; signature verified with the Android debug preview key; ARM64 and x86_64 native code |
| Android artifact | `artifacts/RoomMate-Ledger-preview.apk`; SHA-256 recorded alongside the APK |
| Android device interaction | **Not verified**: the final ADB check reported no attached devices. An earlier emulator attempt stalled before installation; no successful device installation or interaction is claimed. |
| Dependency audits | Web: 0 known vulnerabilities; mobile: 0 known vulnerabilities; Python: no known vulnerabilities reported |
| Private configuration | `.env`, data, backups, tools, native signing files, and test authentication state ignored/excluded |
| Source packaging | Final source ZIP integrity and private-value checks passed; SHA-256 recorded alongside the archive |
| Historical local mode (removed 14 November) | This earlier check used the retired local startup option; normal app storage is now Atlas |
| Historical Atlas connection check (13 November) | Timed out or rejected credentials; superseded by the successful Atlas migration and readiness checks on 14 November above |

## Release verification still required

- **Atlas from the hosted service:** verified on 14 November. Public Render readiness now returns 200 for database `roommate`; no hosted database configuration repair is currently indicated. The earlier remote startup error was not captured.
- **Standalone Android APK and device:** the current `RoomMate-Ledger.apk` uses the verified hosted HTTPS API and passes release build, package inspection, checksum and signature checks. It installed and launched, but emulator login did not reach the host because the emulator lacked an active network. A valid-account sign-in on a physical phone remains unverified. Play Store publication requires the release identity and production AAB.
- **Hosted production:** Render and stable-origin connectivity are verified. The user confirmed successful web sign-in with a production dashboard screenshot. The agent did not use live account credentials to test browser reload/logout. No store publication is claimed.
- **External delivery:** invitation tokens and in-app announcement alerts work. Email invitation delivery and operating-system push while the app is closed are not implemented.
- **Docker runtime:** Docker was unavailable on this computer; the deployment files have not been built under Docker here.

## Evidence and reproducibility

- `apps/web/tests/ledger.spec.ts`: actual browser workflows.
- `apps/web/tests/money.spec.ts`: shared client money invariants.
- `backend/tests/`: unit, API, concurrency, privacy, time boundary, and backup tests.
- `artifacts/dashboard-1440.png`, `dashboard-768.png`, `dashboard-390.png`, `dashboard-320.png`: final data-loaded screenshots (local artifacts, not source fixtures).
- `artifacts/playwright-report/`: browser results.
- `artifacts/android-build.log`, `android-sdk-install.log`: native tooling/build evidence.
- `artifacts/android-announcements-build.log`: Android rebuild containing member announcement posting and native in-app alerts.
- `artifacts/android-premium-build.log`, `android-premium-verification.txt`: successful final premium APK build, package/ABI metadata, signature verification, and checksum.
- `artifacts/atlas-premium-check.txt`: final sanitized read-only Atlas connection result.
- `scripts/qa.mjs`: temporary real-Mongo environment, isolated test databases, service startup and teardown. `--backend-only` runs the real database suite; `--skip-backend` runs browser verification against a fresh temporary stack after an unchanged backend suite has passed.
- `scripts/check_atlas.py`: read-only live connection diagnostic that does not print credentials.
- `scripts/package_release.py`: source archive, SHA-256 checksum, integrity and secret checks.

Third-party Mongo mock code emits Python `utcnow()` deprecation warnings, and the installed Starlette test client warns about its legacy `httpx` adapter. These are warnings, not failed assertions. Application timestamps use timezone-aware UTC.

## Android native status

The mobile design system now shares the lavender/purple palette and card styling. The home screen adds API-backed monthly category totals and recent shared activity; the center Add tab opens the real expense form, and Settle remains available from the Home quick action. The noticeboard remains available to all active members, with native alerts, a Home badge, and per-announcement read controls. Notifications are checked every ten seconds while using the selected room; email and operating-system push delivery while the app is closed are not implemented. Native compilation initially exposed Windows Ninja path limits; the tracked Expo config plugin sets the SDK-supported `expo.android.cmakeObjectPathMax=250` option on Windows, and introspection confirmed fresh generated projects receive it. SDK/NDK archives were verified against official repository checksums. The preview APK is signed with the Android debug preview key. An interrupted NDK directory containing only installer metadata was preserved under `.tools/incomplete-ndk-27.1.12297006`.

The final `assembleRelease` completed successfully after resuming the interrupted build without clearing its native outputs: 655 tasks, 51 executed and 604 up-to-date. `apksigner verify` and `aapt dump badging` passed for the new artifact, and the SHA-256 sidecar was verified against its bytes. The build script now writes that sidecar automatically on future APK builds.
