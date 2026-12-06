# Policy tests

## Before you run
- `USER_ADMIN_*` in `.env.qa`. The admin creates the policies and is the **single approver**.
- The admin must be allowed to approve and publish policies.
- Run with `--workers=1`: all tests share one saved admin session.

## Run
| Command | Runs |
|---|---|
| `npx playwright test tests/policy --workers=1` | everything |
| `npx playwright test tests/policy --workers=1 --grep-invert @slow` | quick checks, creates nothing |
| `npx playwright test tests/policy --workers=1 --grep @smoke` | import and approval |

## What is covered
Everything is done on screen; the API is only used to read the result (the oracle) and archive afterwards.

| File | IDs | Covers |
|---|---|---|
| `policy-create.spec.ts` | POL-001 to 004, 003b | import a file, from the library, AI from a description (`POL-003` submits and checks the "in progress" message; `POL-003b` checks it appeared later and archives it), AI form required fields |
| `policy-approval.spec.ts` | POL-010 | one approver: reject with a reason, fix, approve (approval publishes) |
| `policy-versions.spec.ts` | POL-020 | minor and major versions, superseded, compare |
| `policy-list-archive.spec.ts` | POL-030 to 032 | create menu, status / approver / framework filters, search, archive, Archived filter, unarchive |
| `policy-import-people.spec.ts` | POL-040 to 043 | owner and approver read from the uploaded file: PDF and Word, approver as a table and as plain text (`POL-040`); no owner and no approver raises the "Missing Owner / Unmatched Approver" notification (`POL-041`); `.doc` (`POL-042`, `POL-043`) |
| `policy-overview.spec.ts` | POL-050 to 054 | Overview status cards against `/policy-dashboard`, card links to the filtered list, chart cards and donut, tab switching, count after an import |
| `policy-library-download-controls.spec.ts` | POL-060 to 067 | PDF download (`060`); map and unlink a control on a draft (`061`); Policy Library list, search, Status and Framework filters, View template (`062` to `066`); mapped controls belong to a version: a published version is locked, the new draft has its own (`067`) |
| `policy-search-filters.spec.ts` | POL-080 to 082 | My Approvals: search by name and by department, no match, the version-status dropdown (Draft / In Review / Published), Clear Filter; a rejected policy stays listed and an approved one leaves (`080`). All Policies: each status filter lists only that status, Clear all (`081`); the Framework filter alone and with a status, a search with no match (`082`). The Policy Library search and filters are `POL-063` to `065` |
| `policy-acknowledge.spec.ts` | POL-090 | publish a policy to the employee's department, the employee signs in to the policy portal by the emailed code (isolated browser) and acknowledges it, Personnel Acceptance shows it |
| `policy-lifecycle.spec.ts` | POL-070 to 076 | Policy Lifecycle card, Approval Summary card, Next Review and Expires On dates, per version: draft with no approver (`070`), draft awaiting its approver (`071`), rejected with reason (`072`), published with dates a year / a month after publishing (`073`), every version of a policy: draft, published, superseded = 3 of 3 steps (`074`), imported policy whose file names an approver (`075`), a new version pending beside the published previous one (`076`) |

## Status of the last runs (2026-12-06)
| State | Tests |
|---|---|
| Passing | POL-001, 002, 003, 003b, 004, 010, 020, 030, 031, 032, 040, 041, 050 to 054, 060 to 067, 070 to 074, 076, 080, 081, 090 (2026-12-06, 2.3 min, headed) |
| Fails on purpose (waiting for a developer fix) | `POL-075`: an imported policy whose file names an approver is published at once and its "In Review" step reads "Pending" although it is counted complete |
| Fails: possible app issue | `POL-082`: the All Policies Framework filter returns no policies (`/policies?framework=ISO/IEC 27001` answers total 0, alone or with a status), see `POLICY-ISSUES.md` item 8 |
| Not passing yet | `POL-042`, `POL-043` (`.doc` import: the server says "Failed to fetch or extract document"; ran before the browser-isolation fix, to be re-run) |

## Not covered yet
Multiple approvers, acknowledgement beyond the one happy path (reminders, a second employee, re-acknowledging a new version), cloud-source import, pagination and rows-per-page (all three tabs), the Policy Library's Add flow beyond `POL-002`, the Expired state, the intermittent 401 at import (see below).

## On-screen coverage (rule: every feature runs on the UI at least once)
Create (import, library, AI), edit, approve, reject, publish, new version (minor and major), compare, archive, unarchive, search, filters, Overview and its tabs, Policy Library, download, control mapping, lifecycle and approval summary all have an on-screen case. The only API action in a test is the negative check in `POL-010` (publishing by API is refused), plus the archive clean-up and reading results.

## Things that behave in a way tests must allow for
- The import takes the **title from the document**, not from the name typed in the dialog, and a duplicate title (archived ones included) is refused with only a notification. The fixture puts the unique title inside the file text, and stops waiting as soon as a refusal notification arrives.
- AI generation rejects titles that are not real policy names ("Given <title> and policy description are not valid.").
- The import used to answer `401 Your session has expired` now and then. A real user does not see this, so it was treated as a test problem: the session is refreshed through the API right before the page opens (never while the page is refreshing). If a 401 still appears it fails the test loudly; note which test and when in `POLICY-ISSUES.md` item 6.
- The Policy Library and All Policies **restore their last search and filters** a moment after the page loads: page objects wait, then clear them. On All Policies filters are toggles, so a leftover chip would be switched off instead of on.
- **My Approvals** lists only policies still waiting for this approver (pending, or rejected by them until resubmitted); an approved policy leaves the list. Its search is applied after a short debounce (about 0.8 s), so tests wait before changing the status.
- A superseded version has no "In Review" step (3 of 3). Imported policies take Approved and Published dates from the uploaded file.

## Safety
- Policies **cannot be deleted**. Tests archive what they create, so archived `e2e-` policies accumulate.
- Creation calls the AI service and may send approval notifications.
- `POL-002` uses up a library title for good. It runs when `POLICY_LIBRARY_TESTS=true`.

## Layout
`src/pages/policy/` page objects (`PolicyListPage`, `PolicyDetailsPage`, `PolicyLibraryPage`, `PolicyLifecyclePanel`, `MyApprovalsPage`, `CreatePolicyDialogs`, `pickers`), `src/policy/` API and file builders (`PolicyApi`, `policyFiles` PDF, `policyDocx`, `policyDoc`), `src/fixtures/policy.ts` fixtures (`importPolicy`, `pendingPolicy`, `archiveAfter`, ...), `test-data/policy/` the `.doc` samples.

Open issues to check by hand: `POLICY-ISSUES.md`.

---

# Test cases: title and steps

The title is the test's name in the spec. "API" means a read used as the oracle; everything else happens on screen.

## policy-create.spec.ts
**POL-001 import a policy file** `@p0 @smoke`
1. All Policies > Create Policy > Import policies; choose a generated PDF and give it a name; Submit.
2. Wait for the new policy (found by id; a refusal notification stops the wait).
3. API: it has one version and it is not published.
4. Search the policy on All Policies: its row is shown.

**POL-002 create from the library with one approver** `@p0` (runs when `POLICY_LIBRARY_TESTS=true`)
1. API: pick a library template that is not used yet (skip if none).
2. Policy Library > Add the template with the admin as approver.
3. Wait for the policy; API: not published, its only approver is the admin.

**POL-003 submit AI policy generation** `@p0`
1. All Policies > Create Policy > Create new policy using Stakflo AI.
2. Fill a real policy name, department, one workforce assignment, the admin as approver and a description; Submit.
3. The "Policy generation is currently in progress" message is shown; Ok.
4. The title is saved to `reports/pending-ai-policy.json` for `POL-003b`.

**POL-003b the AI policy appears afterwards** `@p0`
1. Read the saved title (skip if none).
2. Wait up to 10 minutes for the policy; archive it afterwards.
3. API: not published, its approver is the admin.

**POL-004 the AI form requires every field** `@p1 @negative`
1. Open the AI form and Submit empty.
2. The five messages show: title, department, workforce assignment, approver, description.

## policy-approval.spec.ts
**POL-010 reject with a reason, fix, approve, published** `@p0 @smoke`
1. Exactly one pending approver (the admin); publishing through the API is refused (422).
2. My Approvals: open the policy, Reject with a reason (the confirm button stays disabled until a reason is typed); the version is a draft and the approver is rejected.
3. The reason is shown on the policy page.
4. Edit and send for approval again: the approver is pending.
5. My Approvals: Approve; the version is published and current.

## policy-versions.spec.ts
**POL-020 minor and major versions, superseded, compare** `@p0`
1. Approve the first version (published).
2. Minor version: New version, edit text, Create version, choose Minor: the version number goes up by one minor; the old one stays published.
3. Approve it: the new version supersedes the old one (only one is current).
4. Major version: the number becomes the next major (x.0).
5. Compare Versions shows the added text and not "No differences".

## policy-list-archive.spec.ts
**POL-030 create menu offers AI and import** `@p1`: All Policies > Create Policy shows "Create new policy using Stakflo AI" and "Import policies".

**POL-031 status, approver and framework filters** `@p1`
1. For Draft, In Review, Published, Archived: apply the status filter; the list request answers 200; Clear all.
2. For Approvers and Frameworks: pick the first entry; the request answers 200; Clear all (noted "not checked" when there is nothing to pick). Rows are checked in `POL-081` and `POL-082`.

**POL-032 search, archive, Archived filter, unarchive** `@p0 @slow`
1. Import a policy; API: note each version's status.
2. Search it by name (its row shows); search the name plus "-nothing" (no row).
3. Open the policy, More actions > Archive policy > Archive; API: the policy is archived.
4. All Policies: filter Status > Archived, search the name: its row shows; Clear all.
5. Open the policy and Unarchive; API: it is no longer archived and every version has the status it had before.

## policy-import-people.spec.ts
**POL-040 `<pdf|docx>`, approver as `<table|text>`: owner and approver reach the policy** `@p0` (4 cases)
1. Import a file whose Document Control names the owner and whose Review and Approval section names the approver (a table or an "Approved By:" line), both the signed-in admin.
2. API: the version's approver is the admin and the owner is that name.
3. Details page: the Approvers and Owner fields show the name.

**POL-041 `<pdf|docx>`: a file with no owner and no approver raises the unmatched notification** `@p0 @negative` (2 cases)
1. Import a file without owner and approver.
2. Wait for the notification naming the policy: it contains "Missing Owner: No matching user was found for the policy owner." and "Unmatched Approver: No matching user was found."
3. API: no approver assigned. Details page: Owner and Approvers show N/A.

**POL-042 doc: owner and approver reach the policy after the .doc conversion** `@p1` and **POL-043 doc: a file with no owner and no approver raises the unmatched notification** `@p1 @negative`: the same as above with the Word 97-2003 sample files (title swapped in the file bytes); `POL-042` skips when the signed-in user is not the person named in the sample file. Not passing yet: see the status table.

## policy-overview.spec.ts
**POL-050 the status cards show the counts of the dashboard API** `@p0 @smoke`: read `/policy-dashboard`, open Overview; Policies, Published, In Review, Draft, Expired, Archived show the API numbers.

**POL-051 each status card opens All Policies filtered by that status** `@p1`: click each card; the URL is `/policies/all-policies` with `status=<key>` (none for Policies).

**POL-052 the chart cards are shown and the status donut adds up** `@p1`: Policy Status, Approval Workflow, Acceptance Rate, Framework Coverage, Workforce Assignment are shown; the donut's centre number equals the sum of its legend values.

**POL-053 the tabs switch between Overview, All Policies, Policy Library and My Approvals** `@p1`: click each tab; the URL and the selected tab follow.

**POL-054 a new policy raises the Policies count on the overview** `@p0 @slow`: read the total, import a policy, read it again (+1); the Policies card shows the new total.

## policy-library-download-controls.spec.ts
**POL-062 the library lists templates, each with Add or Added** `@p1 @smoke`: columns Name, Description, Framework, Action; the first row shows Add or Added.

**POL-063 search narrows the library and an unknown name shows no policies** `@p1`: search a template name (its row shows); search "zz-no-such-template": no row and "No policies found."

**POL-064 the Status filter shows only Added or only Not added templates** `@p1`: Status > Added: every row shows "Added"; Clear all; Status > Not added: every row has an Add button.

**POL-065 the Framework filter keeps only that framework and Clear all restores the list** `@p1`: Framework > ISO/IEC 27001: every row shows it; Clear all restores the list.

**POL-066 View opens the template details** `@p2`: View on the first row opens a dialog with that template's name.

**POL-060 download a policy as a PDF** `@p1`: import a policy, open it, click "Download policy PDF for version ..."; the file name ends in `.pdf` and the content starts with `%PDF-`.

**POL-061 map a control to the draft version and unlink it** `@p1`
1. Import a policy; Mapped Controls tab shows "No controls found".
2. "+" (Add Controls): tick the first control, Add selected; the tab shows "Mapped Controls (1)".
3. Unlink it: "No controls found" again (a draft allows unlinking).

**POL-067 mapped controls belong to a version: a published version is locked, the new draft has its own** `@p0`
1. Map control A on version 1 (draft); approve it (published).
2. Version 1 still shows A and has no unlink button (only drafts can unlink).
3. New minor version 2 (draft): map a different control B; it can be unlinked.
4. Switch the Version dropdown back to 1: it shows A and does not show B.
5. Unlink B on version 2: version 1 keeps A.

## policy-lifecycle.spec.ts
**POL-070 a draft with no approver: lifecycle waits, summary is empty, dates are N/A** `@p0`: Overview shows Created and Draft done (2 of 4), "Waiting for approver sign-off" in progress, "Not yet published" pending; Approval Summary "0/0 approved" and "No approvers on this version."; Next Review and Expires On are N/A.

**POL-071 a draft awaiting its approver shows who must sign off** `@p0`: "Awaiting sign-off from <approver>" in progress; summary "0/1 approved" with a pending row; Expires On N/A.

**POL-072 a rejected version shows Rejected, who rejected it and the reason** `@p0`: reject on My Approvals with a reason; the lifecycle step reads Rejected with "Rejected by <approver>" and a date; summary "1 rejected" with the reason in the row; Expires On is N/A.

**POL-073 a published version: all four steps done, approver and date shown, review and expiry dates set** `@p0`: approve; 4 of 4 complete, "Approved by <approver>", "Policy published and made active" with the publish date; summary "1/1 approved"; Expires On is a year after publishing (1 day for time zones) and Next Review a month before it; the header shows both.

**POL-074 every version shows its own lifecycle, approvals and dates (draft, published, superseded)** `@p0`
1. Approve version 1; create a minor version 2 with the approver.
2. Version 2 (draft): awaiting sign-off, not published, "0/1 approved", Expires On N/A. Version 1: 4 of 4.
3. Approve version 2: version 1 is superseded and keeps its dates; version 2 has its own.
4. Each version: published has 4 steps (Created, In Review, Approved, Published), superseded has 3 (no In Review); "1/1 approved"; its own Expires On and Next Review.

**POL-075 an imported policy whose file names an approver and a date: lifecycle and summary stay consistent** `@p1` (fails on purpose, see status): import with an approver and a date in the file; summary matches the approver; published only when every step is complete; no completed step may read "Pending" or "In progress"; dates counted from the file's date.

**POL-076 a new version of a published policy shows pending only for itself, the previous version stays published** `@p0`
1. Publish version 1; create version 2 with the approver.
2. API: version 1 still published and current; version 2 not published with a pending approver.
3. Version 2: lifecycle incomplete, awaiting sign-off in progress, Published pending, "0/1 approved", pending row, Expires On N/A.
4. Version 1: 4 of 4, published with its own date, "1/1 approved", approved row, its own dates.

## policy-acknowledge.spec.ts
**POL-090 publish a policy, the employee acknowledges it in the policy portal, Personnel Acceptance shows it** `@p0 @slow` (needs `USER_EMPLOYEE_EMAIL`, the test mailbox `TEST_MAIL_*`, and the employee in the Workforce; skips with the reason otherwise)
1. API: find the employee in the workforce and read their department.
1b. Admin: Users > Responsibilities: Compliance Manager must be held by the admin (only a policy approver can be chosen as approver and approve). When "Add assignee" is disabled someone already holds it (only one person can); otherwise the admin is added. The page then waits for the app's token refresh and moves to a blank page, so the next API call cannot race it.
2. Admin: import a policy; edit it with the employee's department as the workforce and the admin as approver; approve it on My Approvals; it is published.
3. Admin: the policy's Personnel Acceptance tab lists the employee as pending, with "N/A" as the acknowledged date.
4. Employee, in a brand-new isolated browser (empty storage state): policy portal sign-in with the email, the six-digit code is read from the test mailbox (mail titled "Your Login Verification Code", newer than the request) and typed into the real OTP input, Verify OTP, organization chosen if asked.
5. Employee: My Policies, search the policy: it is listed as pending; open it, tick "I have read and agree to", Acknowledge; the dialog closes by itself; the row shows acknowledged and the Acknowledged filter lists it.
6. Admin: Personnel Acceptance shows the employee as acknowledged with a date.

## policy-search-filters.spec.ts
**POL-080 search by name and department, the version-status dropdown, Clear Filter, and approved policies leave the list** `@p0 @slow`
1. Make three policies for the approver: one waiting, one rejected by the approver, one approved.
2. My Approvals: waiting and rejected are listed; the approved one has left.
3. Search by name finds only that policy; search "Security" (department) finds it; "zz-no-such-policy" shows "No data found".
4. Status dropdown: Draft lists waiting and rejected; In Review and Published list neither; Clear Filter brings both back.

**POL-081 each status filter lists only that status, and Clear all restores the list** `@p1`: for Draft, Published, Archived: apply the filter, every row shows that status; Clear all restores the list.

**POL-082 the Framework filter lists that framework's policies, also together with a status; a search with no match shows no data** `@p1` (fails today, see status)
1. Framework filter alone: rows of that framework are listed.
2. With the Draft status as well: Draft rows of that framework are listed.
3. Search "zz-no-such-policy-title": "No data found"; clear it to restore the list.
