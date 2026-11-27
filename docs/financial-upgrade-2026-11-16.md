# Financial upgrade — 16 November 2026

This report covers the financial upgrade. The subsequent [Request-to-Pay workflow report](request-to-pay.md) records the eight Android screens, settlement matching, corrections and newer verification results. Older release reports describe earlier APKs. Source changes are local until committed and pushed; this work has not deployed Render or Vercel.

## Accounting audit

`scripts/audit_ledger.py` read Atlas without changing records. All three rooms passed integer amount, split reconciliation, and zero-sum balance checks. Suggested payment totals equalled outstanding payables. The four-member room's stored expense has four equal shares; its payer comes from the stored `paid_by` field, independently of its creator.

The canonical ledger remains the existing immutable shared expense documents with embedded splits, confirmed settlement documents, and reversal status/reason. No duplicate `expense_splits`, `settlement_requests`, or synthetic `ledger_entries` collections were introduced. Personal spending never contributes to shared balances.

Net settlement suggestions can offset obligations across several expenses and can nominate a recipient different from one original payer. Screens label that allocation clearly and preserve original expense shares. Existing settlements have no per-expense allocation. The application therefore displays room-level settlement tracking rather than inventing an amount paid against each individual expense.

Financial writes acquire a bounded MongoDB room lease across API workers. Unique idempotency indexes prevent duplicate posting. Active requests, pending settlement records, and active payment attempts reserve capacity. Confirmation rechecks the current debtor and creditor balances, including changes caused by reversals.

## Implemented screens and behavior

| Area | Web and Android behavior |
| --- | --- |
| Home | Separate payable and receivable member lists, clickable totals and member statements, private monthly spending, payment requests, and links to activity |
| Shared expenses | Real payer, selected-member shares, detail screen, category/paid-by/member/status/date/search filters; auditable reversal retained |
| Member statement | Paid/share/net totals, payable and receivable transfers, completed/pending payment totals, requests, paginated transactions and status/type filters |
| Personal finance | Private details, CRUD, notes, cash/UPI/debit card/credit card/bank/other methods, personal analytics and CSV |
| Reports | Room/private/my assigned shares plus private/member/settlement scopes; daily/weekly/monthly/quarterly/yearly/custom periods; category and member selection; category donut, contributions bars, trend, activity composition, settlement overview, previous-period category comparison |
| Payments | Request/accept/reject/cancel/remind, partial payments, unique UPI attempt reference and exact amount, resumable handoff, UTR entry, recipient confirmation and history |
| Activity | Household audit events plus only the caller's private expense activity; expense links open corresponding details; payment notifications have read state |
| Planning | Private monthly budget, administrator-managed room budget, category limits and visible over-budget states; private savings goals with versioned edits and archive confirmation |
| Existing functions | Email-first registration, repeated display names, password visibility, password recovery flow, multiple households, invitations, announcements, platform admin and guarded clear-data retained |

Android retains the five bottom tabs: Home, Expenses, Add, Reports, Profile. Additional screens are reached through contextual actions. Reports use stored backend data; screenshot names and amounts are not production fixtures. Async resources discard old household/filter results.

## UPI verification boundary

The recipient saves their UPI ID and explicitly confirms ownership. This is **owner confirmation**, not bank verification. An authorized bank/PSP verification integration is not configured.

FastAPI generates a generic `upi://pay` handoff with exact amount, receiving address, receiving name, currency and unique reference. Android opens a compatible installed app; the bank/UPI app controls availability and whether it accepts the handoff. After paying, the sender returns to submit the UTR. The record stays pending until the recipient checks receipt and confirms. Neither app launch, callback, a typed UTR, nor a payment attempt changes balances automatically. No P2P collect endpoint or wallet/custody flow is implemented.

Reference and UTR uniqueness checks prevent posting the same reported payment twice. They do not prove a bank transfer occurred. No real funded UPI transfer has been made during automated testing. Generic app handoff and bank behavior still need physical-phone validation. See [Google's UPI integration documentation](https://developers.google.com/pay/india/api/android/in-app-payments) for the distinction between handoff results and payment verification.

Savings progress is manually recorded planning information. It does not represent funds held by the app or trigger a transfer. Budget alerts are visible in the planning screen; they do not send background push or email.

## API changes

All paths below are under `/api/v1`, using existing authentication and room membership checks.

- Enriched `GET /rooms/{id}/expenses/{expense_id}` and filterable expense list.
- Enriched `GET /rooms/{id}/balances/{user_id}` with paginated statement transactions.
- `GET /rooms/{id}/reports/analytics`, `GET /personal/reports/analytics` and `GET /personal/reports/export`; extended existing room CSV export scopes.
- `GET|PUT /users/me/payment-profile`.
- `GET|POST /rooms/{id}/payment-attempts`, `POST /rooms/{id}/payment-attempts/{attempt_id}/cancel`.
- Extended existing settlements with optional attempt ID and UTR; existing confirmation endpoint remains authoritative.
- Extended existing payment request actions with `remind` and participant notifications.
- `GET /notifications`, `POST /notifications/{id}/read`, `GET /rooms/{id}/activity`.
- `GET|PUT /personal/budgets/{YYYY-MM}`, `GET|PUT /rooms/{id}/budgets/{YYYY-MM}`.
- `GET|POST /personal/savings-goals`, versioned `PUT /personal/savings-goals/{id}/{version}`, soft-archive `DELETE /personal/savings-goals/{id}`.

The generated OpenAPI contract is `packages/api-contract/openapi.json` (64 paths). No authentication endpoint was duplicated.

## Database changes

New collections: `payment_profiles`, `payment_attempts`, `notifications`, `budgets`, `savings_goals`. Existing `payment_requests`, `settlements`, `expenses`, `personal_expenses`, and `audit_logs` are reused.

Startup creates indexes for unique owner payment profiles; unique room/idempotency pairs and references on attempts; unique settlement attempt IDs and UTR hashes; notification owner/date; budget scope/month; savings owner/status. The attempt-ID index applies only to strings, preserving older settlement documents. Existing optional fields may be absent. Existing financial history is not rewritten.

Atlas remains the application data store. Temporary real MongoDB instances used by QA run with `APP_ENV=test` and disposable test database names. They are not an application storage option and never point at Atlas. Native SecureStore holds refresh credentials, not expense data.

## Files

New financial backend modules: `backend/app/services/analytics.py`, `services/notifications.py`, `api/v1/payments.py`, `api/v1/activity.py`, `api/v1/planning.py`.

New web components: `analytics.tsx`, `financial-overview.tsx`, `expense-detail.tsx`, `payments.tsx`, `payment-profile.tsx`, `activity.tsx`, `planning.tsx` under `apps/web/src/components/`.

New Android screens/components: `app/expense-detail.tsx`, `app/personal-detail.tsx`, `app/(tabs)/outstanding.tsx`, `payments.tsx`, `statement.tsx`, `activity.tsx`, `planning.tsx`; `src/charts.tsx`, `reports.tsx`, `outstanding.tsx`, `statement.tsx`, `payment-profile.tsx` under `apps/mobile/`.

Shared additions: `packages/api-contract/charts.ts`, `planning.ts`, financial response types and regenerated OpenAPI. Audit script: `scripts/audit_ledger.py`. New tests: `backend/tests/test_financial_upgrade.py`, `test_payment_handoff_planning.py`; extended existing browser and native API integration workflows.

Modified integration files include the existing ledger/report routers, schemas, room-write context, store serialization, indexes, router registration/CORS methods, web app/forms/styles/reports, mobile Home/Expenses/Profile/personal/editor/layout/hooks/session/API, Android config/version and lockfile, QA runner and release documentation. Earlier unpushed authentication/admin changes remain in the working tree. Inspect `git status --short` for the exact combined file list before committing.

## Test evidence

- Full backend suite: **65 passed** against disposable real MongoDB 8.2.1, including unique/partial indexes, concurrency, all split methods, recipient authorization, reversals, private data isolation, duplicate payments, UTRs, requests/reminders, analytics, budgets, goal edit conflicts and admin clearing.
- Android API/config/session unit tests: **19 passed**.
- Web API configuration tests: **16 passed**.
- Web and Android TypeScript: passed.
- Next.js production build: passed.
- Read-only Atlas ledger audit: passed for all three rooms.
- Browser E2E, expanded native integration and APK packaging: verification in progress; final results will replace this line.

## Planned work and external dependencies

The specification explicitly permits implementation **or a plan** for additional features. These items remain planned and have no placeholder production buttons:

| Feature | Implementation plan |
| --- | --- |
| Recurring rent/utilities | Store versioned room bill templates; room-timezone scheduler generates drafts with unique template/period keys; approve before posting immutable expenses; test retries, missed runs and member changes |
| Shopping list | Room-owned items with quantity, estimate, purchaser and versioned status; explicit conversion to an expense so marking purchased cannot double-post |
| High-value approvals/disputes | Configurable room threshold, pending approval entity and actor history; only approved records enter the ledger; reversal retains approved history |
| Receipt upload | Private authenticated object storage, type/size validation, signed retrieval and owner/room access; store receipt references on expenses; retain audit and deletion policy |
| OCR/AI receipts | Extract into an editable draft, never auto-post; explicit confirmation and validation of merchant/date/amount/splits; choose provider and cost limits first |
| PDF and XLSX | Reuse authorized statement/report services; formula-safe cells, fonts with INR support and export reconciliation tests; CSV is available now |
| Background push/email | Provider setup, device tokens/preferences and delivery retry state; current notifications operate in-app while open; SMTP enables existing password recovery |
| Bank/PSP verification | Authorized provider credentials, signed webhooks, verified recipient lookup and server reconciliation; only verified provider state or recipient confirmation may finalize a settlement |

Physical-phone authenticated navigation and funded UPI handoff remain manual release checks. Production SMTP/provider credentials and store signing are external setup. The APK uses the existing development signing identity for direct-install testing, not Play Store publication.

## Windows PowerShell

Run from the repository with Node 22.13+, the existing Python environment, and the private Atlas `.env`:

```powershell
Set-Location C:\Boys_Expence
npm run dev
```

Reproduce checks (the QA backend uses disposable test data):

```powershell
npm --prefix apps/mobile run typecheck
npm --prefix apps/mobile test
npm --prefix apps/web run test:config
npm --prefix apps/web run build
npm run qa
```

Build Android after the backend is ready:

```powershell
$env:JAVA_HOME = 'C:\Program Files\Android\Android Studio\jbr'
$env:ANDROID_HOME = Join-Path $env:LOCALAPPDATA 'Android\Sdk'
.\scripts\build-android.ps1 -ApiUrl https://roommate-ledger-api.onrender.com/api/v1
```

Deploy the backend source before using the new APK features. Review, commit and push the local changes:

```powershell
git status --short
git add apps backend packages scripts docs .env.example README.md render.yaml
git diff --cached --stat
git commit -m "Upgrade financial statements, analytics, payment handoff and budgets"
git push origin main
```

Render must deploy that commit successfully and report ready. Vercel must rebuild the web client. Keep `MONGODB_URI`, `JWT_SECRET`, bootstrap and SMTP/provider secrets on Render only. For direct frontend requests set Vercel `NEXT_PUBLIC_API_BASE_URL=https://roommate-ledger-api.onrender.com/api/v1`, and allow the exact stable Vercel production origin in Render `CORS_ORIGINS`. A phone uses the backend URL compiled into its APK; installing the new APK is required to update its client. For details see `docs/production-login.md`.
