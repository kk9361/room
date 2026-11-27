# RoomMate Ledger user-side QA — 22 November 2026

## Result

The isolated full QA suite passes. A screen-level Android emulator smoke check also passed with release APK 1.0.8: it installed over 1.0.7, opened into the existing session, navigated to Reports, loaded the household summary, and stayed in the foreground. No app fatal exception or React Native JavaScript error appeared in the checked log window.

No production records were created, changed, or deleted by the browser QA. The backend and browser tests use a temporary MongoDB instance with synthetic accounts. The emulator check only read the already configured household data.

## Tested

- Backend: 70 tests passed, including authentication/session behavior, permissions, ledger calculations, payment requests and settlements, idempotency, reports, announcements and administration.
- Web UI: 12 Playwright flows passed. Covered sign-in and sign-out, registration with duplicate display names, forced password change, invitation/join, room/member permissions, equal/exact/percentage splits, balances/statements, partial payment confirmation, personal-expense privacy/edit/delete, report filters/CSV, budgets/goals, announcements, offline errors, browser back/forward and responsive widths, and protected admin data clearing against the disposable QA database.
- Mobile client: TypeScript check passed and 19 API/auth/session tests passed.
- Android: APK installed and launched on the emulator as package `com.roommate.ledger`, version 1.0.8 / version code 9. Visually checked the Reports layout and member activity labels after the update.

## Improvements made

- The monthly report fallback now reads **Monthly overview** and describes the totals available without mentioning an API route.
- Member activity now says **Member owes room**, **Room owes member**, or **Even this month**, shows an absolute amount, and explains that the monthly net is not a direct settlement. This keeps report contribution figures separate from the actionable Balances screen.

## Follow-up improvements

- The deployed backend returns 404 for the richer analytics report route. The app currently falls back to a working monthly total and category summary; deploy the matching backend update to enable date-range filters, trends, and richer charts on Android.
- Password-reset email delivery is not configured in production. Configure a private SMTP sender/provider on the backend to make the recovery flow send actual email.
- Android was smoke-tested on an emulator, not on a physical handset. This check did not execute an actual bank transfer, a third-party UPI application, OS push while the app is closed, or the complete eight-screen direct-settlement flow. Bank/provider verification is not available; settlement still relies on UTR and recipient confirmation.
- The APK uses the existing development signing key for direct installation. Play Store distribution requires your production signing identity.

The suite covers the main flows and important error/financial edge cases; it does not enumerate every possible device, network, locale, or third-party UPI app combination.
## Balance navigation follow-up

The Home balance amount now opens a main-stack `Member-wise outstanding` screen, and the `Roommate balances` card has a visible `View all` action. These actions and the member-statement navigation were tapped on the Android emulator with APK 1.0.9. The balance screen opened and displayed live household balance rows. The statement screen opened, but its data request returned `Route not found` from the currently deployed backend; deploy the matching backend code to make statement details load in production.