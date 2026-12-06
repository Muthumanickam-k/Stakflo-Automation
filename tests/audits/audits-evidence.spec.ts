import { expect, test } from "../../src/fixtures/audits";
import { evidenceFiles } from "../../src/audits/evidenceFiles";
import { AuditDetailsPage, AuditRequirementPanel } from "../../src/pages/audits/AuditDetailsPage";
import { EvidenceUploadPage } from "../../src/pages/audits/EvidenceUploadPage";
import { uniqueName } from "../../src/utils/data";

/**
 * Evidence reaches an audit requirement through the controls mapped to it. The admin uploads documents (every accepted
 * format) to an evidence item of a requirement in the Evidence module, and the external auditor then sees them on that
 * requirement in the auditor portal.
 */
test.describe("Audit evidence, admin upload and auditor view @audits @slow", () => {
  test.describe.configure({ timeout: 10 * 60_000 });

  test("AUD-120 documents of every format uploaded by the admin are seen by the external auditor @p0", async ({
    externalAudit,
    audits,
    pageAs,
    page,
  }) => {
    const { audit, slug } = externalAudit;
    const tag = uniqueName("ev").toLowerCase();
    const files = evidenceFiles(tag);

    // 1. Admin: find a requirement whose controls have an evidence item.
    const before = await audits.overviewStats(audit.id);
    const adminView = await new AuditDetailsPage(page).open(slug, audit.id);
    const panel = new AuditRequirementPanel(page);
    const { detail, text: requirementText, clauseId } = await panel.selectRequirementWhere(audit.id, (d) => (d.controls ?? []).length > 0);
    const controlName: string = detail.controls[0].name;
    expect.soft(before.evidence.total, "the overview Evidence card counts evidence of this framework").toBeGreaterThan(0);
    await adminView.expectCard("Evidence", before.evidence.total, "admin Evidence card = API");

    // 2. Admin (Evidence module, on screen): a new evidence item linked to a control of that requirement, then one file of
    // each format uploaded to it, so the requirement lists them.
    const evidence = await new EvidenceUploadPage(page).open();
    const evidenceTitle = `${tag}-evidence`;
    await evidence.createEvidence(evidenceTitle, "E2E evidence for the audit requirement");
    // The new item's panel opens by itself after Create.
    await evidence.linkControl(controlName);
    await evidence.uploadDocuments(files);

    // 3. The requirement now lists every uploaded document (API as the oracle).
    {
      const now: any = (await audits.requirement(audit.id, clauseId)).data;
      const summary = (now?.evidences ?? []).map((e: any) => `${e.name} [${(e.collections ?? []).length} docs]`).join("; ");
      test.info().annotations.push({ type: "requirement evidences after upload", description: summary || "none" });
    }
    await expect
      .poll(async () => JSON.stringify((await audits.requirement(audit.id, clauseId)).data ?? {}), { timeout: 60_000 })
      .toContain(files[0].name);
    const body = JSON.stringify((await audits.requirement(audit.id, clauseId)).data);
    for (const file of files) expect.soft(body, `${file.name} is on the requirement`).toContain(file.name);

    // 4. The external auditor opens the same requirement in the auditor portal and sees them all.
    const auditorPage = await pageAs("external_auditor");
    await new AuditDetailsPage(auditorPage).open(slug, audit.id);
    await new AuditRequirementPanel(auditorPage).selectRequirementWhere(audit.id, (d) => JSON.stringify(d).includes(files[0].name));
    for (const file of files) {
      await expect.soft(auditorPage.getByText(file.name, { exact: false }).first(), `auditor sees ${file.name}`).toBeVisible({ timeout: 20_000 });
    }
    expect(requirementText).toBeTruthy();
  });

  test("AUD-121 the Evidence card counts agree for admin, auditor and the API @p1", async ({ externalAudit, audits, pageAs, page }) => {
    const { audit, slug } = externalAudit;
    const stats = await audits.overviewStats(audit.id);
    const admin = await new AuditDetailsPage(page).open(slug, audit.id);
    const auditor = await new AuditDetailsPage(await pageAs("external_auditor")).open(slug, audit.id);
    await admin.expectCard("Evidence", stats.evidence.total, "admin");
    await auditor.expectCard("Evidence", stats.evidence.total, "auditor");
  });
});
