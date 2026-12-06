# Stakflo — E2E Test Analysis Report

> Phase 1 deliverable. Source of truth: `stackflo-frontend` (React 18 + Vite + TS), `stackflo-backend` (Laravel 11 + Passport, PostgreSQL), `stakflo-cortex` (Python FastAPI LLM service). Analysed 2026‑11‑21.
> The automation suite lives in this repo (`Stakflo-AutomationTests`) and is **kept separate from the app repos**. It talks to the apps only over HTTP (UI, REST API, Mailpit, optional read-only DB).

Legend: **[CODE]** = verified in source · **[INFERRED]** = derived, must be confirmed against a running env · **[SUSPECT]** = possible defect, verify with a live test.

---

## 1. Application map

### 1.1 Portals

All portals are served by **one SPA on one origin**. The active portal is a plaintext `localStorage.portal` value (`admin | policy | vendor | audit`). The org context is the `domain-name` request header, which the backend `check.domain` middleware requires on almost every endpoint.

| Portal | Login URL | Backend guard | Auth factors | Post-login landing | Layout |
|---|---|---|---|---|---|
| **Admin** (main app; all internal roles) | `/login` (email → password) | `auth:api` (+`check.scope` = `2fa:verified`) | Password + **TOTP** (first login: QR enrolment at `/authentication/mfa-scan-qr-code`). SSO (Google/Microsoft) when the org is configured for it | `/dashboard` (or remembered deep link); `/compliance-onboarding` when onboarding is incomplete; `/select-organization` for multi-org users | `Layout` + `MainSidebar` |
| **Policy / Employee** | `/policy-login` → `/policy-login/verify-otp` | `auth:employee` | **Email OTP** (6 digits, 10 min TTL, sent via mail) | `/policy-dashboard` (`/policy-select-organization` if multi-org) | `ApproverLayout` + `PolicySidebar` |
| **Vendor (TPRM)** | `/tprm-login` (`/vendor-login` redirects) | `auth:vendors` | Password only | `/tprm-assessment-list` (`/tprm-select-organization` if multi-org) | `VendorLayout` |
| **Auditor (external)** | `/auditor-login` | `auth:auditors` | Password only. Access window enforced by `EnsureAuditorAccessPeriod` (403 once it ends) | `/audits/active-audits` (`/auditor-select-organization`) | Main `Layout`, read-only |
| Trust Center | `/trust-center/*` → external app via SSO bridge `/sso-bridge` | `auth:trustcenter` | Delegated | external | — |

Registration / reset entry points (public, `GuestMiddleware`): `/verify-link`, `/organization/registration`, `/forgot-password`, `/reset-password/:id`, `/registration` + `/tprm-forgot-password` + `/vendor/reset-password/:id` (vendor), `/auditor-registration` + `/auditor-forgot-password` + `/auditor/reset-password/:id`, `/employee-verify-link/:token`, `/policy-forgot`, `/policy-reset-password/:id`.

### 1.2 Admin-portal routes and their guards [CODE: `src/routes/mainroute.tsx`]

Guard types: **P** = `PermissionAccessMiddleware(module, anyActions)` (reads `/me` permissions); **R** = `RoleAccessMiddleware(requiredRoles)` (reads the role from encrypted localStorage; Viewer and custom roles count as `"User"`); **—** = no route guard (auth only).

| Area | Routes | Guard |
|---|---|---|
| Dashboard | `/dashboard` | P dashboard.view |
| Frameworks (tenant) | `/compliance/active-frameworks`, `/compliance/all-frameworks`, `/compliance/:slug` | P compliance.active_frameworks / all_frameworks; R Admin, User, Auditor, Grc |
| Frameworks (platform) | `/compliance/new-frameworks`, `/compliance/:slug/requirements`, `/compliance/active`, `/compliance/draft`, `/compliance/:slug/view` | R Super Admin, Sq1 Admin (+Sq1 User for view/list) |
| Unified controls | `/controls/overview`, `/controls/all-controls[/:controlId]`, `/controls/my-approvals`, `/controls/approver-list` | P unified_controls.all (/approval); approver-list R Admin |
| Platform controls | `/unified-controls`, `/superadmin-controls`, `/audit-scopes` | P / R Super Admin, Sq1 |
| Policies | `/policies/overview`, `/library`, `/all-policies[/:policyId/:versionId?]`, `/my-approvals`, `/policy-templates` | P policies.all; templates P policies.policy_templates |
| Evidence | `/evidence/overview`, `/evidence/all-evidence`, `/evidence/integrations-{available,connected}` | P evidence.all; settings.tool_integration_view |
| Risk | `/risk/{overview,appetite,approvals,appetite-approvals,register,register/:riskId,mitigation,library}`, `/business-impact-analysis`, `/kri-governance`, `/cyber-insurance`, `/import-risk` | P risk.* ; import-risk R Admin, User, Auditor, Grc |
| AI governance | `/ai-governance` | P ai_governance.view |
| TPRM (admin side) | `/tprm/overview`, `/tprm/inventory`, `/tprm/inventory/assessment-list/:id`, `…/assessment-view/:id` (**no guard**), `/tprm/questions` | P vendor.view; settings.vendor_questions_view |
| Assets | `/assets`, `/assets/:assetId` | P assets.inventory |
| Tasks | `/tasks`, `/tasks/overview`, `/tasks/all-tasks` | P tasks.view |
| Workforce | `/employees`, `/employees/upload-employee[/import-preview]` | P workforce.view; upload R Admin |
| Audits | `/audits/{audit-overview,active-audits,upcoming-audits,completed-audits}`, `/audits/active-audits/:slug[/report]` | P audit.overview / audit.all; detail R incl. External Auditor |
| Reports | `/reports`, `/reports/templates` | P reports_center.view |
| LMS | `/lms`, `/lms-overview`, `/lms-courses[/:courseId]`, `/lms-employees` | P lms.view |
| Trust center | `/trust-center/*`, `/trust-center/oauth/callback` | P trust_center.view |
| Users / access governance | `/users`, `/users/{roles,groups,responsibilities}`, `/users/:userId/organizations` | P user_management.users; access_governance.* |
| Organizations (platform/MSP) | `/organizations[/:id/users|/frameworks|/frameworks/:slug/*]` | P organization_management.organizations |
| Integrations hub | `/integrations/*` (hub tabs, connect wizard, detail) | **— (no route guard)** |
| Settings | `/settings/{tools,sso-list,sso-setup,evidence-master,roles-permissions[/manage/:roleId],branding,schedules,notification-templates,msp-management,compliance-flow,communication-preferences,audit-logs,activity-logs,documents,custom-domain,outbound-integration,full-settings,tprm-questions[/import…],pre-approved-tprm}` | mostly P settings.*; documents and full-settings R; outbound-integration **—** |
| Misc | `/profile-settings/:tab?`, `/notifications`, `/certificates` (**—**), `/email-logs` (**—** in UI; backend Super Admin only), `/initial-setup`, `/compliance-onboarding` | |
| Error pages | `/unauthorized`, `/server-error` (→ `/`), `/bad-gateway`, `/gateway-timeout`, `/service-unavailable`, `/page-not-found`, `*` | |

Policy portal routes: `/policy-dashboard`, `/my-policies`, `/employee-profile`. Vendor portal routes: `/tprm-assessment-list`, `/tprm-assessment-questions`, `/tprm-assessment-list/assessment-view/:id`, `/tprm-select-provider`, `/tprm-profile`, `/tprm-notifications`.

### 1.3 Navigation [CODE: `components/MainSidebar.tsx`]
Dashboard · Compliance (Frameworks, Unified Controls, Policies, Evidence) · Audit Scopes / Policy Templates / Risk Library (platform) · Risk Management (Risk Assessment, TPRM, BIA, Cyber Insurance, KRI) · AI Governance · Assets · Tasks · Workforce · Report Center · Audits · Organizations · Users · Integrations · Trust Center · LMS · Email Logs · Settings. Each menu entry is filtered by the same `module/anyActions` permissions, so **sidebar visibility is the UI-level RBAC assertion point**. Super Admin / Sq1 roles also get an **organization switcher** (`ORG_SWITCHER_ROLES`).

### 1.4 Key user journeys
1. **Tenant onboarding**: org invite (Super Admin) → `/verify-link` → registration → first login → TOTP QR enrolment → `/initial-setup` → `/compliance-onboarding` (framework selection, clause applicability) → dashboard.
2. **Compliance core**: activate framework → unified controls → assign owner/approver → attach evidence (manual upload / URL / integration) → control approval → framework readiness % on the dashboard.
3. **Policy lifecycle**: create (template / AI-generated via cortex / import) → edit (TipTap) → approver review (`/policies/my-approvals`) → publish → assign to workforce → employee acknowledges in the **Policy portal** → reminders.
4. **Risk**: appetite set-up → risk register create / bulk import → AI scoring (cortex webhook) → treatment plan / tasks → residual sign-off → appetite approvals.
5. **TPRM**: add vendor (or import) → invite → vendor registers in the **Vendor portal** → answers assessment + uploads evidence → admin reviews / bulk-approves (`responsibility:tprm_manager`) → rejection notice / reset.
6. **Audit**: create audit → invite external auditor → auditor logs in to the **Auditor portal** (read-only, access window) → clause status / review status (`responsibility:internal_auditor`) → report.
7. **Access governance**: invite user with role → assign groups / responsibilities → custom roles and per-user permission overrides → MSP client delegation.
8. **Workforce and LMS**: employee import (staging → approve) → LMS (Moodle) course assignment → completion.

### 1.5 Existing test assets
- `stackflo-frontend/tests/demo/*` — Playwright **demo-recording** specs (serial, `slowMo`, video). Reusable helpers: `totp()` (otplib + RFC6238 fallback), `loginWithMfa`, `getInviteLink` (Mailpit API → DB fallback), `authHeaders` (Bearer + `domain-name`), `psqlValue`.
- `src/**/*.test.tsx` (Vitest unit/component tests): assets, audit overview, evidence, frameworks, profile settings, risk import, middleware guards, token refresh.
- Backend `tests/Feature`, `tests/Unit` (PHPUnit). Cortex `pytest`.
- `Stakflo-AutomationTests/` — empty; the new framework goes here.

---

## 2. Auth flow

### 2.1 Admin portal sequence [CODE]
1. `POST /api/check-email {email}` → list of orgs (`domain_name`, `auth_type`). The SPA stores `domain-name`, `Auth-type`, `organization` (encrypted localStorage) and a `co` cookie. If `auth_type` is SSO → `GET /sso/{provider}/redirect`.
2. `POST /api/login {email,password,auth_type}` (header `domain-name`) — **throttle 15/min**. Returns `temp_token` (cache, **5 min TTL**) and `scope` = `qr:generate` (not enrolled) or `2fa:not_verified`.
3. If not enrolled: `POST /api/generate-qr {temp_token}` → SVG QR (otpauth secret).
4. `POST /api/verify-2fa {code,temp_token}` — **throttle 5/min**. TOTP checked with **window 0** (only the current 30 s step). Success sets **HttpOnly cookies `access_token` + `refresh_token`** and returns `{scope:'2fa:verified', permissions(nested), user{role}, expires_in}`.
5. SPA sets `localStorage.authToken = "cookie"` (a sentinel only), plus `scope`, `authUser`, `permissions` (encrypted with `VITE_STORAGE_SECRET`, AES-CBC).
6. Every API call: axios `withCredentials`; the backend `AttachAccessTokenFromCookie` turns the cookie into a Bearer token. `GET /me` loads permissions.

### 2.2 Tokens, expiry and refresh
| Item | Value (default, env-overridable) |
|---|---|
| Access token TTL | 15 min (`PASSPORT_ACCESS_TOKEN_TTL_MINUTES`/`_SECONDS`) |
| Refresh token TTL | 7 days |
| Idle timeout | 30 min config default; `.env.example` = 1440 (`PASSPORT_IDLE_TIMEOUT_MINUTES`). Expiry → 401 `idle_timeout`, all tokens revoked, cookies cleared |
| MFA temp token | 5 min |
| Password expiry | 90 days, warning shown 14 days before (`password_expired` → forced change) |
| Reset link / invite | 60 min / 24 h; forgot-MFA OTP 5 min; employee login OTP 10 min |

Refresh: proactive timer at 80 % of `expires_in` + reactive on 401 (single-flight `POST /api/refresh-token`, retried once). A hard 401 (idle / refresh failure) → session cleared → `navigateTo(portal login, hard)` with a toast. 500 → `/server-error`, 502/503/504 → dedicated pages (page-level GETs only; writes get a toast).

### 2.3 Logout
`POST /api/logout` (current token) and `/logout-all` (all tokens) for each guard (`/vendor/logout`, `/auditor/logout`, `/employee/policies/logout`). Both clear the cookies. The client `logout()` wipes localStorage except `portal`/`domain`.

### 2.4 Other portals
- **Policy**: `POST /employee/login/send-otp` (throttle 10/min) → OTP by email → `POST /employee/login/verify-otp`. (Password login `/employee/login` also exists.)
- **Vendor**: `POST /vendor/check-email` → `POST /vendor/login` (throttle 10/min). No MFA.
- **Auditor**: `POST /auditor/check-email` → `POST /auditor/login` (throttle 10/min). No MFA. Org switching via `/auditor/switch-organization`.

### 2.5 Session isolation model (important for multi-portal tests)
- Cookies are shared per origin, so **one browser context holds one identity**. Portal separation is enforced client-side by the `portal` flag (e.g. `AuthUserProtectedMiddleware` returns 403 when `portal==='vendor'`; `PolicyPortalRouteGuard` shows 404 for non-policy routes; visiting any login page while signed in shows 403) and server-side by **guards** (a vendor token cannot pass `auth:api`).
- Tests must use **separate `BrowserContext`s per identity** and must also test tampering with `portal` in one context.

### 2.6 No account lockout [CODE]
There is no lockout or failed-attempt counter (grep found none). Protection relies on **rate limiting** only (login 15/min, 2FA 5/min, forgot-password 5/min, per IP). Negative tests should assert **429** rather than "locked account". *Confirm with product whether lockout is a requirement.*

---

## 3. RBAC model

### 3.1 Where it lives
| Layer | Mechanism |
|---|---|
| Roles | `app/Support/DefaultRoleNames.php`: `super_admin`, `sq1_admin`, `sq1_user` (platform), `admin`, `grc`, `user`, `viewer`, `auditor` (internal), `external_auditor` (guard `auditors`). Custom org roles via `/access-governance/roles` |
| Role → permission | `database/seeders/RoleMatrixSeeder.php` (authoritative matrix) + per-user overrides (`/api/permission-management/role-users/{id}`) |
| Responsibilities (approval powers) | `responsibility:tprm_manager`, `internal_auditor`, `hr_lead` — assigned per user, not via the role |
| Backend enforcement | `permission:<a|b>` (`CheckPermission`, org-scoped via `domain-name`), `user.permission:<…>` (`EnforceUserPermission` — **bypassed entirely for platform operators**), `check.membership[:write]`, `platform.admin`, `check.scope`, plus checks inside controllers (e.g. policy templates = Super Admin only). Data narrowing for `user` via `AssignedWorkScope` (own and group work only) |
| Frontend enforcement | `PermissionAccessMiddleware` (nested permissions from `/me`), `RoleAccessMiddleware` (role string), sidebar filtering, component-level `hasAccess()` for buttons |

### 3.2 Role × Feature matrix [CODE: generated from `RoleMatrixSeeder`]
✅ Full = view + all write perms · 🟡 Partial = view + some write perms · 👁 Read / Read-only = view only · ❌ Denied = no view perm.
`sq1_admin`, `sq1_user` and the internal `auditor` role are **not in the matrix seeder**; their permissions must be read from a live env (`GET /me`). Platform roles also **bypass `user.permission`** on the API, so expect the API to allow more than this table shows for super_admin/sq1.

| Feature | View perm | Write perms | super_admin | admin | grc | user | viewer | external_auditor |
|---|---|---|---|---|---|---|---|---|
| Dashboard | `view_dashboard` | — | 👁 Read | 👁 Read | 👁 Read | 👁 Read | 👁 Read | 👁 Read |
| Frameworks – active | `view_active_frameworks` | `export_active_frameworks` | ✅ Full | ✅ Full | ✅ Full | 👁 Read-only | 👁 Read-only | ❌ Denied |
| Frameworks – all/catalog | `view_all_frameworks` | — | 👁 Read | 👁 Read | 👁 Read | ❌ Denied | 👁 Read | ❌ Denied |
| Unified controls | `view_all_controls` | `assign_controls`, `mapped_controls` | ✅ Full | ✅ Full | ✅ Full | 🟡 Partial | 👁 Read-only | 👁 Read-only |
| Control approvals | `view_approval_controls` | — | 👁 Read | 👁 Read | 👁 Read | 👁 Read | 👁 Read | ❌ Denied |
| Policies | `view_all_policies` | `create_policies`, `edit_policies`, `delete_policies` | 👁 Read-only | ✅ Full | ✅ Full | 👁 Read-only | 👁 Read-only | 👁 Read-only |
| Policy publish / approve | `view_all_policies` | `publish_policies`, `approve_policies` | 👁 Read-only | ✅ Full | 🟡 Partial | 👁 Read-only | 👁 Read-only | 👁 Read-only |
| Policy library | `view_policylibrary` | — | 👁 Read | 👁 Read | 👁 Read | ❌ Denied | 👁 Read | ❌ Denied |
| Policy templates | `view_policy_templates` | — | 👁 Read | ❌ Denied | 👁 Read | ❌ Denied | 👁 Read | ❌ Denied |
| Evidence | `view_all_evidence` | `create_evidence`, `edit_evidence`, `delete_evidence` | 👁 Read-only | ✅ Full | ✅ Full | 🟡 Partial | ❌ Denied | 👁 Read-only |
| Risk overview / appetite | `overview_risk` | `edit_risk_appetite` | ✅ Full | ✅ Full | ✅ Full | 👁 Read-only | 👁 Read-only | ❌ Denied |
| Risk register | `view_risk_register` | `create_risk_scenario`, `edit_risk_register`, `delete_risk_register` | 🟡 Partial | 🟡 Partial | ✅ Full | 👁 Read-only | 👁 Read-only | ❌ Denied |
| Risk treatment | `view_risk_register` | `risk_treatment` | ✅ Full | ✅ Full | ✅ Full | ✅ Full | 👁 Read-only | ❌ Denied |
| Risk library | `view_risk_library` | `add_risk_library` | ✅ Full | ✅ Full | ✅ Full | ❌ Denied | ❌ Denied | ❌ Denied |
| Risk bulk import | `view_risk_register` | `bulk_import_risk_scenario` | ✅ Full | ✅ Full | ✅ Full | 👁 Read-only | 👁 Read-only | ❌ Denied |
| Business impact analysis | `view_business_impact_analysis` | — | 👁 Read | 👁 Read | 👁 Read | ❌ Denied | ❌ Denied | ❌ Denied |
| KRI governance | `view_kri_governance` | — | 👁 Read | 👁 Read | 👁 Read | ❌ Denied | ❌ Denied | ❌ Denied |
| Cyber insurance | `overview_risk` | `edit_cyber_insurance` | ✅ Full | ✅ Full | ✅ Full | 👁 Read-only | 👁 Read-only | ❌ Denied |
| TPRM – vendors | `view_vendors` | `create_vendor`, `edit_vendor`, `delete_vendor` | 👁 Read-only | ✅ Full | ✅ Full | 👁 Read-only | ❌ Denied | ❌ Denied |
| TPRM – assessments | `view_vendor_assessment` | `edit_vendor` | 👁 Read-only | ✅ Full | ✅ Full | 👁 Read-only | ❌ Denied | ❌ Denied |
| TPRM – question bank | `vendor_questions_view` | `vendor_questions_view` | ✅ Full | ✅ Full | ❌ Denied | ❌ Denied | ❌ Denied | ❌ Denied |
| AI governance | `view_ai_governance` | — | 👁 Read | 👁 Read | 👁 Read | ❌ Denied | ❌ Denied | ❌ Denied |
| Assets | `view_assets_inventory` | `sync_assets` | ✅ Full | ✅ Full | 👁 Read-only | ❌ Denied | ❌ Denied | ❌ Denied |
| Tasks | `view_tasks` | `create_tasks`, `edit_tasks`, `delete_tasks` | ✅ Full | ✅ Full | ✅ Full | 🟡 Partial | ❌ Denied | 👁 Read-only |
| Workforce (employees) | `view_workforce` | `create_workforce`, `edit_workforce`, `delete_workforce` | ✅ Full | ✅ Full | 👁 Read-only | ❌ Denied | ❌ Denied | ❌ Denied |
| Reports center | `view_reports` | — | 👁 Read | 👁 Read | 👁 Read | ❌ Denied | 👁 Read | ❌ Denied |
| Audits | `view_all_audits` | `create_audit`, `audit_users` | ✅ Full | ✅ Full | ✅ Full | ❌ Denied | 👁 Read-only | 👁 Read-only |
| Users | `view_users` | `create_users`, `edit_users`, `delete_users` | ✅ Full | ✅ Full | 👁 Read-only | ❌ Denied | ❌ Denied | ❌ Denied |
| User permissions (access gov.) | `view_user_permissions` | `manage_user_permissions` | ✅ Full | ✅ Full | ❌ Denied | ❌ Denied | ❌ Denied | ❌ Denied |
| Groups | `view_groups` | `manage_groups` | ✅ Full | ✅ Full | 👁 Read-only | ❌ Denied | ❌ Denied | ❌ Denied |
| Responsibilities | `view_responsibilities` | `manage_responsibilities` | ✅ Full | ✅ Full | 👁 Read-only | ❌ Denied | ❌ Denied | ❌ Denied |
| Organizations (platform) | `view_organizations` | `create_organizations`, `edit_organizations`, `delete_organizations` | ✅ Full | ❌ Denied | ❌ Denied | ❌ Denied | ❌ Denied | ❌ Denied |
| Roles & permissions (platform) | `roles_and_permissions` | `roles_and_permissions` | ✅ Full | ❌ Denied | ❌ Denied | ❌ Denied | ❌ Denied | ❌ Denied |
| Settings (hub) | `view_settings` | — | 👁 Read | 👁 Read | 👁 Read | ❌ Denied | ❌ Denied | ❌ Denied |
| SSO setup | `sso_setup_view` | `manage_sso` | ✅ Full | 👁 Read-only | ❌ Denied | ❌ Denied | ❌ Denied | ❌ Denied |
| Integrations | `tool_integration_view` | `tool_integration_list` | ✅ Full | 👁 Read-only | ❌ Denied | ❌ Denied | ❌ Denied | ❌ Denied |
| SMTP settings | `smtp_settings` | `smtp_settings` | ✅ Full | ✅ Full | ❌ Denied | ❌ Denied | ❌ Denied | ❌ Denied |
| Communication preferences | `communication_preferences` | `communication_preferences` | ✅ Full | ✅ Full | ❌ Denied | ❌ Denied | ❌ Denied | ❌ Denied |
| Audit logs | `view_audit_logs` | — | 👁 Read | 👁 Read | ❌ Denied | ❌ Denied | ❌ Denied | ❌ Denied |
| Activity logs | `view_activity_logs` | — | 👁 Read | 👁 Read | ❌ Denied | ❌ Denied | ❌ Denied | ❌ Denied |
| Trust center | `view_trust_center` | `create_trust_center`, `edit_trust_center`, `delete_trust_center` | 👁 Read-only | ✅ Full | ✅ Full | ❌ Denied | ❌ Denied | ❌ Denied |
| LMS | `view_lms` | `create_lms`, `edit_lms`, `delete_lms` | 👁 Read-only | ✅ Full | ✅ Full | 👁 Read-only | 👁 Read-only | ❌ Denied |
| Billing | `view_billing` | `manage_billing` | ✅ Full | ❌ Denied | ❌ Denied | ❌ Denied | ❌ Denied | ❌ Denied |
| Org info / profile | `organization_info` | `organization_info` | ✅ Full | ✅ Full | ✅ Full | ✅ Full | ✅ Full | ✅ Full |

### 3.3 RBAC observations to confirm with product
1. **Super Admin is "read-only"** for policies, evidence, vendors, trust center and LMS in the matrix, yet `EnforceUserPermission` lets it through on the API → the UI and API disagree. Which one is intended?
2. **Viewer** can see *policy templates* and the *policy library*, but **Admin cannot** see templates.
3. **Viewer** has no Evidence access, while *External Auditor* does.
4. **Admin** cannot edit or delete risk register entries (`edit_risk_register`/`delete_risk_register`); GRC can.
5. **UI/API mismatches** (route guarded by role, API by permission): `/import-risk` is open to User/Viewer in the UI, but they lack `bulk_import_risk_scenario`. `/compliance/:slug` is open to Viewer and custom roles. `/employees/upload-employee` is Admin-only in the UI, but the API checks `create_workforce` (Super Admin has it too).
6. Routes with **no frontend guard**: integrations hub, `/certificates`, `/settings/outbound-integration`, `/email-logs`, admin `…/assessment-view/:id`. The backend must hold the line here (API-level tests).
7. Role strings are read from **client-side encrypted localStorage**, and the encryption key `VITE_STORAGE_SECRET` ships in the JS bundle. Changing the role client-side will reveal UI, so the backend must return 403. Covered by the tamper tests in the test plan.

---

## 4. API surface for test data (setup / teardown)

All calls need the header `domain-name: <org domain>` and either the `access_token` cookie or `Authorization: Bearer`. Success envelope: `{success, message, data}`. Errors: `{success:false, message, errors}`.

| Entity | Create | Delete / cleanup | Permission |
|---|---|---|---|
| Organization (tenant) | `POST /organization/invite` | `DELETE /organization/delete/{uuid}` | create/delete_organizations (platform) |
| User | `POST /user/invite` (+ `/user/register/complete` via token from Mailpit/DB) | `DELETE /user/delete/{userId}` | create/delete_users |
| User role / org | `POST /user/update-role`, `/user/assign-organization`, `/user/unassign-organization` | — | edit_users / create_users |
| Custom role / per-user perms | `POST /permission-management/roles`, `PUT /permission-management/role-users/{id}` | `DELETE /permission-management/roles/{id}/remove`, `DELETE /permission-management/role-users/{id}` | manage_user_permissions (checked in controller, not route) |
| Group / responsibility | `POST /groups`, `POST /responsibilities/assignments` | `DELETE /groups/{id}`, `DELETE /responsibilities/assignments/{id}` | manage_groups / manage_responsibilities (controller-level) |
| Employee | `POST /employee/create`, `/employee/invite` | `DELETE /employee/delete/{id}` | create/delete_workforce |
| Vendor | `POST /vendor/store`, `/vendor/import` | `DELETE /vendor/remove/{vendor}` | create/delete_vendor |
| Risk | `POST /risk-register/create`, `/risk-library/import` | `DELETE /risk-register/{id}`, `/risk-library/{id}` | create_risk_scenario / delete_risk_register |
| Task | `POST /tasks/create` | `DELETE /tasks/{id}` (check) | create_tasks |
| Evidence | `POST /evidence/create`, `/evidence/collection` | `DELETE /evidence/delete/{id}` | create/delete_evidence |
| Policy | `POST /policy-create-initialized`, `/import-policy`, `/policy-publish` | `POST /policy-archive` | create/publish/edit_policies |
| Audit | `POST /audit/create`, `/audit/invite-auditor` | `DELETE /audit/{auditId}` | create_audit / audit_users |
| Basic settings | `POST /basic-settings/upsert` | `DELETE /basic-settings/{id}` | **none (see §6)** |

Helper sources: an invite token comes from **Mailpit** (`/api/v1/search?query=to:<email>`), with a fallback to read-only DB (`user_web_tokens`). The TOTP secret is captured from the QR `otpauth://` URI at enrolment (preferred) or read from `users.google2fa_secret` (encrypted — needs an app-side helper).
**Gap:** there is no test-only seeding or reset endpoint. Creating a fully usable user takes invite → mail → register → QR → TOTP (5+ requests, MFA throttled). Recommendation in §6.

---

## 5. Forms and validations (drives negative and edge tests)

| Form | Field rules (FE Yup [CODE]) | Backend [CODE] |
|---|---|---|
| Login | email: valid, ≤255, required; password: required, ≤128 | `email|required`, `password|required`; 401 "invalid email or password"; 403 "complete registration first" |
| MFA | 6 digits, digits only, auto-submit | `digits:6`; 400 invalid code; 401 temp token expired |
| Password (reset / registration / change) | `passwordYupField()`; confirm must match | **12–128 chars, upper + lower case, symbol, no leading/trailing space, not breached (HIBP)**, `confirmed`, must differ from current |
| Invite user | name 3–50 (message says "at least **2**" ⚠️), regex; email ≤255; role required | permission create_users |
| Add vendor | rep name ≤50; email ≤255 + regex; website | — |
| Create audit | name ≤50; auditor email ≤255; org ≤100; ≥1 auditor | — |
| Risk register | name ≥3; ≥1 control; identified date ≤ today; likelihood/impact 1–5 | — |
| Policy | title 3–max; department 2–50 (message says "below **30**" ⚠️); description 2–200; ≥1 workforce assignment; ≥1 approver | — |
| Task | name ≥3; due date required | — |
| Generic | `OrganizationNameValidation` `^(?!-)[A-Za-z0-9 .,'-]+$`; phone 7–15 digits; title ≤100; URL entries http/https | — |
| Uploads | `src/constants/uploadLimits.ts`, `documentLimits.ts`, `taskAttachmentLimits.ts`; backend `SafeUploadedFile` rule | type/size limits |

⚠️ = validation message does not match the rule (cheap bugs to report).

---

## 6. Testability gaps and recommendations

| # | Gap | Impact | Recommendation |
|---|---|---|---|
| 1 | **`data-testid` nearly absent** (113 occurrences, all in `RiskResidualSignOff.tsx`; 694 TSX files) | Selectors are brittle | Prefer `getByRole`/`getByLabel` (433 `aria-label`s exist). Ask devs to add `data-testid` to tables, row actions, dialogs, toasts and the sidebar. The framework sets `testIdAttribute: 'data-testid'` now |
| 2 | TOTP window 0 + `verify-2fa` throttle 5/min/IP | Parallel logins → 429 and flaky codes near the 30 s boundary | **Authenticate once per role in global setup → `storageState`**. Wait for a fresh TOTP step if <3 s remain. Ask for higher throttle limits in test envs (env flag) |
| 3 | No lockout; only throttling | — | Negative tests assert 429 + `Retry-After`; they run serially in an isolated project |
| 4 | No test seeding/reset API | Slow, coupled data setup | Request a non-prod-only `POST /api/testing/seed-user {role, org}` returning credentials + TOTP secret, guarded by env + secret header. Until then: invite flow via API + Mailpit |
| 5 | Email-dependent flows (invite, reset, policy OTP, forgot-MFA) via **AWS SES** | Can't read mail | Point test envs at **Mailpit** (`MAIL_MAILER=smtp`) and expose `MAILPIT_URL` |
| 6 | HIBP `uncompromised()` password check needs internet | Flaky/slow in CI | Use strong random passwords. Optionally disable via env in test |
| 7 | WebSockets (`socket.io`: `user_notification`, `org_notification`), 8 `setInterval` pollers, 7 `refetchInterval`s, integration sync progress | Never-idle network; `networkidle` unreliable | Wait on specific responses/locators, never `networkidle`. Mock socket in UI-only specs |
| 8 | 121 files with animations (tailwind `animate-*`, Radix) | Click interception | `reducedMotion: 'reduce'` + CSS injection to disable transitions |
| 9 | Toasts from two libs (`react-toastify` + `sonner`) | Ambiguous assertions | A single `Toast` component object that handles both |
| 10 | Third-party: Google/Microsoft SSO, Moodle LMS, cortex LLM (policy generation, risk scoring, vendor assessment), integrations (GitHub, Zoho…), S3, custom-domain provisioning | Non-deterministic, slow, costly | `page.route()` mocks for UI specs. LLM webhooks can be driven directly via `webhook.token` endpoints with fixture payloads (`stakflo-cortex/test_data/*.json`). SSO: tag `@external`, run nightly only |
| 11 | Client storage is encrypted (key in bundle) | Can't easily seed/inspect state | Use `storageState` from real login. For tamper tests, the framework reproduces the AES "Salted__" scheme with `VITE_STORAGE_SECRET` |
| 12 | Single origin, shared cookies across portals | Cross-portal tests in one context would interfere | One `BrowserContext` per identity |
| 13 | Error pages driven by status (500/502/503/504) | Good mock targets | `page.route()` fulfil with status → assert `/server-error`, `/bad-gateway`, etc. |
| 14 | **[SUSPECT] `POST /basic-settings/upsert` and `DELETE /basic-settings/{id}`** only need `auth:api,auditors` + `check.scope`: no permission, no `check.membership`, `BasicSettingRequest::authorize()` returns true | Any authenticated user (incl. Viewer / external auditor) may be able to change **another tenant's** settings by sending its `domain-name` | P0 API security test. Raise with backend team |
| 14b | **[SUSPECT] `user.permission` skips non-User principals**: `EnforceUserPermission` returns early when `$request->user()` is not a `User`. External auditors (`Auditor`) on `auth:api,auditors` routes therefore skip every `user.permission:*` check, e.g. `evidence/create`, `risk-register/create`, `tasks/create`, `vendor/store`, and all `user.permission` reads | Read-only auditors may read or write beyond their matrix | P0 API tests (`rbac-writes.api.spec.ts`, `@suspect`). Raise with backend team |
| 14c | `/refresh-token` revokes the previous access and refresh token; the SPA refreshes ~2 s after each page load | A shared storageState breaks under parallel workers | Framework keeps one token chain per worker slot (see README) |
| 15 | `GET /email-logs` has no UI guard (backend returns 403 for non-Super Admin) | UX: page shows an error | UI test + bug |
| 16 | Timezone `VITE_TIMEZONE=Asia/Kolkata`, i18n (`src/locales`) | Date edge cases | Run a project with `timezoneId` ≠ IST and a different `locale` |
| 17 | **[CONFIRMED on QA] TPRM: vendor create accepts what the form forbids** (`data_exposure: "banana"`, letters in phone, space in email → 201; unknown `category_id` → **500**) | Bad data stored, server error | TPRM-005 (`@suspect`). Raise with backend team |
| 18 | **[CONFIRMED on QA] Evidence upload limit**: UI and rules say 24 MB; QA stops at ~10 MB (10.5 MB → 422, ≥ 12 MB → 413 from the web server) | Vendors cannot upload files the UI allows | TPRM-EV-003b. Align `upload_max_filesize` / `post_max_size` / nginx with 24 MB, or lower the advertised limit |
| 19 | **[CONFIRMED on QA] AI evidence verdicts swap between files uploaded together**: the webhook updates every "processing" file of a question with one verdict when the AI result carries no `evidence_id` (`resolveWebhookVendorEvidences`). A good file next to a bad one was rejected with the bad file's reason, and the bad one accepted | Wrong accept / reject decisions on evidence | TPRM-AI-006. Make the AI result carry `evidence_id` and match on it |
| 20 | **[CONFIRMED on QA] Unreachable evidence link stays "processing" forever** (no verdict after 3 min) | Vendor cannot tell the link failed | TPRM-AI-007. Treat `interrupted` / error as rejected |
| 21 | **[CONFIRMED on QA] `POST /vendor/llm-process/process` answers HTTP 500 for validation failures**: `validate()` sits inside a `try/catch(Exception)`, so the 422 becomes `500 "Failed to process LLM request: …"` with no per-field errors | Portal cannot highlight the field; looks like a server fault | TPRM-WZ-003. Move validation out of the try block |
| 22 | **[CONFIRMED] Vendor profile form never shows error text**: text inputs have no `onBlur`, so Formik never sets `touched`; Update is disabled while invalid, so the vendor cannot submit to reveal it | Silent disabled button | TPRM-FORM-UI-002 |
| 23 | **[CONFIRMED] Phone rule mismatch**: vendor profile and Add Vendor forms accept 1–15 digits; API requires 7–15 (`min:7`) | "123" passes the form, fails on the server | TPRM-FORM-UI-002b |
| 24 | **[CONFIRMED on QA] Unknown answer option accepted**: answering with an option the question does not offer returns 200 and stores "Answered" with an empty answer | Questions can count as answered with no real answer | TPRM-VP-006 |
| 25 | Some TPRM actions send mail: every assessment submit emails the org's reviewers; the rejection notice and bulk-approve email the vendor | Noise in shared inboxes during test runs | `TPRM_ALLOW_EMAILS=false` skips the lifecycle test; per-question approval avoids the vendor approval email |

---

## 7. Risk-based priority

| Priority | Features | Why |
|---|---|---|
| **P0** | Admin login + TOTP + QR enrolment; session refresh / idle / logout; portal isolation; tenant isolation (`domain-name` swap); RBAC API enforcement for write endpoints; user invite / registration; frameworks → controls → evidence; policy publish + employee acknowledgement; vendor login + assessment submit; auditor read-only access + access window | Security, compliance data integrity, revenue-critical paths |
| **P1** | Risk register / appetite / treatment; audits (create, invite, clause & review status, report); access governance (custom roles, groups, responsibilities); workforce import; tasks; dashboard numbers; reports export; password reset per portal; password expiry | Core daily workflows |
| **P2** | LMS, trust center, AI governance, BIA, KRI, cyber insurance, assets, integrations hub UI, branding / schedules / notification templates, custom domain, notifications, error pages | Lower usage or external-dependency heavy |

---

## 8. Decisions (2026-11-21)
- Targets: **QA and staging only**, full CRUD. No prod runs.
- **No mailbox** (no Mailpit): email-dependent flows (policy OTP login, invite completion, resets, forgot-MFA) are `fixme` until a readable test inbox exists.
- **No seed endpoint and no DB access** for now: users are pre-provisioned per role (provided by QA); data is created and cleaned up through the public API.
- Behaviour flagged in §3.3 and §6 (#14, #14b) goes to the dev team. Tests assert the intended behaviour and are tagged `@suspect`.

## 9. Open questions for the team
1. Which env is the automation target (dev/staging)? Can it point mail at Mailpit and relax the `verify-2fa`/`login` throttles?
2. Will backend add a non-prod seed/reset endpoint (gap #4)? Otherwise: OK to use read-only DB access for tokens?
3. Intended behaviour for observations 3.3 (1)–(5)?
4. Is account lockout a requirement (currently throttle-only)?
5. Run against prod? Recommendation: **read-only smoke only**, with a dedicated prod tenant.
6. Test tenants: one dedicated org per env (+ a second org for cross-tenant tests), and one seeded user per role with its TOTP secret in the CI secret store.
