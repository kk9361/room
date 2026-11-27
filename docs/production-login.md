# Production login: diagnosis, deployment and verification

**User-confirmed web success:** the user supplied the authenticated dashboard at `https://room-room-810f.vercel.app/dashboard` on 14 November. Web sign-in is now working. Earlier unverified-login statements below describe the investigation before that confirmation; the agent has not independently exercised valid-account reload/logout. The subsequent Android connection fix and APK are documented in [Android release](android-release.md).

**Latest 14 November deployment update:** The user's new dashboard shows a successful manual deployment of commit `eb94563` at 20:11 IST. Fresh public checks now pass: health 200, database readiness 200 for `roommate`, OpenAPI identity 200, empty login validation 422, and credentialed CORS preflight 200 for the Vercel production origin. The PowerShell API checker also passes without credentials. The earlier initialization failure is resolved; its exact remote cause was not captured in the supplied logs.

**Latest browser issue identified:** the user confirmed opening `https://room-jtt3p6vbh-room-810f.vercel.app`, the URL for an individual deployment. Render still rejects that exact origin with preflight 400 and `ORIGIN_REJECTED` 403. Fresh login and registration checks now pass CORS for both stable production domains, `https://room-six-murex.vercel.app` and `https://room-room-810f.vercel.app`; empty request bodies return expected validation 422 responses. The manual Render environment update has taken effect.

**Next action: open `https://room-room-810f.vercel.app`, refresh and retry registration or login.** Its exact origin is already allowed by the live backend. The user confirmed the latest local source edits have not been pushed; those edits are not needed for this immediate correction because Render's environment was updated independently. The local Blueprint records the two stable production origins below for future deployments. Editing a local file alone never changes the running cloud configuration.

```text
https://room-six-murex.vercel.app,https://room-room-810f.vercel.app
```

Use the stable production URL `https://room-room-810f.vercel.app`. Branch and individual deployment URLs are different origins and remain blocked unless explicitly allowed, even when they serve the same production build; no wildcard Vercel access was added. Anonymous requests to the new domain redirect to Vercel login, so the agent could not inspect that site's deployed assets or sign in through it. The original public site was tested in Edge: a nonexistent account produced the expected 401 and visible invalid-credentials message, without the connection error. Successful account login, dashboard access, refresh and logout in the production browser remain unverified. No hosting account or CLI login is connected locally.

Atlas authentication now passes from this computer with the corrected private credentials. Existing records were imported into Atlas `roommate`, and the running local API reports that database as ready. Normal startup uses Atlas exclusively; see [Atlas-only storage](atlas-storage.md). Render has separate environment variables and network access; editing local `.env` does not update that service.

## Current verified state

The supplied production website domains are `https://room-six-murex.vercel.app` and `https://room-room-810f.vercel.app`. The backend route is **`POST https://roommate-ledger-api.onrender.com/api/v1/auth/login`**, verified through the deployed OpenAPI schema and live validation requests.

Current deployment findings:

| Check | Actual result |
| --- | --- |
| Latest Render deployment shown in dashboard | Manual deployment of `eb94563` succeeded; earlier deployment of that commit failed |
| Earlier attached Render application logs | Repeated readiness 503 responses; superseded by successful live checks below |
| Application readiness implementation | Requires database connection, indexes and administrator bootstrap to succeed |
| Local Atlas connection and running API | Passed; readiness reports database `roommate` |
| Public backend health / readiness | Both 200; readiness reports database `roommate` |
| Public backend OpenAPI / login validation | Correct RoomMate Ledger API identity and route; empty login body returns expected 422 |
| Public backend CORS, original domain | Preflight 200; exact original Vercel origin and credentials allowed |
| Public backend CORS, new stable production domain | Login and registration preflights now 200; empty bodies return expected 422 validation responses |
| Public backend CORS, user's individual deployment URL | Still rejected: preflight 400 and `ORIGIN_REJECTED` 403; use the stable production address |
| Original Vercel proxy readiness | Now 200 with database `roommate` |
| Original website browser connectivity | Invalid login reached the correct Render endpoint, returned 401 and displayed the invalid-credentials message |
| New Vercel domain through anonymous probes | Redirects to Vercel login; app assets and account flow not inspected |
| Render private environment / Atlas network allowlist | Not inspected directly; readiness proves working Atlas access, and probes confirm both stable CORS origins are now applied |
| Latest Atlas-only and container changes | Committed as `eb94563` and included in the successful manual deployment |

Earlier read-only HTTP checks on 13 November 2026 found:

| Request | Actual result |
| --- | --- |
| Website `/` | 200 HTML |
| Website `/api/v1/health` | 404 JSON, `Cannot GET /api/v1/health` |
| Website `/api/v1/health/ready` | 404 JSON |
| Website `POST /api/v1/auth/login` with `{}` | 404 JSON, `Cannot POST /api/v1/auth/login` |
| Previously suggested example host `roommate-api.onrender.com` health and OpenAPI | Both 404; not a verified deployment of this project |

The earlier example host returned the same error format as the production proxy, suggesting a wrong upstream. The actual Render URL now passes readiness, and the original website calls it correctly. Neither Render nor Vercel account access is connected in this workspace. **Both stable production origins now pass CORS; the current browser error comes from opening a different deployment origin. Successful production account login remains unverified.**

## What the code actually does

- `apps/web/src/lib/api.ts` originally used a fixed `/api/v1` base. Thus browser requests intentionally went to the Vercel origin.
- `apps/web/next.config.ts` forwarded that prefix to `API_INTERNAL_URL` at build time. Same-origin requests are valid when that proxy points to this FastAPI service; the browser URL alone does not prove a routing error.
- FastAPI mounts `backend/app/api/v1/auth.py` under `/api/v1` in `backend/app/main.py`. The actual route is **`POST /api/v1/auth/login`**, with JSON fields `identifier` and `password`. No duplicate endpoint is needed.
- Registration, refresh, logout and account identity are `/api/v1/auth/register`, `/api/v1/auth/refresh`, `/api/v1/auth/logout`, and `/api/v1/auth/me`. Invitations are `/api/v1/rooms/{room_id}/invitations` and `/api/v1/invitations/accept`.
- All browser HTTP calls, including CSV downloads, already share the API client. It now reads `NEXT_PUBLIC_API_BASE_URL` directly, so direct backend access works consistently across features.
- The URL normalizer accepts a backend origin or its `/api/v1` base and appends the version prefix exactly once. Credentials, query strings and endpoint paths are rejected. Vercel builds without an upstream are rejected instead of falling back to loopback.
- JWT access tokens stay in memory. Web refresh tokens stay in an HttpOnly cookie; they are not placed in localStorage or returned as mobile refresh tokens. The server validates signature, expiry, user auth version and session revocation. Logout revokes the session and deletes its cookie.
- Direct access from `vercel.app` to a different site requires `COOKIE_SECURE=true`, `COOKIE_SAMESITE=none`, and exact credentialed CORS. Cross-site cookies can still be blocked by browser privacy settings. The existing same-origin proxy remains available for those browsers; it can keep `COOKIE_SAMESITE=strict`.

## Render configuration and failed-startup troubleshooting

The latest manual deployment is healthy. These settings and troubleshooting steps document the earlier failure and are useful if readiness fails again.

1. The successful manual deployment already uses the Atlas-only and port changes in commit `eb94563`. Keep private `.env` files excluded from `kk9361/room`, branch `main`. Push future reviewed source fixes before deploying them.
2. Open the existing **roommate-ledger-api** service in [Render](https://dashboard.render.com). Update its **Environment** with the values below before redeploying. Do not create a second service.
3. Copy the complete, working Atlas URI from private configuration into Render's `MONGODB_URI`. It must contain the current URL-encoded database password and no `<db_password>` placeholder. A password reset in Atlas or an edit to local `.env` does not update Render's saved URI.
4. Open this service's **Connect > Outbound** tab and add every listed CIDR range to **Atlas > Network Access**. Verify that the Atlas database user can read and write `roommate` and create its indexes. Wait for the allowlist entries to become active.
5. Keep the health-check path **`/api/v1/health/ready`** in Render Settings. The container binds to `0.0.0.0:$PORT`; the Blueprint sets `PORT=10000`. Its Docker health check uses the same port. The latest supplied log confirms port 10000, so no further port correction is indicated by this failure.
6. Select **Manual Deploy > Deploy latest commit** after the environment and network changes are saved. A successful startup logs `{"event":"database_ready"}`. Failed startup now emits a sanitized `database_unavailable` event with its stage, error type, numeric code and suggested action, without exception text or secrets.
7. Run the verification command below. Database readiness must pass before configuring Vercel. Existing application passwords remain valid; bootstrap secrets do not reset existing users. For a newly created admin, retrieve `BOOTSTRAP_PASSWORD` privately from Render and change it at first sign-in.

| Render environment key | Value |
| --- | --- |
| `PORT` | `10000` |
| `APP_ENV` | `production` |
| `MONGODB_URI` | Complete working Atlas URI, entered privately |
| `MONGODB_DATABASE` | `roommate` |
| `JWT_SECRET` | Keep the existing generated private secret, at least 32 characters |
| `BOOTSTRAP_USERNAME` | `admin` |
| `BOOTSTRAP_PASSWORD` | Keep the existing generated private secret; at least 6 characters if creating an initial admin |
| `COOKIE_SECURE` | `true` |
| `COOKIE_SAMESITE` | `none` for direct browser requests |
| `CORS_ORIGINS` | `https://room-six-murex.vercel.app,https://room-room-810f.vercel.app` |

If readiness still fails, find the first new `database_unavailable` event in the deployment logs:

| Diagnostic action | Check |
| --- | --- |
| `check_atlas_database_user_credentials` | Current Atlas database username/password in Render's URI; codes 18 or 8000 |
| `check_atlas_network_access_dns_tls` | Render outbound ranges in Atlas, cluster availability, DNS and TLS |
| `check_database_user_permissions` | Atlas database role for `roommate`; code 13 |
| `check_database_indexes_and_duplicate_records` | Index conflicts or duplicate indexed records; codes 85, 86 or 11000 |
| `check_bootstrap_configuration` | Initial-admin configuration if bootstrap is needed |

The logs supplied so far do not identify which of these caused the remote failure. Keep the readiness check strict; using the liveness path would hide failed database initialization. After fixing startup settings, restart/redeploy so initialization runs again.

The earlier pasted environment has the expected key names, production cookie flags, database name and port. Its original CORS value must now include the new domain. An empty URI database path is supported because the application selects `MONGODB_DATABASE` separately. In Render's individual value fields, enter values without surrounding quotation marks; `.env` file syntax can use quotes. Do not change a syntactically valid URI merely to add a database path. Database readiness now passes. If initialization fails again, clear log filters, view the start of the deployment and search for `database_unavailable`; share only that sanitized JSON event, not the environment or connection string. Credentials pasted into chat should be rotated privately in their source services and backend environment.

Render's free services sleep on idle and have usage limits. They are useful for evaluation, but their cold starts are unsuitable for a reliable always-on production service. Deployment of the Docker image itself has not been tested locally because Docker is unavailable.

## Exact Vercel variables after the backend is verified

For direct browser requests, use:

| Key | Value |
| --- | --- |
| `NEXT_PUBLIC_API_BASE_URL` | `https://roommate-ledger-api.onrender.com/api/v1` |
| `API_INTERNAL_URL` | `https://roommate-ledger-api.onrender.com` |

These are public routing addresses, not credentials. Keep `MONGODB_URI`, `JWT_SECRET`, `BOOTSTRAP_PASSWORD`, `COOKIE_*`, `APP_ENV`, and `CORS_ORIGINS` on the backend host. Do not import the backend `.env` into Vercel. Set Production variables for the production website and redeploy: public variables and rewrites are fixed during `next build`.

In Vercel, open the existing project serving the production website, then **Settings > Environment Variables**. Add or edit the two rows above for **Production** if needed, save them, then select **Deployments > latest deployment > Redeploy**. The original site already has the correct deployed API URL; the latest confirmed failure needs the Render CORS update above. Open the stable production website, sign in using the existing application account, reach the dashboard, reload and sign out. Browser API requests should use `roommate-ledger-api.onrender.com/api/v1`; the original site's preserved Vercel proxy now returns FastAPI readiness instead of the earlier 404.

Keep the Vercel framework as Next.js, Root Directory `apps/web`, Node 22.x, install command `npm ci`, build command `npm run build`, and output directory at its default. Enable **Include source files outside of the Root Directory in the Build Step** so `packages/api-contract` is available.

## Email-first accounts and password recovery

New signups require an email address and use it for sign-in. The display name can be shared by multiple people; an internal username is generated automatically. Existing users can continue signing in with their username or email. Room invitations accept an email address first and the recipient still needs the one-time invitation token.

Forgot-password links are single-use, expire after 30 minutes, are stored only as hashes, and revoke all active sessions after a successful reset. To enable delivery, configure these variables on the **Render backend service**:

| Render key | Value |
| --- | --- |
| `PUBLIC_WEB_URL` | `https://room-room-810f.vercel.app` |
| `SMTP_HOST` | Your mail provider's SMTP server |
| `SMTP_PORT` | `587` for STARTTLS, or `465` for implicit TLS |
| `SMTP_USERNAME` | Mailbox or provider username, if authentication is required |
| `SMTP_PASSWORD` | Mailbox/provider password, if authentication is required |
| `SMTP_FROM` | Sender address allowed by the provider |

Keep SMTP values only on Render. Do not place them in Vercel, `.env.example`, `NEXT_PUBLIC_*`, or Expo variables. If Render does not have SMTP host and sender configured, the recovery form reports that recovery is unavailable and asks the user to contact the administrator. The web and Android apps use the same backend reset flow.

## Windows PowerShell commands

Use Node.js 22.13 or newer. The first block commits and pushes source changes; review `git status` before running it.

```powershell
Set-Location C:\Boys_Expence
git status --short
git add .
git commit -m "Require Atlas storage and fix Render startup diagnostics and port"
git push origin main
```

Update the existing Render service and Atlas access as described above, then deploy its latest commit. The backend URL below comes from the supplied Render dashboard:

```powershell
$backendUrl = 'https://roommate-ledger-api.onrender.com'
.\scripts\Test-ProductionApi.ps1 -BackendUrl $backendUrl -FrontendUrl 'https://room-room-810f.vercel.app'
```

The checker verifies health, the `RoomMate Ledger API` OpenAPI identity, the real login route, database readiness, body validation and credentialed CORS before asking for any application credentials. Next, deploy to the **existing** Vercel project when the CLI asks which project to link:

```powershell
.\scripts\Deploy-Vercel.ps1 -BackendUrl $backendUrl -FrontendUrl 'https://room-room-810f.vercel.app'
```

This signs in to Vercel, links the existing project, configures both URL variables and deploys production. It uses Vercel's CLI from the repository root so shared source is included. Cloud sign-in and production deployment have not been performed by the agent.

Test application login securely; enter the RoomMate Ledger account password in the credential prompt, never the Atlas database password:

```powershell
.\scripts\Test-ProductionApi.ps1 -BackendUrl $backendUrl -FrontendUrl 'https://room-room-810f.vercel.app' -TestLogin
```

This checks invalid-password rejection, successful login, bearer-token validation, protected account/dashboard data, cookie refresh and logout revocation. A new bootstrap admin must first change the temporary password in the website. These are API checks; Windows PowerShell does not reproduce browser cross-site cookie restrictions.

Finally open `https://room-room-810f.vercel.app` in a browser, sign in, reach the dashboard, reload it, and sign out. With direct access, DevTools must show API requests to the verified backend origin. Confirm there are no 404s or CORS failures and reload preserves the session. Only this successful production browser flow completes the task.

If browser privacy settings block the separate backend's refresh cookie, redeploy using the preserved same-origin mode:

```powershell
.\scripts\Deploy-Vercel.ps1 -BackendUrl $backendUrl -FrontendUrl 'https://room-room-810f.vercel.app' -UseProxy
```

This sets `NEXT_PUBLIC_API_BASE_URL=/api/v1` and forwards through the verified `API_INTERNAL_URL`. Browser requests will intentionally show the Vercel domain. They must return FastAPI responses. With this mode, set backend `COOKIE_SAMESITE=strict` and redeploy the backend. Do not use the relative browser value without the server proxy target.

## Validation performed in this workspace

Changed files:

- Web routing: `apps/web/src/lib/api.ts`, `apps/web/next.config.ts`, `apps/web/config/api-url.mjs`, `apps/web/.env.example`.
- Web tests and commands: `apps/web/config/api-url.test.mjs`, `apps/web/tests/auth-connectivity.spec.ts`, `apps/web/package.json`, `scripts/qa.mjs`.
- Backend sessions: `backend/app/core/config.py`, `backend/app/services/auth.py`, `backend/app/api/v1/auth.py`, `.env.example`.
- Backend tests: `backend/tests/conftest.py`, `backend/tests/test_production_auth.py`.
- Deployment and documentation: `render.yaml`, `scripts/Test-ProductionApi.ps1`, `scripts/Deploy-Vercel.ps1`, `.gitignore`, `README.md`, `docs/verification.md`, `docs/production-login.md`.

The premium UI source and styles were not changed.

| Check | Actual result |
| --- | --- |
| URL normalization and Vercel build guard | 16 Node tests passed |
| Next.js production build and TypeScript | Passed in both direct-backend and same-origin proxy modes |
| Backend suite against temporary real MongoDB 8.2.1 | 32 passed, including HTTPS cookie/CORS authentication and logout revocation |
| Existing browser regression suite | 8 passed with direct browser API requests |
| New browser authentication test | Passed on its focused rerun after correcting ambiguous alert selection and cookie-path lookup in the test |
| Existing same-origin proxy authentication | Focused browser authentication test passed again against a separate production build using `/api/v1` and the Next.js proxy |
| Authentication browser coverage | Invalid password, UI registration, login, HttpOnly cookie, no token in browser storage, reload persistence, protected dashboard and logout revocation |
| PowerShell API checker | Passed against the isolated QA API, including credentialed login, refresh and logout; rejected the unverified example host before requesting credentials |
| PowerShell deployment helper | Syntax parsed; cloud login/deployment not executed |
| Python lint | Passed for all changed Python files |
| Render Blueprint | YAML parsed; Dockerfile path and private/generated secret settings checked; cloud deployment not executed |
| Latest backend suite after the CORS update | 53 passed against temporary real MongoDB; full cross-origin authentication/refresh/logout tested for both production domains, with untrusted preflight and login rejection preserved |
| Render port configuration | Latest supplied Render build succeeded and runtime detected port 10000; Docker command uses `PORT` with an 8000 local default; image runtime not verified locally |
| Live production backend | Public health/readiness/OpenAPI passed; login validation and CORS passed; PowerShell API checker passed without credentials |
| Production browser invalid-password flow, original site | Passed in Edge against the actual hosted API; 401 and visible invalid-credentials message, no connection error |
| Production browser successful account login | Not verified; both stable domains now pass CORS, but the user was opening a rejected individual deployment URL |

The existing 8 browser tests passed in the initial full run. The new authentication test then passed separately; a fresh complete 9-test rerun was unnecessary. Logs are in the ignored `artifacts/login-api-*` files. No production accounts, rooms or expenses were created by the diagnostics. No login credentials were sent to the unverified example host. Temporary MongoDB and synthetic QA accounts were used for local tests.

The latest live CORS checks, deployed-client inspection and original-site browser check are recorded in ignored `artifacts/vercel-new-domain-connectivity.json`, `artifacts/vercel-new-domain-client-routing.json` and `artifacts/production-browser-invalid-login.json`. The browser check used a nonexistent account and no real credentials; it created no accounts or ledger records. The 53-test backend rerun is in `artifacts/cors-domain-backend-tests.log` and used only disposable databases.

The subsequent registration investigation is recorded in `artifacts/production-registration-connectivity.json`. The latest supplied log has 58 successful readiness checks, one expected GET-login 405, and rejected refresh/login/registration preflights. Fresh probes confirm that both stable production origins are now allowed for login and registration, while the user's confirmed individual deployment origin remains blocked. No account was created by these empty-body validation probes.

## Official references

- [Next.js public environment variables](https://nextjs.org/docs/app/guides/environment-variables)
- [Next.js rewrites](https://nextjs.org/docs/app/api-reference/config/next-config-js/rewrites)
- [FastAPI CORS](https://fastapi.tiangolo.com/tutorial/cors/)
- [Render Blueprint configuration](https://render.com/docs/blueprint-spec)
- [Render health checks](https://render.com/docs/health-checks)
- [Render port binding](https://render.com/docs/web-services#port-binding)
- [Render outbound IP ranges](https://render.com/docs/outbound-ip-addresses)
- [Render free service limits](https://render.com/docs/free)
- [Vercel environment CLI](https://vercel.com/docs/cli/env)
- [Cross-site cookie attributes](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie)
