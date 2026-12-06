# Stakflo automation tests

Playwright + TypeScript end-to-end tests for Stakflo. This is the only code that is edited here. The application repos (`stackflo-frontend`, `stackflo-backend`, `stakflo-cortex`, `stakflo-policy-engine`) are separate and **read only**: use a local copy of them for labels, routes, permissions and validation rules, never change them from here.

## Working rules
- Target is QA. Runs create real data, make AI calls and send mail: ask before starting one, and never start a second run while one is going (they share saved sessions).
- Never print or copy values from `.env*` or `.auth/`. Copy `.env.example` to `.env.qa` and fill it in; both stay out of git.
- Role-based framework: roles in `src/config/roles.ts`, portals in `src/config/portals.ts`.
- Per module: page objects `src/pages/<module>/`, API and helpers `src/<module>/`, fixtures `src/fixtures/<module>.ts`, specs and `README.md` in `tests/<module>/`.
- Scenarios run on screen; the API only prepares, verifies and cleans up. One approver for policy approval.
- **Every functionality must run on the UI at least once, even when other cases of it check rules through the API.** An API-level case never replaces the on-screen case. Say which case is the on-screen one in the module's `README.md`, and list any feature that has only API cases as a gap.
- **Whenever a test is added, changed or its result changes, update that module's `tests/<module>/README.md` in the same turn**: IDs and what they cover, status of the last runs, what is not covered, the on-screen coverage table, and every test's title with its steps ("Test cases: title and steps", same words as the spec). New module: create its README.
- Every new browser context in a test (another portal, an invite link) must be created with an empty `storageState` (`{ cookies: [], origins: [] }`): inside a test Playwright otherwise hands it the test's own session. All portals work only in an isolated browser session.
- Do API reads before `page.goto`: they race the app's token refresh and end the session. After a long stay on an app page, let its refresh settle before the next API call (see `ensureComplianceManager`).
- Do not weaken an assertion or add `test.fixme` to make a test pass. A failing test may be stale or an app bug: check the app code, then ask for manual verification before calling it a bug.
- Use the Playwright agents in `.claude/agents/` (planner, generator, healer) for planning, generating and healing tests. Seed test: `tests/seed.spec.ts` (signs in as admin).

## Run (from this folder)
- `npm run check` (type-check and self-checks, no QA traffic), `npm run roles` (configured accounts)
- `npm run test:auth:smoke`, `npm run test:auth`, `npm run test:auth:full`
- `npx playwright test tests/<module> --project=chrome --workers=1 --retries=0`
- Configured accounts: admin, vendor, external auditor, employee (policy portal, emailed code), plus a test Gmail (IMAP, `+alias` addresses) for invite and code mail.

## State as of 2026-12-06
| Module | State |
|---|---|
| policy (`tests/policy`) | Most cases pass, including POL-090 (employee acknowledges, Personnel Acceptance). Open: POL-075 (fails on purpose, dev fix), POL-082 (Framework filter returns 0), POL-042/043 (`.doc` import, re-run). See `tests/policy/README.md` and `POLICY-ISSUES.md`. |
| audits (`tests/audits`) | Written and checked line by line against the README; see `tests/audits/README.md` and `AUDIT-ISSUES.md`. AUD-120 stays failing until the dev fix (evidence on a requirement only shows for a compliant control). |
| auth (`tests/auth`) | Run on QA. Open: security headers missing (STAKFLO-1292); vendor forgot password answers unknown emails differently. Skipped: audit log test, employee OTP, logout-all. |
| tprm (`tests/tprm`) | 57 run: 42 passed, 15 failed. Bulk import and pre-approved vendors are skipped on request. |
| workforce (`tests/workforce`) | Written, never run. |
| rbac, portal, security, system | No results yet. Only admin is configured of the admin-portal roles. |

### To verify by hand
- Vendor change password returns 500 although the password is saved.
- TPRM: invalid assessment answer option accepted; invalid data exposure accepted; unknown category gives 500; duplicate vendor business name accepted (may come from the per-run vendor).
- Policy: an imported policy whose file names an approver is published at once and its "In Review" step reads "Pending"; imported titles sometimes get a `tmp…` prefix; All Policies Framework filter returns 0.
- Audits: an external auditor gets 403 changing a review status although the UI allows it; an external auditor can read an unassigned internal audit.

### Known test mistakes still to fix
- `TPRM-INV-001`: removing a vendor also deletes their login, so a re-added vendor registers again.
- `TPRM-REV-001`: the next assessment is only allowed once it is due.
