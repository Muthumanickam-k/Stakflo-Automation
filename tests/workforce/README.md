# Workforce tests

## Before you run
- `USER_ADMIN_*` in `.env.qa`. Import approval also needs the admin to hold the HR Lead responsibility.
- Test employees use the admin's email domain. If your organization domain differs, set `WORKFORCE_EMAIL_DOMAIN`.

## Run
| Command | Runs |
|---|---|
| `npx playwright test tests/workforce --workers=1` | everything |
| `npx playwright test tests/workforce --grep @smoke --workers=1` | add an employee |

## What is covered
| File | IDs | Covers |
|---|---|---|
| `workforce-employee.spec.ts` | WF-001 to 004 | add, required fields, duplicate and foreign domain, edit, deactivate |
| `workforce-list.spec.ts` | WF-010, 011 | search, status and type filters |
| `workforce-import.spec.ts` | WF-020, 021 | CSV import with preview and approval, wrong columns |

**Not covered:** deleting on screen (the list offers no delete), employee invite and policy-portal registration, HR tool sync, photo upload, department and designation filters, editing or deleting staged rows.

## Safety
- Employees are made up, on your organization's domain, and removed afterwards through the API.
- No invite is sent by these tests.

## Layout
`src/pages/workforce/` page objects, `src/workforce/` API and data, `src/fixtures/workforce.ts` fixtures.
