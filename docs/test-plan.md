# Stakflo — E2E Test Plan

> Companion to [`test-analysis.md`](./test-analysis.md). Scenario IDs are stable and will be used in test titles (`test('AUTH-001 …')`) and tags (`@p0 @auth @api`).
> **Layer**: UI = browser · API = `APIRequestContext` · HY = hybrid (API setup, UI assert). **P** = priority.

## 0. Strategy

| Topic | Decision |
|---|---|
| Repo | `Stakflo-AutomationTests` (standalone; never imports app code) — Playwright + TypeScript |
| Auth | One token chain **per worker slot per role**, logged in lazily through the UI and persisted in `.auth/<env>/worker-<n>/<role>.json`. Rotated cookies are written back after every test and refreshed across runs (refresh token = 7 days). A shared state is impossible because refresh revokes the previous pair (AUTH-052). Built-in RFC 6238 TOTP, a cross-worker MFA limiter (5/min/IP throttle), codes submitted only with ≥5 s left in the step |
| Mail | **No mailbox available**: email-dependent scenarios are `fixme` (policy OTP login, invite completion, password/MFA reset) |
| Data | Every test creates its own data via API with a unique run prefix (`e2e-<runId>-<worker>`) and deletes it in fixture teardown. A nightly sweeper deletes leftover `e2e-*` data |
| Parallelism | `fullyParallel`. Specs never share mutable entities. Auth-negative and throttle specs run in a separate **serial** project |
| Tenancy | Org **A** (primary) and org **B** (cross-tenant) per env |
| Envs | **QA and staging only**, full CRUD |
| Tags | `@smoke @p0 @p1 @p2 @auth @rbac @portal @api @negative @edge @external @readonly @destructive` |
| Mocking | `page.route()` for 4xx/5xx, network failure, LLM/SSO/integration calls |

Roles under test: `super_admin`, `sq1_admin`, `sq1_user`, `admin`, `grc`, `user`, `viewer`, `auditor`(internal), `external_auditor` (auditor portal), `employee` (policy portal), `vendor` (vendor portal), plus one **custom role**.

---

## 1. Authentication — Admin portal (AUTH)

### Positive
| ID | Scenario | Layer | P |
|---|---|---|---|
| AUTH-001 | Valid email → password → TOTP → lands on `/dashboard`; `access_token`/`refresh_token` cookies are HttpOnly | UI | P0 |
| AUTH-002 | First-time user: QR shown at `/authentication/mfa-scan-qr-code`, enrol with the secret from the QR → `/authentication/mfa-verify` → dashboard; second login skips the QR | UI | P0 |
| AUTH-003 | Deep link while logged out (`/risk/register`) → login → returns to `/risk/register` | UI | P1 |
| AUTH-004 | Multi-org user → `/select-organization` → choose org B → `domain-name` = B on requests | UI | P1 |
| AUTH-005 | Org with incomplete onboarding → redirected to `/compliance-onboarding`; finishing it → dashboard | HY | P1 |
| AUTH-006 | Forgot password: request → Mailpit link → set a valid new password → login works with the new password and fails with the old one | HY | P0 |
| AUTH-007 | Forgot MFA: send OTP (Mailpit) → verify → re-enrolment QR | HY | P1 |
| AUTH-008 | Logout → cookies cleared, `/dashboard` → `/login`, back button doesn't reveal protected data | UI | P0 |
| AUTH-009 | Logout-all: sessions in context 1 and 2 → logout-all in 1 → next API call in 2 returns 401 → redirect to login | HY | P1 |
| AUTH-010 | Proactive refresh: with a short access TTL env (or a clock fast-forward), `/refresh-token` is called before expiry and the user stays signed in | UI | P1 |
| AUTH-011 | Invite user → registration link → complete registration with a valid password → first login | HY | P0 |

### Negative
| ID | Scenario | Layer | P |
|---|---|---|---|
| AUTH-020 | Unknown email at the check-email step → error message, stays on the email step | UI | P0 |
| AUTH-021 | Wrong password → "Invalid email or password" (no user enumeration difference vs. an unknown email at `/login`) | UI+API | P0 |
| AUTH-022 | Wrong TOTP → error, input refocused. Previous/next-step code rejected (window 0) | UI+API | P0 |
| AUTH-023 | Expired temp token (>5 min) → verify-2fa returns 401 "Session expired" → back to login | API | P1 |
| AUTH-024 | Reused temp_token after a successful verify → 401 | API | P1 |
| AUTH-025 | Registration not completed → 403 "complete registration first" | API | P1 |
| AUTH-026 | User valid but not a member of the `domain-name` org → error | API | P0 |
| AUTH-027 | Throttle: 16th `/login` within 1 min → 429. 6th `/verify-2fa` → 429; UI shows a friendly message | API (serial) | P1 |
| AUTH-028 | Empty email/password, invalid email format, email >255, password >128 → client validation messages | UI | P2 |
| AUTH-029 | Reset link expired (>60 min, via DB/time manipulation or a stale token) or reused → error page | HY | P1 |
| AUTH-030 | Reset with weak passwords: <12, no uppercase, no symbol, leading/trailing space, breached (`Password123!`-style), same as current, mismatched confirmation → each specific message | UI+API | P0 |
| AUTH-031 | Network down during login (`route.abort()`) → network error toast, no crash | UI | P2 |
| AUTH-032 | `/login` returns 500 → error shown, form stays usable | UI | P2 |
| AUTH-033 | SSO org: `sso/{provider}/redirect` fails → "Unable to start SSO login" | UI (mock) | P2 |

### Auth edge cases
| ID | Scenario | Layer | P |
|---|---|---|---|
| AUTH-040 | Tampered `access_token` cookie → 401 → refresh attempt → fails → redirect to login with an "expired" toast | UI | P0 |
| AUTH-041 | Deleted `refresh_token` + expired access token → single refresh call (not a burst) → login | UI | P1 |
| AUTH-042 | Idle timeout (env with a short `PASSPORT_IDLE_TIMEOUT_MINUTES`) → 401 `idle_timeout` → no refresh attempt, login page shows the inactivity message | UI | P1 |
| AUTH-043 | Session expires mid-form (route `/me`/save → 401 + refresh 401) → redirected; unsaved data behaviour documented | UI | P1 |
| AUTH-044 | Password expired (`password_expired`) → forced to `/profile-settings/change-password`; other pages blocked | HY | P1 |
| AUTH-045 | Password-expiry warning dialog shown once per day within 14 days | HY | P2 |
| AUTH-046 | Concurrent sessions on 2 browsers both work; logout in one keeps the other (only the current token is revoked) | HY | P1 |
| AUTH-047 | Signed-in user opens `/login`, `/tprm-login`, `/auditor-login`, `/policy-login` → 403 page (not the login form) | UI | P1 |
| AUTH-048 | Browser back after logout, refresh during the MFA step (temp token survives?), double-click "Verify" → one request | UI | P2 |
| AUTH-049 | Remember-me: **no feature found in code** — confirm requirement; placeholder test skipped | — | — |
| AUTH-050 | Account lockout: **not implemented** (throttle only) — AUTH-027 covers it; confirm requirement | — | — |

---

## 2. Multi-portal (PORTAL)

| ID | Scenario | Layer | P |
|---|---|---|---|
| PORTAL-001 | Policy login: email → OTP from Mailpit → `/policy-dashboard`; wrong/expired (10 min) OTP rejected; resend OTP | HY | P0 |
| PORTAL-002 | Vendor login → `/tprm-assessment-list`; wrong password; forgot/reset password via Mailpit | HY | P0 |
| PORTAL-003 | Auditor login → `/audits/active-audits`; wrong password; forgot/reset; access window ended → 403 `ACCESS_ENDED_MESSAGE` and UI message | HY | P0 |
| PORTAL-010 | **Vendor session ⇏ admin**: vendor context opens `/dashboard`, `/risk/register` → 403 page. API `GET /me` with the vendor cookie → 401/403 | UI+API | P0 |
| PORTAL-011 | **Employee session ⇏ admin/vendor/auditor** (UI + API, `auth:api` endpoints → 401) | UI+API | P0 |
| PORTAL-012 | **Auditor session ⇏ admin writes**: any POST/PUT/DELETE behind `check.membership:write` → 403 "Auditors have read-only access" | API | P0 |
| PORTAL-013 | **Admin session ⇏ vendor/policy portals**: `/tprm-assessment-list`, `/policy-dashboard` → 403/redirect; `auth:vendors` API → 401 | UI+API | P0 |
| PORTAL-014 | Policy portal: signed-in employee navigating to any non-policy route → 404 page | UI | P1 |
| PORTAL-015 | `portal` localStorage tampered (`admin` → `vendor` and the reverse) with a valid cookie → UI blocks, API still enforces the guard | UI | P0 |
| PORTAL-016 | Same email as admin user **and** employee **and** vendor contact (if allowed) → each portal authenticates the right identity; no cross-leak | HY | P1 |
| PORTAL-017 | Two portals in two contexts in parallel → logging out of one doesn't affect the other | UI | P1 |
| PORTAL-018 | Portal-specific redirects: unauthenticated `/tprm-assessment-list` → `/tprm-login` (return path remembered), `/policy-dashboard` → `/policy-login`, auditor routes → `/auditor-login` | UI | P1 |
| PORTAL-019 | Multi-org selection in each portal (`/tprm-select-organization`, `/auditor-select-organization`, `/policy-select-organization`); pending selection blocks all other routes | UI | P1 |
| PORTAL-020 | Password-expiry redirect per portal (policy → `/policy-forgot`, vendor → `/tprm-forgot-password`, audit → `/auditor-forgot-password`) | UI (mock 401) | P2 |

---

## 3. Role-based access (RBAC)

Generated **data-driven** from one `rbac-matrix.ts` (mirrors analysis §3.2). For **every role × feature**:

| ID pattern | Check | Layer |
|---|---|---|
| RBAC-UI-<feature>-<role> | Allowed → sidebar item visible, page renders, write buttons visible/enabled per Full/Partial/Read-only. Denied → sidebar item hidden | UI |
| RBAC-URL-<feature>-<role> | Denied → direct navigation to the route renders `UnauthorizedContent`/403 (not data) | UI |
| RBAC-API-<feature>-<role> | Denied view → list endpoint returns **403**. Read-only → create/update/delete returns **403**. Allowed → 2xx | API |

Representative P0 cases (explicit):
| ID | Scenario | P |
|---|---|---|
| RBAC-001 | Viewer: create risk / create policy / create evidence / invite user → hidden in UI **and** 403 on API | P0 |
| RBAC-002 | User role: sees only own and group-assigned controls/tasks (`AssignedWorkScope`) — compare to the admin's count | P0 |
| RBAC-003 | GRC: cannot manage user permissions, SMTP, SSO (UI hidden + API 403) | P0 |
| RBAC-004 | Admin: cannot reach platform pages (`/organizations`, `/settings/roles-permissions`, `/compliance/new-frameworks`, `/policy-templates` CRUD) | P0 |
| RBAC-005 | Super Admin: org switcher works; switching tenant changes `domain-name`; "back to Super Admin" restores it | P0 |
| RBAC-006 | Responsibility gates: without `tprm_manager` → vendor question review/bulk-approve 403; with it → 2xx. Same for `internal_auditor` (audit clause/review status) and `hr_lead` | P0 |
| RBAC-007 | Custom role with only `view_tasks`: sidebar shows only Tasks (+ profile); everything else 403 | P1 |
| RBAC-008 | Per-user permission override (grant/revoke) takes effect after `/me` refresh without re-login; reset restores the role defaults | P1 |
| RBAC-009 | **Client-side role tamper**: re-encrypt `authUser.role="Super Admin"` → UI may reveal pages, but every data call → 403 | P0 |
| RBAC-010 | **Cross-tenant**: org-A admin sends `domain-name: B` → 403 on all `permission:`/`user.permission:` endpoints | P0 |
| RBAC-011 | **[SUSPECT] basic-settings**: viewer / external auditor / org-A admin calling `POST /basic-settings/upsert` and `DELETE /basic-settings/{id}` (own org and org B) → expected 403 | P0 |
| RBAC-012 | UI/API mismatches from analysis §3.3(5): `/import-risk` as User/Viewer, `/compliance/:slug` as Viewer, `/employees/upload-employee` as GRC | P1 |
| RBAC-013 | Unguarded UI routes (integrations hub, `/certificates`, `/settings/outbound-integration`, `/email-logs`) as Viewer/User → no data shown, API 403 | P1 |
| RBAC-014 | Platform-operator API bypass (`user.permission`): document the actual behaviour for super_admin on create_evidence/create_vendor and compare with the product decision | P1 |
| RBAC-015 | Role change while logged in (admin demotes user) → the next `/me` reflects reduced access; a stale UI action returns 403 gracefully | P1 |
| RBAC-016 | Deleted/deactivated user with a live session → next request 401 | P1 |

---

## 4. Feature scenarios

### 4.1 Onboarding and organization (ORG) — P0/P1
- **Positive**: Super Admin invites org → owner registers → initial setup → framework selection → clause applicability → dashboard. Edit org info, sectors, custom domain (validate only).
- **Negative**: duplicate domain name; invalid org name (`-abc`, symbols); skip onboarding then deep-link → guarded; non-member reading `organization/info` → 403.
- **Edge**: org name at min/max length, unicode/RTL org names, `'` in the name (`O'Brien & Co`).

### 4.2 Users and access governance (USR) — P0/P1
- **Positive**: invite (each role), resend invite, edit role, assign/unassign org, delete user; groups CRUD + members; responsibilities assignment approve/reject; custom role CRUD.
- **Negative**: invite an existing email; invalid email; name <3 / >50 (also assert the message mismatch "at least 2"); delete self; delete the last admin; expired invite link (24 h); reused invite link.
- **Edge**: 200+ users pagination/search; email with `+tag` and uppercase; concurrent edits of the same role (last write wins / conflict message); double-click Invite → one email.

### 4.3 Frameworks and unified controls (CTRL) — P0
- **Positive**: activate framework; control list filters; open control → assign owner/approver → map evidence/policy → submit for approval → approver approves (`/controls/my-approvals`) → status + readiness % update on the dashboard.
- **Negative**: approve without the approver responsibility → 403; map to a deleted evidence item; API 500 on control load → `/server-error`.
- **Edge**: framework with 1000+ controls (pagination, virtualization); column-visibility persistence (sessionStorage) cleared on logout; back/refresh mid-approval.

### 4.4 Evidence (EVD) — P0
- **Positive**: create manual evidence with a file; URL evidence (http/https); map to controls; delete; download.
- **Negative**: file over the size limit, disallowed type (`.exe`, double extension `a.pdf.exe`), empty file, invalid URL (`ftp://`, `javascript:`), unauthorised delete → 403.
- **Edge**: unicode filename, max link entries, upload interrupted (abort route), duplicate upload double-submit, integration evidence (mocked sync progress polling).

### 4.5 Policies + policy portal (POL) — P0
- **Positive**: create from template, AI-generate (mock cortex webhook `policy-webhook`), import; edit in TipTap; approver flow; publish; assign workforce; employee sees it in `/my-policies` and acknowledges; reminders; archive/unarchive; download.
- **Negative**: title <3/>max, department >50 (message says "30"), description >200, no approver, publish without `publish_policies` → 403, employee of another org can't see it.
- **Edge**: large policy body (paste 100 KB), images/tables in the editor, versioning (`/:policyId/:versionId`), concurrent edits by two admins, employee acknowledges after the policy is archived.

### 4.6 Risk (RSK) — P1 (P0 for register CRUD)
- **Positive**: appetite set + approval; register create (likelihood/impact 1–5 → score), detail, treatment plan, tasks, transfer to vendor, acceptance, residual sign-off; risk library import/map controls; bulk import → preview → confirm/cancel; LLM scoring via `risk-llm/webhook` with fixture JSON (`stakflo-cortex/test_data`).
- **Negative**: likelihood 0/6, identified date in the future, no controls, malformed import file, webhook with a bad token → 401/403.
- **Edge**: boundary scores (1×1, 5×5), import with 0 rows / 5000 rows, duplicate risk names, timezone near midnight for the identified date.

### 4.7 TPRM / vendor portal (VND) — P0
- **Positive**: add vendor → invite → vendor registers → answers assessment, uploads evidence → admin reviews, bulk-approves, sends rejection notice, resets answers → reassign a new assessment; pre-approved vendors; question bank import (preview/approve).
- **Negative**: duplicate vendor email; vendor accessing another vendor's assessment ID (IDOR) → 403/404; review without `tprm_manager`; expired registration link.
- **Edge**: assessment autosave + refresh mid-assessment, 200-question assessment, special characters in answers, network loss during answer save (retry).

**Implemented** (`tests/tprm/`, data in `test-data/tprm/`). The anchor vendor `muthumanick2404@gmail.com` is reused across runs via admin `reset-answers`.

| ID | Scenario | Layer | Status |
|---|---|---|---|
| TPRM-000 | Anchor vendor exists (created once, IDs saved to `test-data/tprm/state/<env>.json`) | API | ✅ |
| TPRM-001 | Create vendor → invited, pending assessment with questions for its data exposure | API | ✅ |
| TPRM-002 | 16 invalid inputs → 422 with a field error (required fields, lengths, phone, date rules) | API | ✅ |
| TPRM-003 | Duplicate business name / email in the org → 422 | API | ✅ |
| TPRM-004 | Boundary/special values accepted (255-char name, unicode, `O'Brien & Sons`, phone 7/15, same-day dates, optional fields omitted, plus-addressing) | API | ✅ |
| TPRM-005 | `@suspect` create accepts what the UI forbids: bad `data_exposure` (201), unknown `category_id` (**500**), letters in phone (201), space in email (201) | API | ❌ confirmed bugs |
| TPRM-006 | Update vendor: valid change persists; invalid exposure, due > end, duplicate name → 422 | API | ✅ |
| TPRM-007 | Resend invite; unknown vendor → 422 | API | ✅ |
| TPRM-008 | Remove vendor; second remove refused | API | ✅ |
| TPRM-009 | New assessment refused while one is open | API | ✅ |
| TPRM-UI-001 | Add vendor through the form (date pickers, comboboxes) → listed | UI | ✅ |
| TPRM-UI-002 | Form: required messages, invalid email, phone/name sanitising, no API call | UI | ✅ |
| TPRM-UI-003 | Duplicate email → server error shown in the form | UI | ✅ |
| TPRM-UI-004 | Duplicate business name → server error shown in the form | UI | ✅ |
| TPRM-VP-001 | Vendor login: valid / wrong password / unknown email; first login confirms the profile | UI | ✅ |
| TPRM-VP-002 | Full cycle (skip AI → answer → submit → review rules → reject one → rejection notice email → vendor sees reason, fixes → resubmit → approve one by one → completed). **Sends emails**; skip with `TPRM_ALLOW_EMAILS=false` | UI+API | ✅ |
| TPRM-VP-003 | Submit with unanswered questions / missing required evidence → 422; evidence upload accepted | API | ✅ |
| TPRM-VP-004 | Answer rules: foreign assessment → 404, missing answer → 422 | API | ✅ |
| TPRM-VP-006 | `@suspect` An option the question does not offer is accepted (200) and stored as "Answered" with an empty answer | API | ❌ confirmed bug |
| TPRM-EV-001 | All 13 allowed evidence types accepted (pdf doc docx xls xlsx csv json txt png jpg gif webp svg), upper-case extension, unicode / special-character names | API | ✅ |
| TPRM-EV-002 | 18 bad files refused with the right reason (.exe .sh .bat .js .html .php, double extension, no extension, content ≠ extension for pdf/docx/xlsx/png/json/txt, empty file, EICAR) | API | ✅ |
| TPRM-EV-003 | 1 byte and 5 MB accepted; 24 MB + 1 refused (413/422) and says 24 MB | API | ✅ |
| TPRM-EV-003b | `@suspect` 12 MB, 20 MB and exactly 24 MB are accepted (advertised limit). QA stops at ~10 MB (10.5 MB → 422, ≥12 MB → 413) | API | ❌ confirmed config gap |
| TPRM-EV-004 | Evidence title (missing / 256 chars), neither file nor URL, bad links (text, javascript:, ftp:, >1000 chars), valid https link | API | ✅ |
| TPRM-EV-005 | Evidence before answering, unknown assessment / question, deleting unknown evidence | API | ✅ |
| TPRM-AI-001 | AI **accepts** correct evidence and a paraphrase of it (2 questions) | API (real AI) | ✅ |
| TPRM-AI-002 | AI **rejects** contradicting, unrelated and plans-only evidence, with a reason | API (real AI) | ✅ |
| TPRM-AI-003 | Same supporting document is **rejected** when the vendor's answer is the opposite | API (real AI) | ✅ |
| TPRM-AI-004 | Blank and gibberish evidence rejected | API (real AI) | ✅ |
| TPRM-AI-005 | Verdict and reason visible on the evidence list after processing | API (real AI) | ✅ |
| TPRM-AI-006 | `@suspect` Good and bad files uploaded together keep their own verdicts (currently swapped) | API (real AI) | ❌ confirmed bug |
| TPRM-AI-007 | `@suspect` Unreachable evidence link ends in a verdict (currently stays "processing") | API (real AI) | ❌ confirmed bug |
| TPRM-WZ-001 | Trust-center URL, certificate fields/files and policy files refused with the right reason (15 cases); assessment untouched | API | ✅ |
| TPRM-WZ-002 | Policy / certificate document over 24 MB refused | API | ✅ |
| TPRM-WZ-003 | `@suspect` Those refusals are HTTP 422 with per-field errors (currently HTTP 500, no field errors) | API | ❌ confirmed bug |
| TPRM-PF-001 | Vendor profile: 15 invalid inputs → 422 with field error | API | ✅ |
| TPRM-PF-002 | Profile change persists; 7- and 15-digit phones accepted; data restored | API | ✅ |
| TPRM-PF-003 | Duplicate business name → 422; another vendor's email refused and that vendor unchanged | API | ✅ |
| TPRM-FORM-UI-001 | Profile form: Update blocked for invalid values; digits/symbols stripped; length caps | UI | ✅ |
| TPRM-FORM-UI-002 | `@suspect` Profile form shows *why* a field is invalid (messages never render: no onBlur) | UI | ❌ confirmed bug |
| TPRM-FORM-UI-002b | `@suspect` Phone of 3 digits is blocked in the form (form allows 1–15, API needs 7–15) | UI | ❌ confirmed bug |
| TPRM-FORM-UI-003 | Trust-center URL: empty disables Submit; http / not a URL / spaces / ftp / javascript: refused; bare domain sent as https:// | UI | ✅ |
| TPRM-FORM-UI-004 | Policy files: accept attr, .exe/.txt refused, >24 MB refused, duplicate, mixed selection, >10 files, remove, payload | UI | ✅ |
| TPRM-FORM-UI-005 | Certificate row: all required messages, wrong type, >24 MB; nothing sent | UI | ✅ |

### 4.8 Audits / auditor portal (AUD) — P0/P1
- **Positive**: create audit (scope, dates), invite external auditor (Mailpit), auditor registers/logs in, views scope/evidence/policies, downloads evidence; internal auditor updates clause and review statuses; report generation.
- **Negative**: auditor write attempt → 403; auditor after the access window ends → 403; auditor of org A reading org B audit → 403; create audit with 0 auditors / invalid email.
- **Edge**: audit spanning DST/timezone, reopen-all/reset-all reviews, auditor assigned to 2 orgs (switch org).

### 4.9 Tasks, workforce, LMS, reports, settings (OPS) — P1/P2
- Tasks CRUD + attachments (limits), filters, overdue state; workforce create/invite/import staging (approve/edit/delete rows, invalid CSV); LMS (mock Moodle); report export (download event asserted); settings pages per permission; SMTP test (mock); audit/activity logs show actions performed in this run.

### 4.10 Dashboard, notifications, error handling (SYS) — P1/P2
- Dashboard widgets match API aggregates; empty state for a fresh org.
- Notifications: socket `user_notification` → bell badge increments (mock socket or real event via task assignment).
- Mocked `500/502/503/504` on page GET → respective pages, and "retry" recovers. Same on write → toast only. `route.abort()` → network error toast. 404 unknown route → `PageNotFound`.

---

## 5. Cross-cutting edge cases (applied per feature where relevant)

| Category | Cases |
|---|---|
| Boundaries | min-1 / min / max / max+1 for every length rule in analysis §5 |
| Characters | unicode (`Ünïcødé`, CJK, emoji), RTL, HTML/script payloads (`<img src=x onerror=…>`) rendered as text, SQL-ish (`' OR 1=1--`), leading/trailing spaces, zero-width chars |
| Empty states | fresh org with no data for every list page |
| Large data | 1000+ rows: pagination, search debounce, sort, export |
| Concurrency | two contexts editing the same record; double-submit on every create button (assert 1 request/entity) |
| Navigation | browser back/forward/refresh mid-wizard (onboarding, assessment, policy create) |
| Session | session expiry mid-action (mock 401 + failed refresh) |
| Locale / time | `timezoneId: America/Los_Angeles` and `Pacific/Kiritimati`, `locale: de-DE` — dates, due/overdue calculations |
| Network | slow 3G emulation on key pages, offline (`context.setOffline(true)`) |

---

## 6. Suite composition and execution

| Project | Contents | Workers | When |
|---|---|---|---|
| `setup` | per-role login → storageState, seed tenants | 1 | every run |
| `smoke` | `@smoke` (login per portal, dashboard, one CRUD per P0 module) | parallel | every PR / deploy, prod read-only |
| `api` | RBAC-API matrix, tenant isolation, contract checks | parallel | every PR |
| `e2e-chromium` | P0+P1 UI | parallel | nightly + pre-release |
| `auth-serial` | throttle, logout-all, idle timeout | 1 | nightly |
| `cross-browser` | `@smoke` on Firefox/WebKit | parallel | nightly |
| `external` | SSO, real integrations, real LLM | 1 | weekly, opt-in |

Exit criteria: 100 % P0 pass, ≥95 % P1 pass (no open S1/S2), flaky rate <2 % over 5 runs.
