# Policy: open issues to check by hand

Saved 2026-12-06. None of these is a confirmed bug or a ticket yet. Check each by hand, then either ticket it or fix the test.

## 1. `.doc` import fails on the server (`POL-042`, `POL-043`)
- A `.doc` import gave the notification "Failed to fetch or extract document '<title>':" (text cut off) and no policy appeared.
- The server converts `.doc` to `.docx` with LibreOffice, a step `.pdf` and `.docx` never use.
- **Check:** upload `test-data/policy/e2e-policy-no-people.doc` unedited (its title is the placeholder `e2e-0000000000-w0-policy-0000`).
  - Imports: my title swap in the file bytes damaged it, so fix the loader in `src/policy/policyDoc.ts`.
  - Also fails: `.doc` import is broken on QA. Ticket it as "[Policies] - Importing a .doc file fails with 'Failed to fetch or extract document'".

## 2. PDF: owner is lost when the Document Control table has no header row
- A one-row table `Policy Owner | <name>` in a PDF gave the owner as the label "Policy Owner" (notification "Missing Owner … extracted policy owner 'Policy Owner'"). With a header row (`Field | Value`) the owner is read correctly. Word is fine either way.
- **Check:** make a Word file with a one-row "Policy Owner | <name>" table and no header row. Save it as .docx and as PDF, and import both. Compare the Owner field and the notification.
- If only the PDF loses the owner, it is a PDF-only gap in how tables are read.

## 3. The name typed on import is not used
- The import dialog has a "Policy name" field, but the policy engine takes the title from the document text. Typed `e2e-…-policy-446c` became `e2e-…-policy` in one run, and a file with generic text became "Information Security Policy" and was refused as a duplicate.
- **Check:** import a file and compare the name you typed with the name in All Policies.
- Related: a refused import shows "1 policy has been imported and is being processed" and nothing else. The reason ("Policy '<title>' already exists", "not valid", "Failed to fetch or extract") is only in the notifications. Ask whether the dialog should say so.

## 4. Archived policies keep their title
- A title stays taken after the policy is archived (backend `validatePolicyGenerationPreconditions`, engine duplicate check in `policy_init.py`). A re-import with the same title is refused, silently on screen.
- **Check:** import a file with the title of an archived policy and see whether the screen shows any error. If not, ticket "[Policies] - Importing a file with the title of an archived policy gives no error and the policy never appears".

## 5. AI generation rejects made-up titles (not a bug)
- `Given <title> and policy description are not valid.` is sent when the title is not a real policy name. The test now uses "Access Control Policy …". Listed so it is not re-raised.

## 6. Saved test session goes stale between runs
- An import sometimes gets `401 Your session has expired` at /import-policy, then the next test works. Seen 3 times (POL-010 twice, POL-061), not only on the first test of a run.
- **Check:** does the session really expire after about 10 minutes idle? If the app expires sessions that fast, it is worth raising.
- Test side: not fixed on purpose, since a retry would hide a real problem.

## Test work still to do
- Acknowledgement tests: needs an employee login (role `employee` is "needs a test mailbox").
- `.doc` smoke tests wait on item 1.
- `tests/policy/README.md` and the State table in `CLAUDE.md` do not yet list `POL-003b`, `POL-040` to `POL-043` and `POL-050` to `POL-054`.
- Audits: plan in `specs/audits-test-plan.md`, not automated.

## 7. An import whose file lists an approver with a date is published immediately (dev will fix)
- Import a file whose "Review and Approval" table names an approver and a date: the policy is created **published**, the approver is **approved**, `published_at` is the file's date (not the import time), and Expires On / Next Review are counted from that date. No one approved it in the app. A plain import (no approver in the file) is a normal draft.
- On the details page: Policy Lifecycle shows 4 of 4 complete, but the "In Review" step reads **"Pending"** although it counts as complete; Approved and Published show the file's date, earlier than the policy's Created date (e.g. 01-12-2026 before 06-12-2026).
- Test: `POL-075` records the result and fails on "a complete step must not say Pending" until fixed.
- Also seen in the lifecycle tests: a superseded version shows 3 of 3 steps (no In Review step); the user confirmed that is intended.

### 6b. The 401 at import may still create the policy
- In POL-072 the import answered `401 Your session has expired`, and a second submit was then refused with "Policy '<title>' already exists": the first request had been accepted. So the 401 is returned for a request the server processed. Check by hand: import a file and watch the dialog; do you ever see an error although the policy appears in the list? The tests now wait for the policy instead of resubmitting, and note "import answered 401" in the report.

### 7b. Correction (user, 2026-12-06): dates from the uploaded policy are intended
- For an imported policy the Approved and Published dates (and the Expires On / Next Review counted from them) come from the uploaded file, so they can be earlier than the Created date. That is by design, not a bug.
- What is still open in item 7: the lifecycle's "In Review" step reads "Pending" although the card counts it as complete (POL-075 fails on that). Not yet confirmed by the user as a bug.

## 8. All Policies: the Framework filter returns no policies
- On All Policies, choose a framework in the filter (for example ISO/IEC 27001): the list says "No data found". The request is `/policies?framework=ISO/IEC 27001` and the API answers **total 0**, alone or with a status (`status=draft` returns 9, `status=published` 3, while the Framework column of those policies shows ISO/IEC 27001). `POL-031` only checks that the request returns 200, so it never saw this.
- **Check by hand:** All Policies > filter > Frameworks > pick one. Does the list empty? (The Policy Library's framework filter works.) If yes, ticket: "[Policies] - All Policies framework filter returns no policies".
- **Test:** `POL-082` fails until fixed.

## 9. My Approvals: typing a search and changing the status quickly brings the old search text back
- Seen in `POL-080`: after typing a new search and choosing a status within the search debounce (about 0.8 s), the box showed the previous search text again. Minor; the test now waits for the debounce. Worth a look by hand.

## 6c. The import 401 is treated as a test problem (user, 2026-12-06)
- The user has never seen `401 Your session has expired` on import in the app, so it is not accepted as normal. The tolerant handling (wait for the policy anyway) is removed; `importPolicy` now refreshes the session through the API right before the page opens. A 401 that still shows up fails the test; if it does, record the test, how long the run had been going and whether another test ran just before.
- Not proven: that this removes it. Earlier theory: a saved session whose access token is a few minutes old runs out during the long import call, or the API client and the page refresh the same refresh token at the same moment.

## 10. An imported policy's title sometimes gets a temporary file name in front
- Seen in the All Policies list and in a lifecycle test: the policy typed as `e2e-2612061522-w0-policy-f866` is created as `tmpop4udict e2e-2612061522-w0-policy-f866` (an earlier one: `tmpp7y6jmzv e2e-2612061419-w0-policy-0d14`). The word looks like a temporary file name from the conversion of the uploaded file. At other times the engine adds a word at the end (`<title> rules`).
- Check by hand: import a PDF and a Word file and read the names in All Policies. If a "tmp..." prefix appears, ticket: "[Policies] - Imported policy title gets a temporary file name prefix".
- The import fixture now only requires the title to contain the typed name and records "title changed on import" in the report.
