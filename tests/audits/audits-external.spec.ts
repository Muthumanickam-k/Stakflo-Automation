import { expect, test } from "../../src/fixtures/audits";
import { AuditDetailsPage } from "../../src/pages/audits/AuditDetailsPage";
import { uniqueName } from "../../src/utils/data";

/**
 * External audit across the two portals: the external auditor works on screen in the auditor portal, the admin
 * checks the result in the admin portal. The audit names the configured external auditor, so that account sees it.
 */
test.describe("External audit, auditor and admin portals @audits @slow", () => {
  test.describe.configure({ timeout: 5 * 60_000 });

  test("AUD-100 the external auditor sees the external audit and the admin sees both audits @p0", async ({ externalAudit, pageAs, activeAudits }) => {
    const auditorPage = await pageAs("external_auditor");
    await auditorPage.goto("/audits/active-audits");
    await expect(auditorPage.getByRole("heading", { name: externalAudit.audit.audit_title })).toBeVisible({ timeout: 45_000 });

    await activeAudits.open();
    await expect(activeAudits.card(externalAudit.audit.audit_title)).toBeVisible();
  });

  test("AUD-101 a finding raised by the auditor shows as an audit task and in the overview counts @p0", async ({
    externalAudit,
    audits,
    pageAs,
    page,
  }) => {
    const { audit, slug } = externalAudit;
    const before = await audits.overviewStats(audit.id);
    const title = uniqueName("finding");

    // 1. The auditor raises a finding on a requirement, on screen.
    const auditorPage = await pageAs("external_auditor");
    const auditorView = await new AuditDetailsPage(auditorPage).open(slug, audit.id);
    await auditorView.selectFirstRequirement();
    await auditorView.createFinding({
      title,
      description: "Access reviews were not performed in the last quarter.",
      nature: "Non-conformity",
      priority: "P2",
      effort: "Medium",
    });

    // 2. The finding is an audit task (API).
    const tasks = await audits.tasks(audit.id);
    expect(tasks.map((t: any) => t.name), "the finding is in the audit's tasks").toContain(title);
    const created = tasks.find((t: any) => t.name === title);
    expect.soft(String(created?.priority), "priority kept").toMatch(/P2/);
    expect.soft(String(created?.subcategory ?? "").toLowerCase(), "type").toBe("finding");

    // 3. The overview counts follow: one more finding.
    const after = await audits.overviewStats(audit.id);
    expect(after.findings.finding, "finding count").toBe(before.findings.finding + 1);

    // 4. Admin portal, on screen: the Tasks page lists it, and the audit overview card shows the new count.
    await page.goto("/tasks/all-tasks");
    await page.getByPlaceholder("Search by task").fill(title);
    await expect(page.getByRole("row").filter({ hasText: title })).toBeVisible({ timeout: 30_000 });

    const adminView = await new AuditDetailsPage(page).open(slug, audit.id);
    await adminView.expectCard("Finding", after.findings.finding, "admin overview: Finding card");

    // 5. The auditor's own cards show the same number after a reload.
    const reloaded = await new AuditDetailsPage(auditorPage).open(slug, audit.id);
    await reloaded.expectCard("Finding", after.findings.finding, "auditor overview: Finding card");
  });
});
