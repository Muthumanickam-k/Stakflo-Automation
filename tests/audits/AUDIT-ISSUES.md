# Audits: open issues to check by hand

Saved 2026-12-06. None is a confirmed bug or a ticket yet.

## 1. An assigned external auditor cannot change review status (API refuses, screen allows)
- **Evidence (API, audit with the configured external auditor assigned):** `POST /audits/{id}/review-status` as the external auditor returns **403 "You do not have permission to perform this action."** for both `in_progress` and `review_completed`. As the admin (not assigned) it returns 403 "Only assigned internal or external auditors can update review status." That message says external auditors may update it.
- **Code:** the review-status routes (`routes/audit.php`: review-status, complete-all, reopen-all, reset-all, clause-statuses) carry `permission:create_audit` and `responsibility:internal_auditor` middleware. The screen enables the Status select for any assigned auditor (`AuditOverview.tsx`: `isAssignedAuditorForAudit`).
- **On screen (tests AUD-160, 161, 163, correct Status dropdown):** as the external auditor, choosing In Progress / Review Completed does not change the counts (In Progress stays 0), "Create Finding" stays enabled after Review Completed, and Overall status completes nothing. The same flows pass for an assigned internal auditor (AUD-166, AUD-167).
- **Check by hand:** sign in on the auditor portal as an assigned external auditor, open a requirement, change its Status. Do you see an error, or does it silently stay? If an external auditor is meant to review requirements, ticket: "[Audits] - External auditor cannot change a requirement's review status: the Status control is enabled but the request returns 403".
- **Tests:** AUD-160, AUD-161, AUD-163 (external auditor) fail until this is resolved. AUD-166 and AUD-167 cover the same flows for an assigned internal auditor.

## 2. Creating an audit sends no invite mail
- `POST /audits/create` creates the auditor record and mapping only. Mail is sent from the card's "Invite <name>" button (`/audits/invite-auditor`). Not a bug as such; worth confirming that is intended, since the wizard says nothing about it.

## 3. Auditor sign-in blanks out the first time in a test
- The first `pageAs("external_auditor")` after a long gap failed at the sign-in page (blank page, then a 403 "Unauthorized" page) until `AUTH-001` had saved a session. Same account and page work in `AUTH-001`. Not understood.
- A browser page and an API client for the same auditor in one test fork the session: use one or the other.

## 4. An external auditor can read an internal audit they are not assigned to
- **Evidence:** with the configured external auditor assigned only to an external audit, `GET /audits/list` as that auditor returns the **internal** audit too, and `GET /audits/{id}`, `/overview-stats` and `/tasks` of the internal audit all return 200. The auditor portal's Active Audits screen shows the internal audit card (title, internal POC, auditor, phase, findings count).
- **Check by hand:** sign in on the auditor portal as an external auditor and look at Active Audits: is an internal audit listed, and does View Details open it? If an external auditor should only see audits they are assigned to, ticket: "[Audits] - External auditor can see and open an internal audit they are not assigned to".
- **Test:** AUD-172 fails until this is resolved.

## 5. The auditor invite link opens the admin sign-in with "Your session has expired" (not understood)
- In test AUD-130 the second auditor's invite mail arrives (sent from the card's "Invite <name>" button). Opening its link (`/auditor/verify-link?_token=...`) in a fresh browser lands on the **admin** `/login` page with the banner "Your session has expired. Please sign in again to continue.", not on the auditor registration form.
- The page calls the verify-link API with the token; a 401 there is turned into this banner by the app's global handler. I do not know yet whether the token is rejected or something else.
- **Check by hand:** invite a new external auditor from an audit card, open the link from the mail in a private window. Do you reach the registration form (Name, Password, Confirm Password)? If you land on the admin login, ticket: "[Audits] - External auditor invite link opens the admin sign-in page with 'session expired' instead of the registration form".
- **Test:** AUD-130 passes the wizard part (scope picker, two auditors, one category each, invite) and stops at this registration step, so the "each auditor sees only their categories" check has not run.

## 6. Evidence on an audit requirement is not an item in the Evidence list
- The requirement panel shows evidence (for example "Soc2 report", 6 for the framework), but `/evidence/<that id>` says "Evidence not found." and the All Evidence list has no such row. Adding documents probably starts with "Create Evidence" linked to a control; that flow is not explored yet, so AUD-120 is not working.

### 5b. Invite link, more detail (API fine, browser not)
- API: `GET /auditor/verify-link?_token=...` (anonymous) returns 200 for the invited auditor, with `needs_accept`, the auditor, the domain and the organization name; the mail link has `_token` and `domain` and points at the QA host. So the token is valid.
- Browser, fresh context (no cookies; a fresh context at `/auditor-login` is not signed in): opening the same link ended once on the admin `/login` with the "session expired" banner (AUD-130) and once on the admin `/dashboard` with the admin APIs loading (diagnostic run). Neither is the auditor registration or "accept invite" screen.
- Needs a person to open a real invite link in a private window and say what appears.

### 6b. Evidence: what AUD-120 has learned so far (work in progress)
- Evidence module > Create Evidence (title + description) works. The new item opens in a side panel by itself (tabs Evidences, Controls, Comments; buttons Add Policy, Add URL, Upload Documents). The title is altered by the app: `e2e-2612061325-w0-ev-23a9-evidence` is shown as `E2e2612061325w0ev23a9evidence` (hyphens removed, first letter capitalised), and the list search for the original title finds nothing. Worth a look by hand: is stripping hyphens from an evidence title intended?
- Controls tab > "+" opens "Add Controls": a "Select Criteria" dropdown (preselected to the first criterion, e.g. "Security program & scope") and, below it, the controls of that criterion with checkboxes. To link the control of a given audit requirement, the right criterion must be chosen there. AUD-120 stops at this step (it typed into a field that is a dropdown).
- Next: choose the criterion by the requirement's name, tick the control, find the confirm button, then Upload Documents (11 formats, max 5 per upload) and check the auditor's view.

### 1b. Confirmed on screen for the configured external auditor (E2E External Auditor)
- Signed in on the auditor portal, audit assigned to this auditor: the Status control is **enabled**; choosing "In Progress" sends `POST /audits/<audit>/review-status` and gets **403 "You do not have permission to perform this action."**; a toast shows that same text and the status stays "Not Started".
- This is the configured test account only. If a real external auditor can change status, the difference may be this account's role or permissions in the QA organization (it is the account used by every test). A second, freshly invited auditor would show which it is, but the invite link does not reach the registration screen (item 5).

### 6c. Evidence (AUD-120): upload works, the requirement does not list the new item
- Works on screen, admin: Evidence > Create Evidence > (panel opens) Controls tab > "+" > search the control name ("Search by control") > tick it > "Add Controls" > Evidences tab > Upload Documents. All 11 formats (pdf, docx, doc, xlsx, xls, csv, json, txt, png, jpg, jpeg) upload in 3 batches of at most 5; each batch ends with "<n> documents uploaded successfully." and an Ok button. The documents list shows the names as given.
- Does not work yet: after linking the new evidence to a control of requirement 4.1 and uploading, `GET /audits/{id}/requirements/{clause}` still lists only one evidence item, "Soc2 report" (6 docs), and none of the new files. The item from the audit is not found in the Evidence list by name ("Soc2 report" gives "No data found") and `/evidence/<its id>` says "Evidence not found", so the audit's evidence comes from somewhere other than the items made in Create Evidence.
- Question for you: to "add evidence for a requirement in the admin portal", should the documents go to the existing item the requirement shows ("Soc2 report"), and where do you open it in the Evidence module? Or is a new item linked to the control expected to appear on the requirement (after some delay)?

### 6d. Resolved by the user: evidence shows on a requirement only when its control is compliant
- Today a requirement lists evidence only for controls that are **compliant**. A new evidence item linked to a non-compliant control is not shown, which is why AUD-120 does not see the 11 uploaded files on requirement 4.1. Confirmed by the user, 2026-12-06.
- **Dev will change this:** evidence is to be shown even when the control is not compliant. Until then AUD-120 fails at its "requirement lists the uploaded documents" step. It is kept as it is on purpose (the upload part works), and should pass once the dev fix is in. Do not weaken it.
- If this is needed sooner, the test can make the control compliant first and then check the requirement; not done.

## RESOLVED 2026-12-06: items 3, 5 and 5b were a test isolation bug, not app bugs
- Inside a test, Playwright gives every new browser context the test's own saved session unless the context sets `storageState` explicitly. My "isolated" browsers therefore started signed in as the admin. That is why the invite link landed on the admin dashboard or the admin login ("session expired"), and why the first auditor sign-in in a test blanked out or showed a 403 (the framework's own login opened `/auditor-login` with the admin session).
- Fix: every new context now passes an empty `storageState` (`src/auth/sessions.ts` login, `src/fixtures/contexts.ts` freshLogin, and the second-auditor context in AUD-130). With that, AUD-130 passes end to end: the invite link reaches the registration form and each auditor sees only the categories assigned to them.
- The user's rule, saved to memory: every portal works only in an isolated browser session.
- Possibly related, not proven: the intermittent `401 session expired` at `/import-policy` in the policy tests (`tests/policy/POLICY-ISSUES.md` item 6) may come from a re-login during a test; re-check after this fix.
