# Request-to-Pay and direct UPI settlements

The implementation extends the existing Expo Router client, FastAPI ledger and MongoDB collections. It does not replace authentication, rooms, expense splits or existing settlement endpoints. All production records remain in Atlas. QA uses a separate disposable database.

## Eight screens

| Screen | Native route | Behavior |
| --- | --- | --- |
| Request Money | `/request-money` | Select a real debtor and an amount within the unreserved shared balance; create an idempotent request and notify the payer |
| Incoming Requests | `/incoming-requests` | Paginated incoming/sent requests; real status, confirmed amount and pending amount; open the specific request |
| Request Details | `/request-details` | Members, household, reference, reason, dates, request totals, payer position, payments, attempts, audit; accept, decline, pay, remind or cancel |
| UPI Payment Handoff | `/upi-handoff` | Partial or full exact amount, server-generated reference, recipient's saved UPI details; generic Android `upi://pay` handoff; resume an incomplete attempt |
| Payment Verification | `/payment-verification` | Submit the matched UTR; sender sees pending; recipient checks receipt and confirms/rejects; failure/cancellation/correction actions and audit |
| Settlement Success | `/settlement-success` | Server-confirmed status and remaining household payable; request balance is displayed separately; a pending or reversed record cannot show confirmed success |
| Member-wise Balance | `/member-balances` | Current net ledger totals, real member names, statement links and available request/pay actions |
| Settlement History | `/settlement-history` | Paginated participant-only payments and unposted attempts, status filters, failure/cancellation/reversal history and details |

Open **Payments → Request, pay and verify** to enter the workflow. Home payment-request actions and in-app notifications also link into request details. The five existing bottom tabs remain unchanged.

## Matching and verification

Amounts use integer paise. An expense of 33,800 paise split among four people assigns 8,450 paise each. A matched 5,000-paise payment leaves the payer's balance at **−8,450 while pending**, and **−3,450 after the recipient confirms**. Other members retain their own balances.

Two different totals are intentional:

- A request for ₹50 becomes complete when its matched ₹50 payment is confirmed, while the payer can still owe ₹34.50 on the room ledger.
- A request for the full ₹84.50 becomes partially paid after a matched ₹50 confirmation, with ₹34.50 left on that request.

The server validates the authenticated sender, room, receiver, exact amount, attempt ID and request ID. Unique indexes cover settlement attempt IDs, normalized UTR hashes and financial idempotency keys. A retry returns the original record; mismatched payloads cannot reuse the attempt. UTR uniqueness remains enforced after a reversal.

A UPI app launch, callback, sender-supplied status or typed UTR never marks a payment complete. The recipient must check the receiving account, amount and UTR against the actual transfer. Bank/provider verification and bank ownership lookup are not connected; saved receiving details are explicitly **owner-confirmed**, not bank-verified. An unrelated bank transfer cannot update the ledger by itself, and a payment attached to a different request cannot increase this request's paid total. Without a bank integration, the system cannot independently prove a submitted UTR represents a real transfer; receiver confirmation is the reconciliation authority.

The app sends a generic UPI link rather than selecting a particular vendor package. Installed compatible apps, such as Google Pay, PhonePe, Paytm and BHIM, can handle that intent; the device's chooser/default app and the bank determine availability. A bank app may reject a handoff. No unsupported provider verification, app-install detection, P2P collect API or background payment success is claimed. [Google's official integration documentation](https://developers.google.com/pay/india/api/android/in-app-payments) also distinguishes app handoff results from provider verification.

## Failure, cancellation and reversal

- An unsubmitted attempt can be cancelled or marked **failure reported by sender**. Neither operation affects balances or cancels/refunds a bank transfer.
- An accepted request cannot be cancelled while it has an active handoff or pending payment. Resolve those first.
- The recipient alone can confirm or reject a pending receipt. The sender can cancel a pending ledger record. Confirmed records cannot be silently edited.
- Either participant can request a settlement correction with a reason. The other participant must approve or reject the exact reversal request ID. Self-approval and stale approvals are rejected.
- Approval changes that settlement's ledger status to `reversed`. Its original amount, UTR, reference and confirmation timestamp remain in history, alongside the reason and both actors. Balance and request totals are recomputed from confirmed entries. This corrects the ledger; it does not refund a bank transfer.
- Expense reversal remains separately auditable. Receipt confirmation rechecks the current debtor and creditor positions, so an obsolete pending record cannot over-settle a reversed expense.

Existing settlements are room-level net payments. Legacy data has no allocation to individual expense shares; no fabricated per-expense settled amount is shown.

## Backend additions

All endpoints remain under `/api/v1` and require authentication and active household membership.

```text
GET  /rooms/{room_id}/payment-requests/{request_id}
GET  /rooms/{room_id}/payment-attempts/{attempt_id}
GET  /rooms/{room_id}/settlements/{settlement_id}
GET  /rooms/{room_id}/payment-history
POST /rooms/{room_id}/payment-attempts/{attempt_id}/fail
POST /rooms/{room_id}/settlements/{settlement_id}/reverse
POST /rooms/{room_id}/settlements/{settlement_id}/reverse/{confirm|reject}
```

Existing request create/list/action, attempt create/cancel, settlement create/confirm/reject/cancel and balance endpoints are reused. The request list adds an optional incoming/sent direction filter. No authentication or financial posting endpoint was duplicated. Detail/history access is limited to the payment participants. Status is derived from the canonical settlement even if an attempt's cached submission status differs.

Existing collections are reused: `payment_requests`, `payment_attempts`, `settlements`, `payment_profiles`, `notifications`, `audit_logs`. Corrections are versioned by their embedded reversal request ID and retain decision history. Room leases serialize financial writes across API workers; indexes prevent duplicate posting. New response fields require no financial history migration.

## Implementation files

- `apps/mobile/src/settlement-flow.tsx`: eight functional screen components.
- `apps/mobile/src/workflow-hooks.tsx`: authorization/room guards, focused foreground polling, stale-response protection on navigation, shared action/error state.
- Eight native route files under `apps/mobile/app/`, plus root stack and Payments/Home/Activity/notification integration.
- `apps/mobile/app/sign-in.tsx`, root stack, session and Profile: a unique public sign-in route, protected routes and account-scoped navigation state prevent blank logout screens and returning to another member's protected screens.
- `packages/api-contract/workflow.ts`: shared workflow response types and precise status labels.
- `backend/app/api/v1/payments.py`: authorized details, matched state, history, failure and two-party reversal.
- `backend/app/api/v1/ledger.py`: request summaries, direction filtering, reservation checks and notifications; existing ledger posting remains authoritative.
- `backend/tests/test_settlement_workflow.py`: exact ₹84.50/₹50 example, mismatches, duplicates, other-member isolation, cancellation, failure and reversal authorization.
- `scripts/android_workflow_qa.py`: installed Android app workflow with isolated API/database checks and screenshots.
- `apps/mobile/tests/upi-fixture/` and `scripts/build-upi-fixture.ps1`: separate emulator-only UPI Intent handler that moves no money and emits no fake bank-verification callback.

## Reproduce Android QA

With Node 22.13+, Android Studio JDK/SDK and the Python environment installed, run from `C:\Boys_Expence`:

```powershell
$env:QA_API_PORT = '8100'
npm run qa -- --skip-backend --serve-native
```

In another terminal:

```powershell
.\.venv\Scripts\python.exe scripts\android_workflow_qa.py --seed-only
$env:JAVA_HOME = 'C:\Program Files\Android\Android Studio\jbr'
$env:ANDROID_HOME = Join-Path $env:LOCALAPPDATA 'Android\Sdk'
.\scripts\build-android.ps1 -ApiUrl http://10.0.2.2:8100/api/v1 -ArtifactName RoomMate-Ledger-QA.apk
.\scripts\build-upi-fixture.ps1
# Start an Android emulator, then:
.\.venv\Scripts\python.exe scripts\android_workflow_qa.py --serial emulator-5554
```

The script refuses production APIs, non-test database names, physical devices and APKs without the isolated QA API address. It signs in as both members through Android UI, creates a request, opens the generic intent handler, submits a UTR, checks unchanged pending balances, confirms as receiver, checks the success screen and ₹34.50 balance, verifies unchanged third-member debt, opens history and tests Android back navigation. QA credentials and screenshots live under ignored `artifacts/`. It never makes a funded transfer.

Build the installable hosted-backend APK separately:

```powershell
.\scripts\build-android.ps1 -ApiUrl https://roommate-ledger-api.onrender.com/api/v1
```

Deploy the changed backend before using the new APK workflow. The hosted API readiness check returned `ready` for `roommate`, but its deployed OpenAPI schema does not contain the new payment-attempt or request-detail routes. Evidence is in `artifacts/request-to-pay-hosted-check.json`. Source changes do not update Render or an APK already installed on a phone. Direct installation uses the existing development signing identity; Play Store publication needs production signing. Real funded transfers in each banking app and production provider credentials remain external validation/setup.

Review and deploy the local source from PowerShell:

```powershell
git status --short
git add apps backend packages scripts docs .env.example README.md render.yaml
git diff --cached --stat
git commit -m "Implement verified request-to-pay and UPI settlement workflow"
git push origin main
# Wait for Render to deploy that commit successfully, then:
Invoke-RestMethod 'https://roommate-ledger-api.onrender.com/api/v1/health/ready'
```

Render must deploy this repository's backend. Keep `MONGODB_URI`, `MONGODB_DATABASE=roommate`, JWT/bootstrap secrets and any SMTP credentials on Render. The native APK needs only the public HTTPS API base. This workflow adds no secret Expo/Vercel environment variables and no bank/provider credentials are shipped in the client.

## Current verification

Backend regression tests: **70 passed** with the default isolated test database. The new regression covers rejecting a duplicate UTR and then accepting a corrected UTR under the same idempotency key. Native API/session tests: **19 passed**, and native TypeScript passed.

Android API 30 x86 emulator testing passed all eight request-to-settlement screens and the balance-matching scenario: A owes B ₹84.50; a pending ₹50 request leaves ₹84.50 outstanding; recipient confirmation changes it to ₹34.50; unrelated member balances remain unchanged. Direct ₹10 payment tests covered cancellation, sender-reported failure, duplicate UTR rejection, corrected UTR retry, pending status without balance mutation, recipient confirmation, and two-party reversal. Reversal restored the balance to ₹34.50 while the original ₹50 request remained settled. Logout and protected deep links were checked for both participants. Results and screenshots are under ignored `artifacts/` (`android-workflow-results.json`, `android-direct-ui.log`, `android-reversal-ui.log`, `android-workflow-*.png`). The emulator-only QA APK checksum is recorded in `artifacts/RoomMate-Ledger-QA.apk.sha256`.

The installed UPI handler was an isolated no-transfer fixture; no bank transfer or provider verification was performed. A real device with compatible UPI applications and a real recipient account still needs a controlled end-to-end handoff test. The QA APK is emulator-specific and is not a release APK. Production use still requires deploying the new backend routes to Render; the hosted API schema was previously found not to contain them. No source changes have been pushed or deployed.
