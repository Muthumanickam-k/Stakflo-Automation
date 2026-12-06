import { expect, test } from "../../src/fixtures/audits";
import { getUser } from "../../src/config/users";
import { isoDay } from "../../src/audits/AuditApi";
import { canRegisterAuditors, newAuditorEmail, AUDITOR_INVITE_LINK } from "../../src/audits/secondAuditor";
import { waitForMailLink } from "../../src/mail/mailbox";
import { CreateAuditWizard } from "../../src/pages/audits/CreateAuditWizard";
import { uniqueName } from "../../src/utils/data";

/** Editing an audit, and inviting auditors again. All on screen; the API prepares and verifies. */
test.describe("Edit audit and auditor invites @audits @slow", () => {
  test.describe.configure({ timeout: 6 * 60_000 });

  test("AUD-150 edit the title of a future audit through the wizard @p0", async ({ page, audits, makeInternalAudit, activeAudits }) => {
    const audit = await makeInternalAudit(); // starts in 30 days
    const newTitle = uniqueName("audit-edited");
    await activeAudits.open();
    await activeAudits.card(audit.audit_title).getByRole("button", { name: "Audit actions" }).click();
    await page.getByRole("menuitem", { name: "Edit Audit" }).click();
    const wizard = new CreateAuditWizard(page);
    await expect(wizard.dialog).toBeVisible();
    await wizard.edit(newTitle);

    await expect(activeAudits.card(newTitle)).toBeVisible({ timeout: 30_000 });
    expect((await audits.list()).find((a) => a.id === audit.id)?.audit_title, "saved").toBe(newTitle);
  });

  test("AUD-151 an audit whose start date has passed cannot be edited @p0 @negative", async ({ page, audits, makeInternalAudit, activeAudits }) => {
    const audit = await makeInternalAudit({ start_date: isoDay(-2), end_date: isoDay(20) });
    await activeAudits.open();
    await activeAudits.card(audit.audit_title).getByRole("button", { name: "Audit actions" }).click();
    await page.getByRole("menuitem", { name: "Edit Audit" }).click();
    const wizard = new CreateAuditWizard(page);
    await expect(wizard.dialog).toBeVisible();
    await wizard.edit(uniqueName("audit-should-not-save"));

    await expect(page.getByText("Cannot edit audit details after the start date has passed.")).toBeVisible({ timeout: 20_000 });
    expect((await audits.list()).find((a) => a.id === audit.id)?.audit_title, "title unchanged").toBe(audit.audit_title);
  });

  test("AUD-152 resend the invite to an auditor who has not registered yet @p1", async ({
    page,
    audits,
    me,
    framework,
    makeInternalAudit,
    activeAudits,
    cleanup,
  }) => {
    test.skip(!canRegisterAuditors(), "needs the test mailbox (TEST_MAIL_*)");
    await makeInternalAudit({ start_date: isoDay(0), end_date: isoDay(30) });
    const email = newAuditorEmail(uniqueName("invitee"), cleanup);
    const audit = await audits.createExternal(framework.id, me.id, { name: "E2E Invited Auditor", email });
    cleanup.add(`delete external audit ${audit.id}`, async () => {
      await audits.remove(audit.id);
    });
    // Creating an audit sends no mail: the first invite goes out from the card's "Invite <name>" button.
    await activeAudits.open();
    await activeAudits.card(audit.audit_title).getByRole("button", { name: "Invite E2E Invited Auditor" }).click();
    const firstLink = await waitForMailLink(email, AUDITOR_INVITE_LINK);

    // After that the button becomes "Resend invite <name>".
    await page.reload();
    await activeAudits.card(audit.audit_title).getByRole("button", { name: /Resend invite/ }).click();
    const dialog = page.getByRole("dialog").filter({ hasText: "Resend invite" });
    await expect(dialog).toContainText(email);
    await dialog.getByRole("button", { name: "Send link" }).click();
    await expect(dialog).toBeHidden({ timeout: 30_000 });

    // A second mail arrives, with a new link.
    const secondLink = await waitForMailLink(email, AUDITOR_INVITE_LINK, 3 * 60_000, [firstLink]);
    expect(secondLink).not.toBe(firstLink);
  });

  test("AUD-153 notify the internal auditor of an audit @p1", async ({ page, makeInternalAudit, activeAudits }) => {
    const audit = await makeInternalAudit();
    await activeAudits.open();
    await activeAudits.card(audit.audit_title).getByRole("button", { name: /Notify/ }).click();
    await expect(page.getByText("Notification sent successfully")).toBeVisible({ timeout: 20_000 });
  });

  test("AUD-154 the external auditor already registered is shown as active, with no resend @p2", async ({ externalAudit, activeAudits }) => {
    const email = getUser("external_auditor").email;
    expect(email).toBeTruthy();
    await activeAudits.open();
    const card = activeAudits.card(externalAudit.audit.audit_title);
    await expect(card).toBeVisible();
    await expect(card.getByRole("button", { name: /Resend invite/ }), "an active auditor has nothing to resend").toHaveCount(0);
  });
});
