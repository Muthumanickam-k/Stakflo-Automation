# Stakflo Automation Tests

Playwright + TypeScript end-to-end suite for Stakflo (admin, policy, vendor and auditor portals).
It is a **standalone, black-box repo**: it never imports app code and reaches the apps only over HTTP.
Targets: **QA and staging** (full CRUD).

Background: [`docs/test-analysis.md`](docs/test-analysis.md) (app map, auth, RBAC matrix, gaps) and
[`docs/test-plan.md`](docs/test-plan.md) (scenario catalogue with IDs).

## Setup

```bash
npm install
# UI tests run in the installed Google Chrome (project "chrome"); install it if missing:
npx playwright install chrome
cp .env.example .env.qa        # fill in URLs, org domains and one user per role
```

Each admin-portal user must have **completed MFA enrolment**. Put the base32 secret behind their authenticator QR in `USER_<ROLE>_TOTP`. Roles without credentials are skipped automatically.

## Run

```bash
npm run test:login                            # admin login flow only (Chrome)
npm run test:qa                               # everything against QA
TEST_ENV=staging npx playwright test --grep @smoke
npx playwright test --project=api             # HTTP-only specs (RBAC matrix, tenant isolation)
npx playwright test --grep @p0 --grep-invert @suspect
npm run report                                # open the HTML report
```

| Tag | Meaning |
|---|---|
| `@smoke` `@p0` `@p1` `@p2` | Priority (see the test plan) |
| `@auth` `@portal` `@rbac` `@security` | Area |
| `@api` | Runs without a browser page |
| `@suspect` | Asserts the *intended* behaviour where the code looks wrong (flagged for dev review). Expect failures until fixed |
| `@baseline` | Captures live permissions (`reports/rbac-baseline/<env>/`) |

## How authentication works here

- **One token chain per worker slot per role.** On first use, a worker logs the role in through the real UI (email → password → TOTP). The `storageState` goes to `.auth/<env>/worker-<n>/<role>.json` and is reused by every test in that worker.
- **Why not one shared state?** `/refresh-token` revokes the previous access *and* refresh token (test `AUTH-019` proves it), and the SPA refreshes about 2 s after every page load. Workers sharing one state would revoke each other's tokens.
- After every test the rotated cookies are written back. In-flight refreshes are awaited, and new ones are blocked while the state is captured.
- Before each use the session is probed (`/me`, `/vendor/get-profile`, `/auditor/profile`) and refreshed when old or rejected. The state survives across runs (the refresh token lasts 7 days), so later runs usually need **no login at all**.
- **Auth throttle.** The backend caps logins per account per IP (admin 15/min, vendor and auditor 10/min). Each throttled route has its own file-based budget shared by all workers (`AUTH_CALLS_PER_MINUTE`, default 10; forgot-password 5): browser requests are held by a context route (`src/auth/authThrottle.ts`), `ApiClient` waits before sending, and page objects reserve the slot *before* entering a TOTP so codes are fresh.
- Tests that log out, revoke or tamper with a session use `freshLogin()` or `copyOfRoleSession()` (`src/fixtures/contexts.ts`), never the worker session. `logout-all` runs only with `USER_AUTH_DISPOSABLE_*`.

If sessions misbehave, run `npm run clean:auth` to force fresh logins.

## Roles and scaling

```bash
npm run roles    # which roles this env can test (the rest are skipped)
npm run check    # type-check + suite self-checks, no environment traffic
```

| To add | Change |
|---|---|
| A role | one line in `src/config/roles.ts`, `USER_<ROLE>_*` in the env file, and its permission set in `src/data/rbac-matrix.ts` if it is seeded |
| A portal | one entry in `src/config/portals.ts` (and a login flow in `src/auth/login.ts` if it is not email + password) |
| A feature to role coverage | one entry in `FEATURES` (`src/data/rbac-matrix.ts`); the API and UI RBAC specs pick it up |
| A module | `src/pages/<module>/`, `src/<module>/` (API + helpers), `src/fixtures/<module>.ts`, `test-data/<module>/`, `tests/<module>/` (follow TPRM) |

File names decide the project: `*.api.spec.ts` runs in `api`, other specs in `chrome`, and `tests/framework/` in `framework`.

## Auth runs

| Command | Runs |
|---|---|
| `npm run test:auth:smoke` | one login per portal and session checks |
| `npm run test:auth` | all auth tests except `@slow` (lockout, MFA abuse) |
| `npm run test:auth:full` | everything, before a release |

## Module guides

Each folder in `tests/` has its own `README.md` (setup, commands, coverage, safety). Start new ones from [`tests/MODULE_README_TEMPLATE.md`](tests/MODULE_README_TEMPLATE.md). Authentication: [`tests/auth/README.md`](tests/auth/README.md).

## Writing tests

```ts
import { expect, test } from "../../src/fixtures/test";

test.use({ role: "grc" });                          // page/context/api signed in as GRC

test("RSK-010 create a risk @p0", async ({ page, api, apiAs, cleanup }) => {
  const res = await api.post("/risk-register/create", { /* ... */ });
  cleanup.add("delete risk", () => api.delete(`/risk-register/${res.data.id}`));
  const viewer = await apiAs("viewer");             // a second identity, same test
  // ...
});
```

Conventions:
- **Keep the test count small.** One test per scenario or check group. Repeated checks (role × page, endpoint lists, status codes) go inside it as `test.step(...)` with `expect.soft(...)`, so every mismatch is still reported by name. Don't generate one test per matrix cell.
- Scenario ID first in the title (`RSK-010 …`), then tags.
- Create data through the API with `uniqueName()` (prefix `e2e-<run>-w<n>-`), and register its deletion in `cleanup` immediately.
- Locators: `getByRole` / `getByLabel` / stable ids. The app has almost no `data-testid` yet (see analysis §6).
- Never use `networkidle`. The app polls and keeps a WebSocket open; wait for a specific response or element instead.

## Known limitations

| Limitation | Effect | Unblocked by |
|---|---|---|
| No test mailbox | Policy-portal login (email OTP), invite completion, password reset and forgot-MFA flows are `fixme` | A mailbox the suite can read (Mailpit or an IMAP/API test inbox) |
| No seed/reset API, no DB access | Users are pre-provisioned per role; test data is created and removed through the public API | Backend test-seed endpoint |
| Auth throttles | A first run with many workers × roles queues for logins | Pre-warmed `.auth/` |

## Layout

```
src/config      env + test users             src/auth      login flows, TOTP, auth throttle, session manager
src/api         ApiClient (domain header, refresh-on-401)
src/fixtures    test.ts (roles, api, cleanup)  tprm.ts (vendorAdmin, createVendor, anchor, anchorAssessment, vendorSession)
src/pages       page objects (pages/tprm/*)  src/data      RBAC matrix (mirror of RoleMatrixSeeder)
src/tprm        VendorApi (admin + portal), anchorVendor, helpers (evidenceFile, answerAll, fieldErrors), tprmData
test-data/tprm  vendors.json (cases), files/ (evidence), state/<env>.json (anchor IDs)
tests/auth  tests/portal  tests/rbac  tests/security  tests/system  tests/tprm  tests/framework
```

### Where code goes
- **Selectors and UI steps** live in page objects (`src/pages`), never in specs. Specs read as scenarios: `await inventory.addVendor(form)`.
- **Setup and teardown** live in fixtures. A spec asks for `createVendor`, `anchorAssessment` or `vendorSession` and gets cleanup for free.
- **Repeated logic** (answering every question, building an upload, reading validation errors) lives in `src/<module>/helpers.ts`. If a second spec needs it, move it there.
- **Test data** lives in `test-data/<module>`; add a row to a case table instead of a new test.
- **Order of calls in UI tests:** do API lookups *before* `page.goto`. The app refreshes the login token ~2 s after load and a concurrent API call on the same cookies races it (each refresh revokes the previous token), logging the page out.

### TPRM tags and switches
| Tag / switch | Meaning |
|---|---|
| `@evidence` | Evidence upload validation (type, content, size, links) |
| `@ai` | Real AI evidence validation (slow, a few LLM calls). `TPRM_AI_TESTS=false` skips it |
| `@forms` | Vendor profile and Select Provider validation |
| `@sendsmail` | Sends real emails. `TPRM_ALLOW_EMAILS=false` skips it |
| `@suspect` | Asserts intended behaviour where QA currently misbehaves; expect these to fail until fixed |

Tests that use the anchor vendor's assessment hold a cross-worker lock (`.auth/<env>/anchor-assessment.lock`) for the whole test, so they can run in parallel with everything else without trampling each other. A crashed run's lock expires after 10 minutes.

### Emails
Some TPRM actions send real mail. `TPRM-VP-002` (vendor lifecycle) emails the org admins on each submit (twice) and the vendor a rejection notice. It runs by default; set `TPRM_ALLOW_EMAILS=false` to skip it.
