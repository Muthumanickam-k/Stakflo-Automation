import { expect, test } from "../../src/fixtures/audits";
import { isoDay } from "../../src/audits/AuditApi";
import { getUser } from "../../src/config/users";
import { CreateAuditWizard } from "../../src/pages/audits/CreateAuditWizard";
import { uniqueName } from "../../src/utils/data";

/** Creating audits through the on-screen wizard (the API rules are in audits-rules.spec.ts). */
test.describe("Create audit on screen @audits @slow", () => {
  test.describe.configure({ timeout: 4 * 60_000 });

  test("AUD-110 create an internal audit through the wizard @p0 @smoke", async ({ page, audits, me, framework, activeAudits, cleanup }) => {
    const title = uniqueName("audit");
    // Delete the audit by title however far the test gets (the wizard may create it before an assertion fails).
    cleanup.add(`delete audit titled ${title}`, async () => {
      const found = (await audits.list()).find((a) => a.audit_title === title);
      if (found) await audits.remove(found.id);
    });
    await activeAudits.open();
    const wizard = await new CreateAuditWizard(page).open();
    await wizard.create({ framework: framework.name, type: "internal", title });

    await expect(activeAudits.card(title)).toBeVisible({ timeout: 30_000 });
    const created = (await audits.list()).find((a) => a.audit_title === title);
    expect(created, "the audit exists").toBeTruthy();
    expect.soft(created!.audit_type).toBe("internal");
    expect.soft(created!.status).toBe("pending");
    expect.soft(created!.framework_id ?? created!.framework?.id).toBe(framework.id);
    const detail: any = (await audits.get(created!.id)).data;
    expect.soft(String(detail?.poc_id ?? detail?.audit?.poc_id), "POC is the signed-in user").toBe(me.id);
  });

  test("AUD-111 step 1 shows the errors for an empty form @p1 @negative", async ({ page, activeAudits }) => {
    await activeAudits.open();
    const wizard = await new CreateAuditWizard(page).open();
    await wizard.next();
    for (const message of ["Framework is required", "Audit type is required", "Audit title is required"]) {
      await expect.soft(wizard.dialog.getByText(message), message).toBeVisible();
    }
  });

  test("AUD-112 the wizard refuses a second internal audit and an external one without an internal @p0 @negative", async ({
    page,
    framework,
    makeInternalAudit,
    activeAudits,
  }) => {
    // No internal audit yet: external is not allowed.
    await activeAudits.open();
    let wizard = await new CreateAuditWizard(page).open();
    await wizard.dialog.getByRole("combobox").filter({ hasText: /framework/i }).first().click();
    await page.getByPlaceholder("Search framework").fill(framework.name);
    await page.getByRole("option", { name: new RegExp(framework.name, "i") }).first().click();
    await expect(wizard.typeOption("external")).toBeDisabled();
    await expect(wizard.dialog.getByText("Create an internal audit for this framework before creating an external audit.")).toBeVisible();
    await page.keyboard.press("Escape");

    // With an internal audit: a second internal one is not allowed.
    await makeInternalAudit();
    await activeAudits.open();
    wizard = await new CreateAuditWizard(page).open();
    await wizard.dialog.getByRole("combobox").filter({ hasText: /framework/i }).first().click();
    await page.getByPlaceholder("Search framework").fill(framework.name);
    await page.getByRole("option", { name: new RegExp(framework.name, "i") }).first().click();
    await expect(wizard.typeOption("internal")).toBeDisabled();
    await expect(wizard.dialog.getByText("An internal audit already exists for this framework.")).toBeVisible();
  });

  test("AUD-113 create an external audit for the external auditor through the wizard, who then sees it @p0", async ({
    page,
    audits,
    framework,
    makeInternalAudit,
    activeAudits,
    pageAs,
    cleanup,
  }) => {
    // The internal audit comes first (API, see AUD-110 for the on-screen path) and starts today, like the external one.
    await makeInternalAudit({ start_date: isoDay(0), end_date: isoDay(30) });
    const auditor = getUser("external_auditor");
    const title = uniqueName("audit-ext");
    cleanup.add(`delete external audit titled ${title}`, async () => {
      const found = (await audits.list()).find((a) => a.audit_title === title);
      if (found) await audits.remove(found.id);
    });

    await activeAudits.open();
    const wizard = await new CreateAuditWizard(page).open();
    await wizard.create({
      framework: framework.name,
      type: "external",
      title,
      external: { name: "E2E External Auditor", email: auditor.email, organization: "E2E Auditors Ltd" },
    });

    await expect(activeAudits.card(title)).toBeVisible({ timeout: 30_000 });
    const created = (await audits.list()).find((a) => a.audit_title === title);
    expect(created, "the external audit exists").toBeTruthy();
    expect(created!.audit_type).toBe("external");

    const auditorPage = await pageAs("external_auditor");
    await auditorPage.goto("/audits/active-audits");
    await expect(auditorPage.getByRole("heading", { name: title })).toBeVisible({ timeout: 45_000 });
  });
});
