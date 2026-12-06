# Audits module: test plan

Written from the frontend (`src/pages/audits/`) and the backend (`AuditController`, `routes/audit.php`, `routes/auditor.php`). Nothing here has been run yet. IDs are `AUD-nnn`. Priority: p0 core flow, p1 important, p2 edge.

**Screens:** `/audits/audit-overview` (Overview, timeline/calendar), `/audits/active-audits` (list, search, create, edit, delete, resend invite, notify auditor), audit details (overview stats, tasks, requirements, clause statuses, review status), internal report, scopes.
**Roles:** admin creates and manages (`create_audit`, `view_all_audits`, `view_audit_details`, `audit_users`, `overview_audits`). External auditor logs in on the auditor portal (`routes/auditor.php`).

## Rules that drive the cases (from the backend)
- Create needs: type (internal or external), title (max 255), framework, start date, end date (on or after start), internal POC, at least one auditor.
  - Internal: each auditor is an existing user. External: each auditor needs name and a valid email, plus the auditor organization.
- **One internal and one external audit per framework.** Cancelled audits do not count. Message: "An internal audit already exists for this framework." (or "external").
- **An external audit needs an internal audit first** for the same framework: "An internal audit must be created for this framework before creating an external audit."
- External auditor access window: end on or after start ("Access end date must be on or after access start date."), **at most 90 days** ("External auditor access cannot exceed 90 days.").
- **Edit is blocked after the start date has passed:** "Cannot edit audit details after the start date has passed." On edit, start date and access start date must be today or later.
- Clause status values: compliant, non_compliant, partially_compliant, na. Scope text items max 500 characters.

## A. Active Audits list
| ID | Case | Pri | Expected |
|---|---|---|---|
| AUD-001 | Open `/audits/active-audits` as admin | p0 | List shows; Active Audits tab selected; Create button visible |
| AUD-002 | Search by audit title ("Search by audit title") | p1 | Only matching audits; clearing restores the list; no match shows an empty state |
| AUD-003 | A new audit appears in the list with its type, framework, dates and status "pending" | p0 | Row matches what was entered |
| AUD-004 | Tabs: Overview and Active Audits (permission `overview`) | p1 | Overview tab only for users with overview permission |

## B. Create audit (internal)
| ID | Case | Pri | Expected |
|---|---|---|---|
| AUD-010 | Create an internal audit with every field valid (framework, title, dates, POC, one internal auditor) | p0 | Created, appears in the list; API shows status pending |
| AUD-011 | Submit the empty form | p0 | Required-field errors; nothing created |
| AUD-012 | End date before start date | p0 | "End date must be on or after start date" |
| AUD-013 | Title of 256 characters | p2 | Rejected (max 255); 255 accepted |
| AUD-014 | No auditor selected | p0 | "At least one auditor is required" |
| AUD-015 | Second internal audit for the same framework | p0 | "An internal audit already exists for this framework." |
| AUD-016 | After cancelling or deleting the first, create another for the same framework | p1 | Allowed (cancelled audits do not count) |
| AUD-017 | Scope: add in-scope and out-of-scope items; an item over 500 characters | p1 | Saved and shown in Scope Details; the long item is rejected |
| AUD-018 | Scope Details dialog: search "Search category or requirement", choose clauses, "Confirm this scope?" | p1 | Chosen clauses saved and shown on the audit |

## C. Create audit (external)
| ID | Case | Pri | Expected |
|---|---|---|---|
| AUD-020 | External audit for a framework with no internal audit | p0 | "An internal audit must be created for this framework before creating an external audit." |
| AUD-021 | External audit after an internal one exists, with auditor name, valid email and organization | p0 | Created; auditor invite mail sent to the test mailbox |
| AUD-022 | Missing auditor organization, name, or email | p0 | Required errors |
| AUD-023 | Invalid auditor email ("Invalid email format") | p1 | Rejected |
| AUD-024 | Access end before access start | p1 | "Access end date must be on or after access start date." |
| AUD-025 | Access window of 91 days | p0 | "External auditor access cannot exceed 90 days."; exactly 90 accepted |
| AUD-026 | Second external audit for the same framework | p0 | "An external audit already exists for this framework." |
| AUD-027 | Multiple external auditors on one audit | p1 | All created and listed; each gets an invite |

## D. Edit and delete
| ID | Case | Pri | Expected |
|---|---|---|---|
| AUD-030 | Edit title, dates and POC of a future audit | p0 | Saved and shown in the list |
| AUD-031 | Edit an audit whose start date has passed | p0 | "Cannot edit audit details after the start date has passed." |
| AUD-032 | Edit start date to a past date | p1 | "Start date must be today or a future date" |
| AUD-033 | Delete an audit (Delete Audit dialog) | p0 | Removed from the list and the API |
| AUD-034 | Cancel the delete dialog | p2 | Audit stays |

## E. Auditor invitation and access (external)
| ID | Case | Pri | Expected |
|---|---|---|---|
| AUD-040 | "Resend invite" dialog on an external audit | p1 | Success toast; a second mail arrives |
| AUD-041 | Notify auditor ("Notification sent successfully") | p1 | Toast; mail arrives |
| AUD-042 | Auditor opens the invite link and completes registration | p0 | Registered; can sign in on the auditor portal |
| AUD-043 | Auditor signs in and sees only the audits they were invited to | p0 | No other audit visible |
| AUD-044 | Renew auditor access (`renew-access`) after the window ended | p1 | Access works again for the new window |
| AUD-045 | Auditor outside the access window | p1 | Cannot view audit data |
| AUD-046 | Auditor tries a write action (create, edit, delete an audit) | p0 | Refused (permission) |

## F. Audit details: overview, requirements, statuses
| ID | Case | Pri | Expected |
|---|---|---|---|
| AUD-050 | Open an audit; overview statistics match `overview-stats` | p0 | Numbers equal the API |
| AUD-051 | Tasks list for the audit | p1 | Matches `tasks` API |
| AUD-052 | Open a requirement (clause) | p1 | Detail page shows the clause, evidence and tasks |
| AUD-053 | Set each clause status: compliant, non_compliant, partially_compliant, na | p0 | Saved; statistics update |
| AUD-054 | Invalid clause status through the API | p2 | 422 |
| AUD-055 | Set the compliance status of the audit | p1 | Saved and shown |
| AUD-056 | Review status: update one, "complete all", "reopen all", "reset all" | p1 | Each state change shown and counted correctly |
| AUD-057 | Internal report page loads and its figures match the audit | p1 | Matches statistics |

## G. Overview timeline
| ID | Case | Pri | Expected |
|---|---|---|---|
| AUD-060 | Overview tab shows the timeline/calendar; a new audit appears on its dates | p1 | Entry on the right dates (`calendar` API) |
| AUD-061 | Clicking an audit in the timeline opens its details | p2 | Correct audit opens |

## H. Permissions and audit log
| ID | Case | Pri | Expected |
|---|---|---|---|
| AUD-070 | A user without `create_audit` cannot see Create, Edit or Delete, and the APIs return 403 | p0 | Hidden in UI; 403 from API |
| AUD-071 | A user without `view_all_audits` cannot list audits | p1 | Hidden/403 |
| AUD-072 | Creating, editing and deleting an audit is recorded in the organization audit log | p1 | Entries appear (`/audit-logs`) |

## Data and cleanup
- Every test uses an `e2e-` title and deletes its audit afterwards (`DELETE /audits/{id}`). Deleting a framework's only internal audit blocks an external one, so clean up external audits first.
- Only one audit per type per framework is allowed, so tests that create audits need a framework with none, or must delete the existing audit first. Check which frameworks the QA organization has before running.
- External invites send real mail: use the configured test Gmail address only.

## Not covered here
Auditor evidence requests and comments, report export (`/export`), integration with Frameworks and Evidence modules.

## UI coverage (rule: every feature runs on screen at least once)
| Feature | On-screen case | API-only cases |
|---|---|---|
| Create internal audit | AUD-110 (wizard) | AUD-010 to AUD-015 |
| Create external audit | AUD-113 (wizard) | AUD-020, AUD-022 to AUD-025 |
| Wizard rules (one per type, external needs internal) | AUD-111, AUD-112 | AUD-015, AUD-020 |
| List, search | AUD-001 to AUD-003 | none |
| Delete | AUD-033b, AUD-034 | AUD-033 |
| Auditor finding to admin tasks and cards | AUD-101 | none |
| **Gaps (no on-screen case yet)** | edit audit, resend invite, notify auditor, clause and review status, evidence upload and auditor view, auditor cards counts | |
