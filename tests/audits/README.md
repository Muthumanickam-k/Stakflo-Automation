# Audits tests

## Before you run
- `USER_ADMIN_*` and `USER_EXTERNAL_AUDITOR_*` in `.env.qa`. The test mailbox (`TEST_MAIL_*`) for the tests that invite a second auditor (`AUD-130`, `AUD-152`).
- Run with `--workers=1`. One internal and one external audit are allowed per framework, and the `framework` fixture **deletes every existing audit of the test framework** (ISO/IEC 27001, or the one named in `AUDIT_FRAMEWORK`) when none is free. QA is a testing environment; deleted audits cannot be restored and each is listed in the test report.
- Each portal needs its own isolated browser context: new contexts must be created with an empty `storageState`, or Playwright gives them the admin session. One page **or** one API client per role in a test, not both.

## What is covered
| File | IDs | Covers |
|---|---|---|
| `audits-list.spec.ts` | AUD-001 to 003, 033b, 034 | Active Audits list, card (type, pending), search, delete from the actions menu, cancel the delete |
| `audits-rules.spec.ts` | AUD-010 to 015, 020, 022 to 025, 033 | create rules through the API: required fields, dates, title length, auditors, one internal and one external per framework, external needs internal, invalid email, access window over 90 days, delete |
| `audits-create-ui.spec.ts` | AUD-110 to 113 | create through the 4-step wizard (internal, external), empty-form errors, the wizard blocks a second internal and an external without an internal |
| `audits-external.spec.ts` | AUD-100, 101 | the external auditor sees the audit; a finding raised by the auditor shows as an audit task, on the Tasks page and in the Finding card |
| `audits-edit-invites.spec.ts` | AUD-150 to 154 | edit through the wizard, edit refused after the start date, first invite and resend invite (mail), notify, an active auditor has no resend |
| `audits-cards.spec.ts` | AUD-140, 141 | every overview card (Total Requirements, In Progress, Not Started, Review Completed, Evidence, Risk Registers, Finding, Observation) equals `/overview-stats` for admin and auditor; findings, observations and CAPA move the cards |
| `audits-status-report.spec.ts` | AUD-160 to 167 | review status per requirement, Overall status, completed review blocks findings, admin cannot change an external audit's status, report export PDF and CSV, timeline |
| `audits-scope-auditors.spec.ts` | AUD-130 | scope picker (category moved out of scope), two external auditors with one category each, invite and registration of the second, each auditor sees only their own categories |
| `audits-evidence.spec.ts` | AUD-120, 121 | admin uploads 11 formats to a new evidence item linked to a control (pdf, docx, doc, xlsx, xls, csv, json, txt, png, jpg, jpeg), auditor view; Evidence card count |
| `audits-permissions.spec.ts` | AUD-170 to 175 | the external auditor has no Create or actions menu, cannot create/edit/delete through the API, sees only invited audits, the audit log records Create, Delete and "Denied" |

## Status of the last runs (2026-12-06)
| State | Tests |
|---|---|
| Passing | AUD-001 to 003, 010 to 015, 020, 022 to 025, 033, 033b, 034, 100, 101, 110 to 113, 121, 130, 140, 141, 150 to 154, 162, 164 to 167, 170, 171, 173, 175 |
| Fail, possible app issue (see `AUDIT-ISSUES.md`) | `AUD-160`, `161`, `163` (the external auditor's review-status call is refused with 403); `AUD-172` (an external auditor sees an internal audit they are not assigned to) |
| Fails until the dev fix | `AUD-120`: evidence shows on a requirement only when its control is compliant today; the developers will change it |
| Skipped | `AUD-174` (needs a viewer account) |

## Not covered yet
Access renewal (no screen found), clause and compliance status values beyond review status, requirement comments and activity, report content, pagination and rows-per-page, more roles (only admin and the external auditor are configured).

## On-screen coverage (rule: every feature runs on the UI at least once)
| Feature | On-screen case | API-only cases |
|---|---|---|
| Create internal / external | AUD-110, 113 | AUD-010 to 015, 020, 022 to 025 |
| Wizard rules | AUD-111, 112 | AUD-015, 020 |
| Scope and two auditors with categories | AUD-130 | none |
| List, search, delete | AUD-001 to 003, 033b, 034 | AUD-033 |
| Edit | AUD-150, 151 | none |
| Invites, notify | AUD-152, 153, 154 | none |
| Findings and cards | AUD-101, 140, 141 | none |
| Review status | AUD-160 to 163, 166, 167 | none |
| Evidence upload and auditor view | AUD-120 | none |
| Audit log | AUD-173, 175 | none |

## Layout
`src/pages/audits/` page objects (`ActiveAuditsPage`, `CreateAuditWizard`, `AuditDetailsPage` with `AuditRequirementPanel`, `EvidenceUploadPage`), `src/audits/` (`AuditApi`, `evidenceFiles`, `secondAuditor`), `src/fixtures/audits.ts` (`framework`, `makeInternalAudit`, `externalAudit`), `test-data/evidence/` the `.doc`, `.xls`, `.xlsx` samples. Plan: `specs/audits-test-plan.md`. Open issues to check by hand: `AUDIT-ISSUES.md`.

---

# Test cases: title and steps

The title is the test's name in the spec. "API" means a call used to prepare, verify or clean up; the scenario itself happens on screen unless a case says it is an API case.

## audits-list.spec.ts
**AUD-001 the Active Audits tab opens with the search box** `@p0 @smoke`: open `/audits/active-audits`; the "Active Audits" tab is selected and "Search by audit title" is shown.

**AUD-003 a new audit shows as a card with its type, title and Pending status** `@p0`: API creates an internal audit; its card shows "internal" and "pending".

**AUD-002 search by title finds the audit and an unknown title shows the empty state** `@p1`: search the title (card shown); search "zz-no-such-audit-title" ("No active audits found."); clear the box (card back).

**AUD-033b delete an audit from its actions menu** `@p0`: Audit actions > Delete Audit > Delete; the card is gone and API no longer lists it.

**AUD-034 cancelling the delete dialog keeps the audit** `@p2`: Audit actions > Delete Audit > Cancel; the card stays.

## audits-rules.spec.ts (create rules through the API)
**AUD-010 a valid internal audit is created as pending and listed** `@p0 @smoke`: create; status pending, type internal, present in the list.
**AUD-011 an empty request is rejected with the required fields** `@p0 @negative`: 422 with errors for audit_type, audit_title, framework_id, start_date, end_date, poc_id, auditors.
**AUD-012 an end date before the start date is rejected** `@p0 @negative`: 422 "End date must be on or after start date".
**AUD-013 a title of 256 characters is rejected** `@p2 @negative`: 422 on audit_title.
**AUD-014 an audit with no auditor is rejected** `@p0 @negative`: 422 "At least one auditor is required".
**AUD-015 a second internal audit for the same framework is rejected** `@p0 @negative`: 422 "An internal audit already exists for this framework."
**AUD-020 an external audit needs an internal audit first** `@p0 @negative`: 422 "An internal audit must be created for this framework before creating an external audit."
**AUD-022 an external audit needs the auditor organization, name and email** `@p0 @negative`: 422 with errors for auditor_organization, auditors.0.name, auditors.0.email.
**AUD-023 an invalid auditor email is rejected** `@p1 @negative`: 422 "Invalid email format".
**AUD-024 an external access end before its start is rejected** `@p1 @negative`: with an internal audit in place, 422 "Access end date must be on or after access start date".
**AUD-025 an external access window over 90 days is rejected** `@p0 @negative`: 422 "External auditor access cannot exceed 90 days."
**AUD-033 an audit can be deleted** `@p0`: delete; it is gone from the list.

## audits-create-ui.spec.ts
**AUD-110 create an internal audit through the wizard** `@p0 @smoke`: Create Audit > step 1 (framework, Internal, title) > step 2 scope > step 3 (internal POC "Self", auditor) > step 4 (audit date range) > Create Audit; the card shows; API: internal, pending, right framework, you as POC.

**AUD-111 step 1 shows the errors for an empty form** `@p1 @negative`: Continue on an empty step 1 shows "Framework is required", "Audit type is required", "Audit title is required".

**AUD-112 the wizard refuses a second internal audit and an external one without an internal** `@p0 @negative`: choosing the framework disables External with "Create an internal audit for this framework before creating an external audit."; with an internal audit in place, Internal is disabled with "An internal audit already exists for this framework."

**AUD-113 create an external audit for the external auditor through the wizard, who then sees it** `@p0`: internal audit first (API); wizard with External, the auditor's name, email and organization; the card shows; API: external; the external auditor's portal lists it.

## audits-external.spec.ts
**AUD-100 the external auditor sees the external audit and the admin sees both audits** `@p0`: auditor portal lists the external audit; admin Active Audits shows it.

**AUD-101 a finding raised by the auditor shows as an audit task and in the overview counts** `@p0`
1. Auditor opens the audit, the requirement's Findings tab, Create Finding (title, description, nature, priority P2, effort, due date), Submit.
2. API: the finding is an audit task with priority P2 and type finding; `overview-stats` finding count +1.
3. Admin: Tasks page lists it; the admin Finding card shows the new count.
4. Auditor: after a reload the Finding card shows the same.

## audits-edit-invites.spec.ts
**AUD-150 edit the title of a future audit through the wizard** `@p0`: Audit actions > Edit Audit > change the title > Continue to the end > Update Audit; the card and API show the new title.
**AUD-151 an audit whose start date has passed cannot be edited** `@p0 @negative`: the same on an audit that started two days ago: "Cannot edit audit details after the start date has passed."; the title is unchanged.
**AUD-152 resend the invite to an auditor who has not registered yet** `@p1`: card "Invite <name>" sends the first mail; after a reload "Resend invite" > Send link; a second mail with a new link arrives.
**AUD-153 notify the internal auditor of an audit** `@p1`: Notify on the card; "Notification sent successfully".
**AUD-154 the external auditor already registered is shown as active, with no resend** `@p2`: the registered auditor's card has no "Resend invite".

## audits-cards.spec.ts
**AUD-140 every card shows the same count to the admin, the auditor and the API** `@p0`: Total Requirements, In Progress, Not Started, Review Completed, Evidence, Risk Registers, Finding, Observation equal `overview-stats` in both portals; a fresh audit has nothing started.
**AUD-141 a finding, an observation and a CAPA move the cards on screen** `@p0`: on an internal audit (the admin is the assigned auditor) create the three through the API; API counts +1 each; the Finding and Observation cards follow.

## audits-status-report.spec.ts
**AUD-160 the auditor's review status moves the In Progress, Review Completed and Not Started cards** `@p0`: as the external auditor set the requirement to In Progress then Review Completed; the API counts and the admin's cards follow. *Fails today: the review-status call returns 403 for the external auditor (see `AUDIT-ISSUES.md`).*
**AUD-161 a requirement with a completed review cannot get a new finding** `@p1 @negative`: Create Finding is enabled; after Review Completed it is disabled. *Fails today for the same reason.*
**AUD-162 the admin cannot change review status of an external audit** `@p1 @negative`: the admin's Status control and Create Finding are disabled.
**AUD-163 Overall status completes the open requirements for the auditor, then resets them** `@p1`: Overall status > Review Completed > Confirm completes the open groups; Not Started > Confirm resets all. *Fails today for the same reason.*
**AUD-164 the internal report opens and exports PDF and Excel (CSV)** `@p1`: Export > Download PDF and Download Excel (CSV); the file names end in .pdf and .csv and are not empty.
**AUD-165 the Overview tab shows the audit in the timeline** `@p1`: `/audits/audit-overview` shows the audit's title.
**AUD-166 an assigned internal auditor's review status moves the cards** `@p0`: on an internal audit the admin sets In Progress then Review Completed; the API counts and cards follow.
**AUD-167 a completed review blocks new findings, and Overall status completes and resets** `@p1`: Findings tab enabled, then disabled after Review Completed; Overall status completes some requirements, then resets to 0.

## audits-scope-auditors.spec.ts
**AUD-130 two auditors with different categories each see only their own** `@p0` (skips without the test mailbox, or when the framework has fewer than two control categories)
1. Internal audit first (API). Wizard: External; step 2 scope picker moves a category to Out of Scope; step 3 two auditors (the configured one and a new mailbox alias), one control category each.
2. The audit keeps both auditors, their categories and the out-of-scope category.
3. The card's "Invite <name>" sends the mail to the second auditor.
4. The second auditor registers from the mail link in an isolated browser and signs in.
5. Admin sees all requirement groups; each auditor sees a non-empty set; the two sets share nothing and are subsets of the admin's.

## audits-evidence.spec.ts
**AUD-120 documents of every format uploaded by the admin are seen by the external auditor** `@p0` (fails until the dev fix: evidence shows only for a compliant control)
1. Admin opens the audit: the Evidence card equals the API; picks a requirement that has a control; then Evidence > Create Evidence (title, description).
2. Controls tab > "+" > search the control > tick > Add Controls.
3. Evidences tab > Upload Documents: 11 files (pdf, docx, doc, xlsx, xls, csv, json, txt, png, jpg, jpeg), 5 at a time; each batch ends with "documents uploaded successfully" > Ok.
4. The requirement lists every file (API); the external auditor sees them in the auditor portal.

**AUD-121 the Evidence card counts agree for admin, auditor and the API** `@p1`: both portals' Evidence cards equal `overview-stats`.

## audits-permissions.spec.ts
**AUD-170 the external auditor has no Create Audit button and no audit actions menu** `@p0`: the auditor opens Active Audits and sees the external audit's card, but no "Create Audit" button and no "Audit actions" menu.
**AUD-171 the external auditor cannot create, edit or delete an audit through the API** `@p0 @negative`: 401 or 403 for each; the audit is untouched.
**AUD-172 the external auditor sees only audits they are invited to** `@p0`: the internal audit's card must not be listed for the external auditor. *Fails today: it is listed (see `AUDIT-ISSUES.md`).*
**AUD-173 creating and deleting an audit is recorded in the audit log** `@p1`: API log carries the title; Settings > Audit Log shows an Audits Create row and a Delete row.
**AUD-174 a role without audit permissions cannot open Audits** `@p1 @negative`: with a viewer account, open Active Audits; there is no "Create Audit" button (the test checks only that; the title promises more). Skipped today: no viewer account is configured.
**AUD-175 the auditor's refused attempts are recorded as Denied in the audit log** `@p1`: the auditor's refused create; the Audit Log shows a "Denied" row for Audits.
