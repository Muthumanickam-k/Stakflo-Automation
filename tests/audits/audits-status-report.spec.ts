import fs from "node:fs";
import type { Page } from "@playwright/test";
import { expect, test } from "../../src/fixtures/audits";
import { AuditDetailsPage, AuditRequirementPanel } from "../../src/pages/audits/AuditDetailsPage";

/** The requirement's own Status select (the other one, in the requirement list, is the Overall status for every requirement). */
const panelStatus = (page: Page) =>
  page.locator("xpath=//button[@role='combobox' and not(ancestor::aside)]").filter({ hasText: /Not Started|In Progress|Review Completed/ }).first();

/**
 * Review status of requirements, the bulk "Overall status", the requirement panel, the internal report and the timeline.
 * Only an auditor assigned to the audit can change review status (the app disables the controls for the admin), so the
 * status cases run as the external auditor and the admin checks the result.
 */
test.describe("Audit review status, report and timeline @audits @slow", () => {
  test.describe.configure({ timeout: 8 * 60_000 });

  test("AUD-160 the auditor's review status moves the In Progress, Review Completed and Not Started cards @p0", async ({
    externalAudit,
    audits,
    pageAs,
    page,
  }) => {
    const { audit, slug } = externalAudit;
    const before = await audits.overviewStats(audit.id);
    const auditorPage = await pageAs("external_auditor");
    await new AuditDetailsPage(auditorPage).open(slug, audit.id);

    // The first requirement is already open. Its Status control: Not Started -> In Progress -> Review Completed.
    const status = panelStatus(auditorPage);
    await status.click();
    await auditorPage.getByRole("option", { name: "In Progress", exact: true }).click();
    await expect.poll(async () => (await audits.overviewStats(audit.id)).requirements.in_progress, { timeout: 30_000 }).toBe(before.requirements.in_progress + 1);

    await status.click();
    await auditorPage.getByRole("option", { name: "Review Completed", exact: true }).click();
    await expect.poll(async () => (await audits.overviewStats(audit.id)).requirements.review_completed, { timeout: 30_000 }).toBe(before.requirements.review_completed + 1);
    const after = await audits.overviewStats(audit.id);
    expect.soft(after.requirements.in_progress, "back to the starting In Progress").toBe(before.requirements.in_progress);
    expect.soft(after.requirements.not_started, "one fewer not started").toBe(before.requirements.not_started - 1);

    // The admin's cards agree.
    const admin = await new AuditDetailsPage(page).open(slug, audit.id);
    await admin.expectCard("Review Completed", after.requirements.review_completed, "admin Review Completed card");
    await admin.expectCard("Not Started", after.requirements.not_started, "admin Not Started card");
  });

  test("AUD-161 a requirement with a completed review cannot get a new finding @p1 @negative", async ({ externalAudit, pageAs }) => {
    const { audit, slug } = externalAudit;
    const auditorPage = await pageAs("external_auditor");
    await new AuditDetailsPage(auditorPage).open(slug, audit.id);
    await auditorPage.getByRole("tab", { name: /^Findings/ }).click();
    await expect(auditorPage.getByRole("button", { name: "Create Finding" }).first(), "enabled while the review is open").toBeEnabled({ timeout: 20_000 });
    const status = panelStatus(auditorPage);
    await status.click();
    await auditorPage.getByRole("option", { name: "Review Completed", exact: true }).click();
    await expect(auditorPage.getByRole("button", { name: "Create Finding" }).first()).toBeDisabled({ timeout: 20_000 });
  });

  test("AUD-162 the admin cannot change review status of an external audit @p1 @negative", async ({ externalAudit, page }) => {
    const { audit, slug } = externalAudit;
    await new AuditDetailsPage(page).open(slug, audit.id);
    const status = panelStatus(page);
    await expect(status, "only assigned auditors may change it").toBeDisabled();
    await page.getByRole("tab", { name: /^Findings/ }).click();
    await expect(page.getByRole("button", { name: "Create Finding" }).first(), "nor raise a finding").toBeDisabled();
  });

  test("AUD-163 Overall status completes the open requirements for the auditor, then resets them @p1", async ({ externalAudit, audits, pageAs }) => {
    const { audit, slug } = externalAudit;
    const auditorPage = await pageAs("external_auditor");
    await new AuditDetailsPage(auditorPage).open(slug, audit.id);
    const overall = auditorPage.locator("aside").getByRole("combobox").first();

    // Review Completed -> confirm. It applies to the requirements of the groups that are open (the first group is).
    await overall.click();
    await auditorPage.getByRole("option", { name: "Review Completed", exact: true }).click();
    await auditorPage.getByRole("alertdialog").getByRole("button", { name: "Confirm" }).click();
    await expect.poll(async () => (await audits.overviewStats(audit.id)).requirements.review_completed, { timeout: 45_000 }).toBeGreaterThan(0);

    // Not Started -> confirm: everything is reset.
    await overall.click();
    await auditorPage.getByRole("option", { name: "Not Started", exact: true }).click();
    await auditorPage.getByRole("alertdialog").getByRole("button", { name: "Confirm" }).click();
    await expect.poll(async () => (await audits.overviewStats(audit.id)).requirements.review_completed, { timeout: 45_000 }).toBe(0);
  });

  test("AUD-164 the internal report opens and exports PDF and Excel (CSV) @p1", async ({ externalAudit, page }) => {
    const { audit, slug } = externalAudit;
    await page.goto(`/audits/active-audits/${encodeURIComponent(slug)}/report?audit_id=${audit.id}`);
    await expect(page.getByRole("heading").first()).toBeVisible({ timeout: 45_000 });
    for (const [item, ext] of [["Download PDF", /\.pdf$/i], ["Download Excel (CSV)", /\.csv$/i]] as const) {
      await page.getByRole("button", { name: "Export" }).click();
      const downloading = page.waitForEvent("download", { timeout: 60_000 });
      await page.getByRole("menuitem", { name: item }).click();
      const download = await downloading;
      expect.soft(download.suggestedFilename(), item).toMatch(ext);
      expect.soft(fs.statSync((await download.path())!).size, `${item} is not empty`).toBeGreaterThan(0);
    }
  });

  test("AUD-165 the Overview tab shows the audit in the timeline @p1", async ({ externalAudit, page }) => {
    await page.goto("/audits/audit-overview");
    await expect(page.getByText(externalAudit.audit.audit_title).first()).toBeVisible({ timeout: 45_000 });
  });

  // The same review-status flows for an assigned INTERNAL auditor (the admin is the auditor of an internal audit).
  test("AUD-166 an assigned internal auditor's review status moves the cards @p0", async ({ makeInternalAudit, audits, framework, page }) => {
    const audit = await makeInternalAudit();
    const slug = framework.slug ?? "";
    const before = await audits.overviewStats(audit.id);
    const view = await new AuditDetailsPage(page).open(slug, audit.id);
    const status = panelStatus(page);
    await expect(status, "the assigned auditor may change it").toBeEnabled();
    await status.click();
    await page.getByRole("option", { name: "In Progress", exact: true }).click();
    await expect.poll(async () => (await audits.overviewStats(audit.id)).requirements.in_progress, { timeout: 30_000 }).toBe(before.requirements.in_progress + 1);
    await status.click();
    await page.getByRole("option", { name: "Review Completed", exact: true }).click();
    await expect.poll(async () => (await audits.overviewStats(audit.id)).requirements.review_completed, { timeout: 30_000 }).toBe(before.requirements.review_completed + 1);
    const after = await audits.overviewStats(audit.id);
    await view.open(slug, audit.id);
    await view.expectCard("Review Completed", after.requirements.review_completed, "Review Completed card");
    await view.expectCard("Not Started", after.requirements.not_started, "Not Started card");
  });

  test("AUD-167 a completed review blocks new findings, and Overall status completes and resets @p1", async ({ makeInternalAudit, audits, framework, page }) => {
    const audit = await makeInternalAudit();
    const slug = framework.slug ?? "";
    await new AuditDetailsPage(page).open(slug, audit.id);
    await page.getByRole("tab", { name: /^Findings/ }).click();
    await expect(page.getByRole("button", { name: "Create Finding" }).first(), "enabled while the review is open").toBeEnabled({ timeout: 20_000 });
    const status = panelStatus(page);
    await status.click();
    await page.getByRole("option", { name: "Review Completed", exact: true }).click();
    await expect(page.getByRole("button", { name: "Create Finding" }).first(), "blocked once the review is completed").toBeDisabled({ timeout: 20_000 });

    // Overall status: Review Completed completes the open requirements; Not Started resets them all.
    const overall = page.locator("aside").getByRole("combobox").first();
    await overall.click();
    await page.getByRole("option", { name: "Review Completed", exact: true }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Confirm" }).click();
    await expect.poll(async () => (await audits.overviewStats(audit.id)).requirements.review_completed, { timeout: 45_000 }).toBeGreaterThan(0);
    await overall.click();
    await page.getByRole("option", { name: "Not Started", exact: true }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Confirm" }).click();
    await expect.poll(async () => (await audits.overviewStats(audit.id)).requirements.review_completed, { timeout: 45_000 }).toBe(0);
  });
});
