# TPRM test data

Reusable data for the Third-Party Risk Management (vendor) specs in `tests/tprm/`.

| Path | Purpose |
|---|---|
| `vendors.json` | Anchor vendor, disposable-vendor template, and the negative / edge / suspect case tables |
| `files/` | Evidence uploads (`evidence-policy.pdf`, `evidence-notes.txt`) and a disallowed type (`not-allowed.exe`) |
| `state/<env>.json` | Written by the specs: IDs of the anchor vendor and its assessment in that environment, reused by later runs |

## Anchor vendor (reused across runs)

`muthumanick2404@gmail.com` in the QA org, data exposure **medium**. It is never deleted by tests.

1. The first run (`TPRM-000`) creates it if missing and records its IDs in `state/qa.json`. QA sends an invite to the mailbox.
2. **One-time manual step:** open the invite email, click the link and set the password. It must match `USER_VENDOR_PASSWORD` in `.env.qa`.
3. From then on the vendor-portal specs log in as this vendor. Each lifecycle run first resets the assessment's answers (admin `reset-answers`), so the same vendor and assessment can be reused indefinitely.

Until step 2 is done, the vendor-portal specs are skipped and say why.

## Disposable vendors

Admin-side specs create vendors named `e2e-<run>-w<n>-…` with `@example.com` emails, so invites never reach a real person. They remove them in teardown. Leftovers from aborted runs can be found in TPRM Inventory by searching `e2e-`.

## Conventions

- Dates are day offsets from "today", resolved at run time, because the backend rejects past start and due dates.
- Category, sub-category and country are matched by **name** against the environment. `subCategory: null` means the first sub-category of the category.
- No secrets in this folder. Credentials live only in `.env.<env>`.
