# Risk register tests

## Before you run
- `USER_ADMIN_*` in `.env.qa`. The admin needs the risk permissions (view, create scenario, manual scenario, delete).
- The organization needs at least one control and one risk category.
- **Status (2026-12-06):** RISK-001 to 005, 010, 012, 013 run and pass as `admin`. RISK-006 (delete on screen) skips: the seeded `admin` role lacks `delete_risk_register` (only `grc` and `super_admin` have it) and no such role is configured, so delete is a **gap with no on-screen case**. Configure a grc account to run it.
- Run with `--trace=off` if Playwright reports a trace ENOENT; reset the saved session by deleting `.auth/qa/worker-0/admin.json` if a run lands on /login.

## Run
| Command | Runs |
|---|---|
| `npx playwright test tests/risk --workers=1` | everything |
| `npx playwright test tests/risk --grep @smoke --workers=1` | add a scenario |

## What is covered
| File | IDs | Covers | On screen? |
|---|---|---|---|
| `risk-register.spec.ts` | RISK-001 | add a scenario manually (2 steps), shown in list, saved record | yes |
| | RISK-002, 003 | step 1 required fields, name length | yes |
| | RISK-004 | search by name and by risk id | yes |
| | RISK-005 | lifecycle filter | yes |
| | RISK-006 | delete from the detail page | yes (skipped without delete permission) |
| | RISK-013 | a role without delete permission gets 403 | API |
| | RISK-010 | create validation (missing, 0 and 6 scores, bad status, treatment, long name) | API |
| | RISK-011, 012 | unknown id gives 404, pagination and sort | API |

**Not covered (gaps):** bulk import, risk library (add, edit, map controls), library add (needs an active risk appetite), risk appetite versions and approval, owner change, treatment plans, acceptance and transfer, findings, residual sign-off, reviews, activity tab, comments, tasks, overview charts, AI assessment result, risk reports, role permissions (viewer, auditor).

## Safety
- RISK-001 and the `risk` fixture create a real scenario, which can start an AI assessment on QA. Scenarios are named `Automation e2e-...` and removed through the API afterwards. **As `admin` the removal is refused (403, no `delete_risk_register`), so each run leaves its scenarios on QA** and the test reports a cleanup failure. Delete the `Automation e2e-` scenarios as grc or super_admin, or configure a grc account for these tests.
- Nothing is emailed by these tests.

## Layout
`src/pages/risk/` page object, `src/risk/` API and data, `src/fixtures/risk.ts` fixtures. IDs start with `RISK-`, tag `@risk`.
