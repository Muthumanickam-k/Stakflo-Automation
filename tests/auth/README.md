# Authentication tests

Login, MFA, sessions, password rules and audit logging for the admin, vendor, auditor and policy portals.

## Before you run

1. Fill in `.env.qa` (see `.env.example`). A role without credentials is skipped.

   | Portal | Keys |
   |---|---|
   | Admin | `USER_ADMIN_EMAIL`, `_PASSWORD`, `_TOTP` (MFA already enrolled) |
   | Vendor | `USER_VENDOR_EMAIL`, `_PASSWORD` |
   | External auditor | `USER_EXTERNAL_AUDITOR_EMAIL`, `_PASSWORD` |
   | Policy (employee) | `USER_EMPLOYEE_EMAIL` |
   | Logout-all (separate admin account) | `USER_AUTH_DISPOSABLE_EMAIL`, `_PASSWORD`, `_TOTP` |

2. `npm run roles` shows what is ready. It does not contact QA.

## Run

| Command | Runs | When |
|---|---|---|
| `npm run test:auth:smoke` | `@smoke`: login per portal and session checks | quick check |
| `npm run test:auth` | everything except `@slow` | daily |
| `npm run test:auth:full` | everything | before a release |
| `npm run test:auth:portals` | login, wrong password, signed-out per portal, in a visible browser | portal check |
| `npm run test:auth:policy` | policy login: type the emailed OTP into the browser (5 minutes) | manual |
| `npm run report` | opens the HTML report | after a run |

One test: `npx playwright test tests/auth --grep AUTH-014 --workers=1`

## What is covered

| File | IDs | Covers |
|---|---|---|
| `portal-auth.spec.ts` | AUTH-001 to 003 | each portal: login and saved session, wrong password, signed-out access |
| `admin-login.spec.ts` | AUTH-004 to 012 | admin login screen, TOTP, deep link, form validation |
| `mfa.api.spec.ts` | AUTH-013 to 015 | no session before MFA, wrong-code limit, code replay |
| `session.spec.ts` | AUTH-016 to 021 | logout, logout-all, tampered tokens, refresh rotation |
| `session-security.api.spec.ts` | AUTH-022, 023 | cookie flags, logout revocation, change password |
| `password-reset.api.spec.ts` | AUTH-024 to 026 | password policy, reset tokens, account enumeration |
| `login-api.api.spec.ts` | AUTH-027 to 031 | bad input, injection, lockout, forged tokens, refresh |
| `audit-trail.api.spec.ts` | AUTH-032 | login, failed login and logout appear in audit logs |
| `transport-security.api.spec.ts` | AUTH-033, 034 | HTTPS, security headers, CORS |
| `organization-access.api.spec.ts` | AUTH-035, 036 | organization switching, removed users (placeholder) |

A test that runs once per portal keeps one ID, with the portal name after it. IDs in `docs/test-plan.md` use the older numbering.

**Parked:** `AUTH-032` is skipped (`test.fixme`): the failed admin login does not appear in the organization audit log. Login and logout entries are not yet verified.

**Placeholder:** `AUTH-036` (removed user) needs a test mailbox.

`AUTH-035` checks another real organization only when `ORG_B_ID` is set.

**Not covered:** idle and absolute session timeout, password expiry, SSO sign-in, invite and registration links, MFA enrolment, completing a real password reset.

## Rules the tests expect

| Rule | Value |
|---|---|
| Lockout | 10 failed passwords for one email, then 15 minutes (backend defaults) |
| MFA | codes one 30 s step either side are accepted, a code works once, 5 wrong codes end the attempt |
| Password | 12 to 128 characters, upper and lower case, a symbol, no leading or trailing space, not breached |
| Cookies | `access_token` and `refresh_token` are HttpOnly, Secure, SameSite Lax or Strict |

## Why runs can be slow

- Each login route is limited to `AUTH_CALLS_PER_MINUTE` (default 10; forgot-password 5), so repeated calls wait.
- A TOTP code works only once, so auth runs use one worker.

## Safety

- Lockout, injection and reset tests use made-up accounts. No password is changed and no reset mail is meant to be sent.
- Wrong-password tests also use the real test accounts. A successful login clears the admin counter; do not rerun repeatedly without one.
- Use dedicated test accounts. Sessions are saved in `.auth/` (git-ignored); treat those files like passwords.

## Troubleshooting

| Symptom | Try |
|---|---|
| Role shows as skipped | check its keys with `npm run roles` |
| Odd session or login failures | `npm run clean:auth`, then rerun |
| HTTP 429 | wait; lower `AUTH_CALLS_PER_MINUTE` |
| Landed on the MFA QR page | enrol MFA once by hand and save the setup key as `_TOTP` |

## Adding a test

- Next free `AUTH-` number (currently 037) first in the title, then tags: `@auth`, a priority (`@p0` to `@p2`), `@negative`, `@smoke`, `@slow`, `@suspect`.
- `*.api.spec.ts` runs without a browser page.
- `@suspect` asserts intended behaviour where the app looks wrong. Verify by hand before raising a ticket.
- Never revoke the shared session: use `apiLogin()` or `freshLogin()`.
