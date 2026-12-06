# Stakflo Auth / SSO Security Review

Scope: `stackflo-backend` login, 2FA, password reset, forgot-MFA, token refresh, SSO (Google/Microsoft/Zoho), Trust Center SSO.
Method: static code review only. **No reproduction below has been executed yet**; each is derived from the code and must be confirmed on QA before fixing.

Conventions for all steps:
- `BASE` = QA API base URL (e.g. `https://<qa-host>/api`)
- Every request needs header `domain-name: <org domain>` (org-scoped middleware `check.domain`)
- Use only test accounts / test organizations on QA.

---

## Summary

| # | Severity | Issue | Location |
|---|----------|-------|----------|
| 1 | High | 2FA bypass: `/generate-qr` returns existing TOTP secret for password-only session | TwoFactorController.php:170, TwoFactorService.php:14 |
| 2 | High | SSO integrations: plaintext secrets returned; update/status not tenant-scoped (IDOR) | SsoIntegrationController.php, routes/sso.php |
| 3 | High | SSO callback never validates `state` | SsoAuthController.php:63 |
| 4 | Medium | SSO identity trusted by email only; `provider_id` overwritten, not compared | SsoAuthController.php:106-130 |
| 5 | High | Vendor SSO lookup not scoped to organization | SsoAuthController.php:195 |
| 6 | Medium | SSO sets `two_factor_verified=true`, returns API token in JSON body | SsoAuthController.php:264-279 |
| 7 | High | Reset link / MFA OTP returned in response when `APP_ENV != production` | AuthController.php:481, TwoFactorController.php:112 |
| 8 | Medium | Forgot-MFA OTP has no rate limit / attempt cap | routes/api.php:49-50 |
| 9 | Medium | Brute force and user enumeration gaps | routes/api.php, AuthController.php |
| 10 | Medium | Password kept (encrypted) in cache for 5 min after login | AuthController.php:267 |
| 11 | Medium | Cookie `Secure` defaults to false | config/session.php:172, TokenService.php |
| 12 | Low | Verbose errors / ID logging | SsoIntegrationController.php, AuthController.php:709 |
| 13 | Bug | Employee (policy portal) SSO sessions cannot refresh | TwoFactorController.php:260 |
| 14 | Bug | Unknown SSO provider slug in callback causes 500 | SsoAuthController.php:74 |

---

## 1. 2FA bypass via /generate-qr (High)

**Cause:** `getQrCode` only needs a valid `temp_token` (issued after the password check). `setupTwoFactor` returns the QR for the *existing* secret when one is set. No `two_factor_verified` check, no throttle.

**Reproduce** (victim has 2FA already enrolled, attacker knows only the password):
```bash
# 1. password step
curl -s -X POST $BASE/login -H 'domain-name: ORG' -H 'Content-Type: application/json' \
  -d '{"email":"victim@org.test","password":"<password>"}'
# -> data.temp_token

# 2. fetch the enrolled secret as a QR code
curl -s -X POST $BASE/generate-qr -H 'domain-name: ORG' -H 'Content-Type: application/json' \
  -d '{"temp_token":"<temp_token>"}'
# -> data.qr_code (SVG). Scan/decode it: otpauth://...secret=XXXX

# 3. generate a TOTP from that secret and finish login
curl -s -i -X POST $BASE/verify-2fa -H 'domain-name: ORG' -H 'Content-Type: application/json' \
  -d '{"temp_token":"<temp_token>","code":"<totp>"}'
# -> 200 with access_token / refresh_token cookies
```
**Expected (secure):** step 2 rejected (403/409) for an already-verified user.
**Fix:** in `getQrCode`, refuse when `$user->two_factor_verified` is true; throttle the route.

## 2. SSO integration secrets exposed and not tenant-scoped (High)

**Cause:**
- `configuration_data` (with `client_secret`) is plaintext JSON and returned by `getSsoIntegrations`, create and update responses.
- `updateSsoIntegration` / `updateStatus` use `SsoSetup::where('id', $id)->first()` with no `organization_id` filter.
- Routes only have `auth:api` + `check.scope`; no permission middleware.
- `getProviderSsoIntegrations` has no org filter (may be shadowed by `sso-providers/{id?}`; confirm).

**Reproduce** (two test orgs A and B, a low-privilege user in A):
```bash
# secrets visible to any logged-in user
curl -s $BASE/sso-integrations -H 'domain-name: ORG_A' -b cookies.txt
# check data[].configuration_data.client_secret

# does this unscoped route answer, or is it shadowed?
curl -s $BASE/sso-providers/integrations -H 'domain-name: ORG_A' -b cookies.txt
# if it lists other orgs' setups -> cross-tenant secret leak; note their ids

# cross-tenant tamper: use org B's SsoSetup id while logged in to org A
curl -s -X POST $BASE/sso-integrations/update-status/<ORG_B_SETUP_ID> \
  -H 'domain-name: ORG_A' -b cookies.txt -H 'Content-Type: application/json' \
  -d '{"status":"inactive"}'
# org B's SSO is now switched to password login
```
**Fix:** scope every lookup by `$request->organization->id`; add permission middleware; encrypt `configuration_data` (`encrypted:array` cast); never return `client_secret`.

## 3. SSO `state` not validated (High)

**Cause:** `redirect()` caches `sso_state:<uuid>` but `callback()` never reads it (`grep sso_state app` shows only the write).

**Reproduce (login CSRF):**
1. Attacker (own IdP account in the org's IdP) calls `GET $BASE/sso/google/redirect` and completes the IdP consent, stopping at the browser redirect to `/sso/callback?code=<A_CODE>&state=<any>`.
2. Attacker sends the victim the link `FRONTEND/sso/callback?code=<A_CODE>&state=anything`.
3. Victim's browser completes the callback and is logged in as the attacker.

Quick check: `curl "$BASE/sso/google/callback?code=x&state=not-a-real-state" -H 'domain-name: ORG'` should fail with "invalid state"; instead it proceeds to token exchange.
**Fix:** `Cache::pull('sso_state:'.$state)`, require it to exist, and match org + provider; bind state to the browser session/cookie.

## 4. Email-only identity trust (Medium)

**Cause:** user is matched by email from the profile (`mail`, `userPrincipalName`, ...). Google `email_verified` is not checked; `provider_id` is overwritten each login. The Microsoft `common` fallback exists, but `validateSsoCredentials` requires `tenant_id`, so verify it is truly unreachable before rating this higher.

**Reproduce:** configure Microsoft SSO with a multi-tenant app; sign in from a different Entra tenant where you set `mail` to a victim's address; login as the victim succeeds. Also: log in as the same email with a second Google account (different `sub`) and check `users.provider_id` changes.
**Fix:** require verified email claim, pin tenant id, and compare stored `provider_id` (the unused `SsoIdentity` model looks intended for this).

## 5. Vendor SSO not org-scoped (High)

**Cause:** `VendorDetail::where('email', $email)->first()` with no organization link check (the password path uses `OrganizationVendor`).

**Reproduce:** vendor `v@x.test` exists only under org B. Org A has SSO configured. Complete SSO as `v@x.test` against org A with `portal=vendor`:
`GET $BASE/sso/google/callback?code=<code>&state=<s>&portal=vendor` with `domain-name: ORG_A` -> success cookies issued.
**Fix:** require an `OrganizationVendor` row for (vendor_id, org A).

## 6. SSO skips 2FA, token in JSON body (Medium)

**Cause:** default portal creates a personal token with scope `2fa:verified`, sets `two_factor_verified=true`, and returns `token` in the response body (other flows use httpOnly cookies).
**Reproduce:** complete SSO as a default-portal user; inspect the JSON (`data.token`) and the DB flag. Then try password login for that user: the QR enrollment step is skipped although no TOTP was ever set up.
**Fix:** use cookies like other flows; do not flip `two_factor_verified` from SSO; decide explicitly whether the IdP's MFA is trusted.

## 7. Reset link / OTP leaked outside production (High)

**Cause:** `app()->environment('production')` is the only guard.
**Reproduce (on QA):**
```bash
curl -s -X POST $BASE/forgot-password -H 'domain-name: ORG' -H 'Content-Type: application/json' \
  -d '{"email":"victim@org.test"}'
# message contains the reset link -> take the _token
curl -s -X POST $BASE/forgot-password/update -H 'Content-Type: application/json' \
  -d '{"token":"<_token>","password":"NewPassw0rd!x"}'
# same leak for MFA: POST /forgot-mfa/send-otp {"email":...} -> OTP in message
```
**Fix:** remove from responses entirely; use a mail catcher (Mailpit) for tests.

## 8. Forgot-MFA OTP brute force (Medium)

**Reproduce:**
```bash
curl -s -X POST $BASE/forgot-mfa/send-otp -H 'domain-name: ORG' -H 'Content-Type: application/json' -d '{"email":"victim@org.test"}'
# then loop 000000..999999 (no 429 appears)
curl -s -X POST $BASE/forgot-mfa/verify-otp -H 'domain-name: ORG' -H 'Content-Type: application/json' -d '{"email":"victim@org.test","otp":"123456"}'
```
Success replaces the victim's TOTP secret and sets `two_factor_verified=false`.
**Fix:** throttle both routes, cap attempts per OTP (invalidate after 5), and bind to org.

## 9. Brute force / enumeration (Medium)

**Reproduce:**
```bash
# enumeration (no throttle)
curl -s -X POST $BASE/check-email -H 'Content-Type: application/json' -H 'domain-name: ORG' -d '{"email":"nobody@org.test"}'   # 400 vs 200 for real
curl -s -X POST $BASE/forgot-mfa/send-otp ... unknown email -> 404; existing inactive -> 403
# 2FA guessing: 5/min per IP only; temp_token survives failures
for i in $(seq 1 20); do curl -s -X POST $BASE/verify-2fa ... -d "{\"temp_token\":\"T\",\"code\":\"$(printf %06d $i)\"}"; done
```
Also time `/login` for unknown vs known email (Hash::check skipped for unknown).
**Fix:** per-account + per-IP throttling, invalidate `temp_token` after N failures, uniform responses, always run a dummy hash.

## 10. Password cached after login (Medium)

**Reproduce:** log in, then read the cache (database/redis) key `temp_token:<uuid>`; `password` is `encrypt()`ed with `APP_KEY` and decryptable. **Fix:** store a server-side "password verified" marker, not the password, and issue tokens via an internal grant.

## 11. Cookie Secure flag (Medium)

**Reproduce:** log in on QA and inspect `Set-Cookie` for `access_token` / `refresh_token`: check `Secure`, `HttpOnly`, `SameSite`. Compare QA and prod `SESSION_SECURE_COOKIE`.

## 12. Verbose errors / logging (Low)
Trigger an SSO update failure and read the message (raw exception text); `verifyTokenCookie` logs ids on every success.

## 13. Policy-portal SSO refresh bug

**Reproduce:** complete SSO with `portal=policy`, then `curl -X POST $BASE/refresh-token -d '{"portal":"policy"}' -b cookies.txt` -> `invalid_client` (HTTP 500), because tokens were issued by the `employees` client but refresh uses `users`.

## 14. SSO callback 500 on unknown provider

**Reproduce:** `curl "$BASE/sso/nonexistent/callback?code=a&state=b" -H 'domain-name: ORG'` -> HTTP 500 (null dereference at line 74 before the null check).

---

## Recommended order
1, 2, 5, 7, 3 first (exploitable today), then 8-10, 4/6, 11-14. Add a Playwright/API regression test per item in `Stakflo-AutomationTests`.

---

# Addendum: Invites and Session Timeout

Static review again; nothing below has been executed. `BASE`, `ORG` and the `domain-name` header convention are as above.

## A. Invite flow: how it works today

| Item | Behaviour | Source |
|------|-----------|--------|
| Create invite | `POST /user/invite` (`create_users` permission). Creates the user (new) or reuses the existing one, creates a `UserWebToken`, creates a `user_role_organizations` row with status `inactive` | UserController.php `inviteSendLink` |
| Token | `Str::random(64)`, 24h (`TOKEN_EXPIRY_REGISTRATION_HOURS`) | config/token_expiry.php |
| Resend | `POST /user/resent-invite` (`resend_invite_users`); replaces the token, 24h, status becomes `resent-invited`; only for inactive/invited members; cross-org only for platform super admin | OrganizationController.php `resentLink` |
| Verify | `GET /user/register/verify/{token}` (UserController) and `GET /register/verify-link/{token}` (AuthController); both public | routes/user.php, routes/api.php |
| Complete | `POST /user/register/complete` (UserController) and `POST /complete-registration` (AuthController). **Two parallel implementations with different behaviour** | |
| After complete | membership becomes `active`; 2FA secret generated; the AuthController variant sends a welcome mail and rotates the token | |

### Invite findings

**A1 (High): invite link returned in the API response in production.**
`inviteSendLink` sets `$responseData['verify_link'] = $verifyLink;` unconditionally. Only the "testing suffix" is environment-gated.
Reproduce: `POST $BASE/user/invite {"email":"new@x.test","name":"N","role_id":"<id>"}` as a user with `create_users`; read `data.verify_link` in the response (also on production).
Impact: the inviter can accept the invite on the invitee's behalf and set the password.

**A2 (High): cross-tenant takeover of an existing account through invite.**
Inviting an email that already belongs to a user (in any org) creates a fresh token for that existing user (`User::where('email', ...)->first()`; only "already in this org" is checked). `completeRegistration` then overwrites `name`, `password` and `google2fa_secret` and returns an access token, with no `is_completed` or ownership check.
Reproduce (two test orgs; admin of org A with `create_users`; victim registered in org B):
```bash
curl -s -X POST $BASE/user/invite -H 'domain-name: ORG_A' -b adminA.txt -H 'Content-Type: application/json' \
  -d '{"email":"victim@orgB.test","role_id":"<roleA>"}'            # data.verify_link -> token
curl -s $BASE/user/register/verify/<token> -H 'domain-name: ORG_A'
curl -s -X POST $BASE/user/register/complete -H 'domain-name: ORG_A' -H 'Content-Type: application/json' \
  -d '{"token":"<token>","name":"x","password":"NewPassw0rd!x"}'
# then log in as victim@orgB.test with the new password
```
Fix: for existing completed users, do not allow password/2FA overwrite via invite; add the membership only after the user confirms while logged in.

**A3 (High): invite token is replayable for its full 24h.**
UserController `verifyLink` sets `is_used=true` on any GET; `completeRegistration` sets `is_used=false` after completing but never invalidates the token (the AuthController variant rotates it, this one does not). Anyone holding the link can `GET verify` again and `POST complete` again to reset the password and TOTP secret of the now-active account until `expires_at`.
Reproduce: complete registration once, then repeat the same two calls with the same token and a different password; it succeeds. Log in with the second password.
Fix: delete or mark the token consumed at completion; reject when the user is already `is_completed`.

**A4 (Medium): password-reset tokens are accepted by the registration endpoints.**
UserController `checkTokenValidity` does not exclude `purpose = password_reset` (the AuthController version does). A reset token works with `register/verify` + `register/complete`, bypassing the reset flow's checks.

**A5 (Medium): registration completion flips the org's SSO setup to password login.**
AuthController.php:183-188 does `ssosetup()->updateOrCreate(['organization_id' => ...], ['sso_provider_id' => login, 'status' => 'active'])`. It is keyed on org only, so an org using Google/Microsoft SSO is silently downgraded (and its row overwritten) when any invited user completes registration through `/complete-registration`.
Reproduce: org with active SSO; invite a user; complete via `/complete-registration`; `POST /check-domain` now returns `auth_type: login`.

**A6 (Medium): `user/register/complete` returns a bearer token in the JSON body** (`createToken('registration-token')`, no scope). It is a personal access token with Passport's default long lifetime (see S8).

**A7 (Low/Medium): no throttle on invite and resend**, only the global 500/min API limit. This allows email bombing and invite spam. The public verify/complete routes also have no specific throttle (tokens are 64 chars, so brute force is not realistic).

**A8 (Low): weak email validation** on invite: `regex:/^.+@.+\..+$/` accepts spaces and multiple `@`. Use `email:rfc,dns` and a `max`.

**A9 (Low): no invite cancel/revoke endpoint found** in `routes/user.php`; a pending invite token stays valid until expiry. Inviting an existing user also leaves multiple live tokens.

**A10 (Info): resend** replaces the token (the old link dies), checks membership state, and is permission-gated. This part is sound. `Str::random(40).$request->_token.Str::random(40)` includes an unused request value; harmless but should be removed.

## B. Session timeout: how it works today

| Setting | Default | Env var | Notes |
|---------|---------|---------|-------|
| Access token TTL | 15 min | `PASSPORT_ACCESS_TOKEN_TTL_MINUTES` / `_SECONDS` | Cookie lifetime matches |
| Refresh token TTL | 7 days | `PASSPORT_REFRESH_TOKEN_TTL_DAYS` | rolling, new refresh token on each refresh |
| Idle timeout | 30 min | `PASSPORT_IDLE_TIMEOUT_MINUTES` | 0 disables |
| MFA temp token | 5 min | `MFA_TEMP_TOKEN_TTL_MINUTES` | cache `temp_token:*` |
| Password reset link | 60 min | `TOKEN_EXPIRY_PASSWORD_RESET_MINUTES` | |
| Forgot-MFA OTP | 5 min | `TOKEN_EXPIRY_FORGOT_MFA_OTP_MINUTES` | |
| Web session (Laravel) | 120 min | `SESSION_LIFETIME` | web stack / Pulse only |
| Password expiry | 90 days, warn 14 | `config/password.php` | `EnforcePasswordExpiry` allows only change-password/logout |

Mechanics:
- Idle clock: cache key `oauth_idle:{userId}`, **one clock per user across all devices** (`SessionIdle`). It is touched at token issue (non-refresh grants) and on every authenticated API request (`EnforceSessionIdleTimeout`, in the `api` group). Refresh does not touch it.
- When expired: the API call returns 401 `idle_timeout`, revokes all tokens for the user and clears both cookies. The refresh grant also checks idle and revokes.
- Logout revokes the current token and refresh token; `logout-all` revokes all. Password reset revokes all; change-password revokes all except the current session.
- Frontend (`service.tsx`): on 401 it tries `/refresh-token` once per request (single in-flight promise); on `idle_timeout` it does not retry and sends the user to login.

### Session findings

**S1 (Medium): idle enforcement fails open when the clock is missing.** `isExpired()` returns false when the cache key is absent. A cache flush, eviction, TTL end, or a non-shared cache driver (file/array per instance) revives every idle session. Confirm `CACHE_STORE` on QA/prod is shared and persistent (Redis/database).

**S2 (Medium): shared idle clock across devices.** Activity on one device keeps a stolen refresh token or an abandoned session on another device alive. Use a per-session (token id) key.

**S3 (Medium): no absolute session lifetime.** Refresh tokens roll for 7 days at each refresh, and idle is the only other limit, so a continuously active (or polling) session never ends. Add a hard cap (e.g. 12h or 24h) tied to the original login time.

**S4 (Medium): endpoints that do not enforce idle.** `verify-token-cookie`, `verify-access-token` and `socket-auth` validate only the JWT and DB token. A session that is already idle-expired still verifies until the next regular API call revokes it. Any frontend background polling (notifications, socket auth, batch polling in `service.tsx`) would also keep the idle clock alive, so the 30 min timeout may never trigger.
Reproduce: leave a logged-in tab on a page that polls; observe whether `idle_timeout` ever appears after 30+ min.

**S5 (Medium): no refresh-token reuse detection.** A replayed (already rotated) refresh token returns an error but does not revoke the new token family; the failure is only logged with a fingerprint. Theft of a refresh token is therefore undetected.

**S6 (Medium): SSO default-portal token stored in `localStorage`** (`loginSessionHelpers.ts:287` `authToken`; `tempToken` also saved at line 110). XSS can read it. All other flows use httpOnly cookies.

**S7 (Low/Medium): cookie clearing may not work when `COOKIE_DOMAIN` is set.** Cookies are created with `config('app.cookie_domain')` but `Cookie::forget('access_token')` (logout, logout-all, refresh failure, idle) passes no domain, so the browser may keep the cookies. Tokens are revoked server-side, so the impact is stale cookies and refresh loops.
Check: set `COOKIE_DOMAIN` and inspect `Set-Cookie` on logout.

**S8 (Medium): personal access tokens use Passport's default lifetime.** Only `tokensExpireIn` and `refreshTokensExpireIn` are set in AppServiceProvider.php:87-88. `createToken(...)` (SSO default portal, `registration-token`) is not covered, so expect months, with no refresh and no cookie. Add `Passport::personalAccessTokensExpireIn(...)` or stop issuing them.

**S9 (Low): password expiry never starts when `password_changed_at` is null** (`PasswordExpiry::expiresAt` returns null). Verify that invited users, SSO-created users and reset users get this column set.

**S10 (Low): MFA temp token** is valid 5 min and consumed only on a successful `verify-2fa`; failed attempts do not shorten it (see issue 9).

### Reproduce session checks
```bash
# idle timeout: set PASSPORT_IDLE_TIMEOUT_MINUTES=1 on QA, log in, wait 90s with no calls
curl -s -i $BASE/main-dashboard -H 'domain-name: ORG' -b cookies.txt     # expect 401 + errors.auth=["idle_timeout"]
curl -s -i -X POST $BASE/refresh-token -b cookies.txt                     # expect 401 (tokens revoked)

# shared clock (S2): log in on device A and B, keep calling the API on B, then call on A after > timeout; A stays valid

# stale idle clock after cache flush (S1): log in, wait past idle, run `php artisan cache:clear`, call API -> 200 (should be 401)

# refresh replay (S5): POST /refresh-token with cookie R1 -> gets R2; POST again with R1 -> 401, then check whether R2 still works

# verify endpoints (S4): after idle expiry, POST /verify-token-cookie -> still 200 until another regular API call
```

## Updated priority
1. A2, A3, A1 (account takeover through invites), then 1, 2, 5, 7, 3 from the main list.
2. S1-S5 and S8 (session hardening), A4-A7.
3. S6, S7, A8-A10, S9, S10.

---

# Addendum 2: Employee, Vendor and Auditor portals

Static review of `Employee/AuthController`, `Vendor/AuthController`, `Auditor/AuthController` and their routes. Nothing below has been executed.

## Portal comparison

| Portal | Login | MFA | Rate limit | Token delivery |
|---|---|---|---|---|
| Admin (main) | password, then TOTP | yes | login 15/min, 2FA 5/min per IP | httpOnly cookies |
| Employee (policy) | password, or email OTP | none | 10/min per IP | cookies on login/OTP; raw tokens in body after registration |
| Vendor | password | none | 10/min per IP | cookies |
| External auditor | password | none | 10/min per IP | cookies |

Carried over from the main portal: reset link / OTP leaked when `APP_ENV != production` (H5 pattern in employee reset, employee login OTP, vendor reset, auditor reset); shared session/idle/refresh code (S1-S5, S7); SSO issues for employee and vendor (issues 2-5).

## Employee

**E1 (High): registration token replay.** `completeRegistration` sets `is_used=false` afterwards but never consumes the token; `verifyLink` accepts GET and POST and sets `is_used=true` again. Anyone with the invite link can reset an active employee's password until `expires_at` (24h). Same pattern as A3 but a separate code path, so fixing A3 does not fix this.
Reproduce: complete registration once (`POST /employee/...complete registration` with token T), then `GET /employee/verify-link/T` and complete again with a different password; log in with it.
Fix: rotate or delete the token at completion; reject if `reg_status` is already `active` and a password is set.

**E2 (Medium): invalid token causes HTTP 500.** `Organization::find($tokenData->organization_id)` runs before the `! $tokenData` check (Employee/AuthController.php:146-147).
Reproduce: `POST` complete-registration with a random token -> 500 instead of 400.

**E3 (Medium): raw tokens in the response body.** `completeRegistration` returns `'token' => $token` (includes `data.access_token` and `data.refresh_token`) and sets no cookies.
Reproduce: complete registration and read the JSON.

**E4 (Medium): email OTP login is single-factor and weakly protected.** 6-digit OTP, 10 min, `throttle:10,1` per IP on send and verify; failed guesses do not invalidate the OTP; `Email not found` (404) reveals which emails exist; OTP is returned in the response outside production.
Reproduce: `POST /employee/login/send-otp {"email":"..."}`, then loop `POST /employee/login/verify-otp` with codes; no lockout beyond the per-IP limit. Unknown email -> 404.

**E5 (Low): `verifyLoginOtp` returns HTTP 200 with a "user not found" message** when the employee does not exist (successResponse used for an error).

**E6 (Medium, confirm): refresh may fail for every employee session.** `TwoFactorController::refreshToken` maps `policy` to the `users` client, but employees are issued by the `employees` client (separate env ids in config/passport_clients.php). Affects password and OTP logins, not only SSO (same root cause as issue 13). Depends on the `portal` value the frontend sends.
Reproduce: log in to the employee portal, wait for the 15 min access token to expire (or set the TTL to 1 min), trigger an API call and watch `POST /refresh-token {"portal":"..."}`; expect `invalid_client` (HTTP 500) and a forced logout.

## Vendor

**V1 (Medium): account status revealed before the password check.** `authenticateVendorForOrganization` returns `Account not active for this organization` (403) before `Hash::check`, so an email's existence and status in an org can be learned without a password. Wrong passwords return different text (`Invalid credentials` vs `Invalid email or password`).
Reproduce: `POST /vendor/login` with a known inactive vendor email and any password -> 403 with the status message; unknown email -> 401.

**V2 (Low): activation can be too broad.** In `completeRegistration`, when the token's `organization_id` is null, `OrganizationVendor::where('vendor_id', ...)->when(...)->update(['status' => 'active'])` activates every organization membership for that vendor.

**V3 (Low): login response returns the whole `VendorDetail` model with relations.** Only `password` and timestamps are hidden; review what else is exposed.

**V4 (Info): registration is sound.** It rejects already-active accounts and rotates the token.

## Auditor

**AU1 (Medium): enumeration.** `Unauthorized. External auditor access only.` vs `Invalid email or password` shows which emails belong to external auditors.
Reproduce: `POST /auditor/login` with a non-auditor email vs an auditor email with a wrong password.

**AU2 (Info): the invite flow is the model to copy.** Token scoped to `purpose = auditor_invite` and the auditor type, rotated after use.

## Regression tests to add (per portal)
- Registration completion twice with the same token returns 400 (admin H8/A3, employee E1; vendor and auditor must keep passing).
- Invalid token on complete-registration returns 400, never 500 (E2, issue 14).
- No raw tokens in any JSON body (E3, A6, S6).
- Wrong password and unknown email return identical status and message on all login endpoints (V1, AU1, E4, issue 9).
- OTP and reset links never appear in responses in any environment (H5, E4).
- Employee refresh after access token expiry succeeds (E6, issue 13).
- OTP and 2FA brute force is blocked after N failures (E4, issues 8-9).

---

# Retest status after developer fixes (code re-read 2026-12-01)

Static re-read of the current code; **not executed**. IDs are the Jira ticket IDs (H1-H9, M1-M24, L1-L11), not the section numbers above.
Result: **39 pass, 5 open** (M24, L2, L4, L5, L6).

## Open
| ID | What is left | Where |
|---|---|---|
| M24 | No MFA on employee, vendor, external auditor portals (confirm if accepted as design) | Employee/Vendor/Auditor AuthController |
| L2 | `$e->getMessage()` appended to SSO integration error responses; `verifyTokenCookie` logs ids on success | SsoIntegrationController.php:84,131,177; AuthController.php:706 |
| L4 | No throttle on `user/invite` and `user/resent-invite` | routes/user.php |
| L5 | Invite email validation still `regex:/^.+@.+\..+$/` | UserController.php:379,1432 |
| L6 | No endpoint to cancel a pending invite found | routes |

## Passed, with what to retest
| ID | Fix seen in code | Retest on QA |
|---|---|---|
| H1 | `getQrCode` returns 403 if `two_factor_verified`; throttle `auth-generate-qr` | Enrolled user: login, then `/generate-qr` with temp_token -> 403 |
| H2 | Lookups scoped by org; `user.permission:sso_setup_view`; `EncryptedConfiguration` cast; API returns `has_client_secret` only | Org A user calls update/update-status with org B id -> 404/403; GET never returns `client_secret`; DB value is encrypted |
| H3 | Random single-use `state`, bound to org, provider and browser cookie (`sso_bind_*`) | Callback with fake/reused state, or opened in another browser -> 400 |
| H4 | Vendor SSO scoped to the org's `OrganizationVendor`; status checked | Vendor from org B via org A SSO -> 404 |
| H5, H6 | `TestSecrets` gate (off unless `EXPOSE_TEST_SECRETS`, never in production) | Reset, OTP, invite and resend responses contain no link/OTP; verify env flag is false on QA/prod |
| H7 | Registered users get an accept/decline invitation (`invited` status), no token | Invite existing user: password and TOTP unchanged, membership `invited` until accepted |
| H8, H9 | Completion refuses accounts with a password; employee token rotated | Complete registration twice with the same token -> 409/400 |
| M1 | Google `email_verified`; `provider_id` mismatch refused | Second provider account with the same email -> 403 |
| M2, M3 | SSO leaves `two_factor_verified` alone; cookies not body token; no `authToken` in `localStorage` | Inspect SSO response and browser storage |
| M4 | Forgot-MFA endpoints removed; admin `user/reset-mfa` | Old routes -> 404; confirm the UI no longer calls them |
| M5, M6 | `LoginGuard` lockout and dummy hash on all portals; per-email throttles | 10 wrong passwords -> 429, same for unknown email; compare timings |
| M7 | Password removed from `temp_token` | Inspect cache entry |
| M8 | `SESSION_SECURE_COOKIE` / `HTTP_ONLY` default true | `Set-Cookie` flags on QA |
| M9, M11 | Reset and invitation tokens rejected by register endpoints; no bearer token in `user/register/complete` | Use a reset token on `/user/register/verify` -> 400 |
| M10 | SSO setup created only when none exists | Complete registration in an SSO org; `auth_type` unchanged |
| M12-M17 | `AuthSessions` per-device session; missing session fails closed; refresh reuse ends the session; absolute 480 min; personal tokens 15 min; verify/socket endpoints check timeouts | Cache flush -> 401; replay an old refresh token after 30 s -> session ended; two devices keep separate clocks |
| M18-M23 | Employee null check, no raw tokens, OTP burn on wrong guess, `employees` refresh client, vendor password before status, auditor uniform error | Per-portal API tests in the regression list above |
| L1, L3, L7-L11 | Provider null check; `AuthCookie` domain; password-expiry fallback; temp-token shortening; employee OTP error; vendor token/payload fixes | Per-item API test |

## Environment checks (not code)
- `EXPOSE_TEST_SECRETS` is `false`/unset on every shared environment.
- `PASSPORT_IDLE_TIMEOUT_MINUTES`: `.env.example` has 1440 (24h) vs code default 30; confirm the deployed value.
- `CACHE_STORE` (database) is shared by all app servers, otherwise every session fails closed.
- Existing `sso_setup` rows for Microsoft all have `tenant_id` (code still falls back to `common` when empty).
- `login/discover` reveals `sso` vs `password` for existing users (minor, throttled).
