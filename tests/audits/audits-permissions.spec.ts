import { expect, test } from "../../src/fixtures/audits";
import { hasUser } from "../../src/config/users";

/** What the external auditor must not do, and the audit log. */
test.describe("Audit permissions and audit log @audits", () => {
  test("AUD-170 the external auditor has no Create Audit button and no audit actions menu @p0", async ({ externalAudit, pageAs }) => {
    const auditorPage = await pageAs("external_auditor");
    await auditorPage.goto("/audits/active-audits");
    await expect(auditorPage.getByRole("heading", { name: externalAudit.audit.audit_title })).toBeVisible({ timeout: 45_000 });
    await expect(auditorPage.getByRole("button", { name: "Create Audit" }), "no Create Audit").toHaveCount(0);
    await expect(auditorPage.getByRole("button", { name: "Audit actions" }), "no edit or delete menu").toHaveCount(0);
  });

  test("AUD-171 the external auditor cannot create, edit or delete an audit through the API @p0 @negative", async ({
    externalAudit,
    audits,
    me,
    framework,
    apiAs,
  }) => {
    const auditorApi = await apiAs("external_auditor");
    const create = await auditorApi.post("/audits/create", audits.internalPayload(framework.id, me.id));
    expect.soft([401, 403], `create -> ${create.status}`).toContain(create.status);
    const edit = await auditorApi.post(`/audits/${externalAudit.audit.id}/update`, { audit_title: "hijacked" });
    expect.soft([401, 403], `update -> ${edit.status}`).toContain(edit.status);
    const del = await auditorApi.delete(`/audits/${externalAudit.audit.id}`);
    expect.soft([401, 403], `delete -> ${del.status}`).toContain(del.status);
    expect((await audits.list()).find((a) => a.id === externalAudit.audit.id)?.audit_title, "the audit is untouched").toBe(externalAudit.audit.audit_title);
  });

  test("AUD-172 the external auditor sees only audits they are invited to @p0", async ({ audits, externalAudit, pageAs }) => {
    // The fixture made an internal audit first (needed for the external one): the auditor is not on it.
    const internal = (await audits.list()).find((a) => a.audit_type === "internal" && a.id !== externalAudit.audit.id);
    const auditorPage = await pageAs("external_auditor");
    await auditorPage.goto("/audits/active-audits");
    await expect(auditorPage.getByRole("heading", { name: externalAudit.audit.audit_title })).toBeVisible({ timeout: 45_000 });
    if (internal) await expect(auditorPage.getByRole("heading", { name: internal.audit_title }), "an internal audit is not shown to the auditor").toHaveCount(0);
  });

  test("AUD-173 creating and deleting an audit is recorded in the audit log @p1", async ({ page, audits, makeInternalAudit, api }) => {
    const audit = await makeInternalAudit();
    await audits.remove(audit.id);
    // The log's API carries the audit's title; the Audit Log screen lists the actions (title is in each row's details).
    const res = await api.get("/audit-logs", { params: { limit: 50 } });
    expect(res.ok, `audit-logs -> ${res.status}`).toBe(true);
    expect.soft(JSON.stringify(res.body), "the audit's title is in the log").toContain(audit.audit_title);

    await page.goto("/settings/audit-logs");
    const rows = page.getByRole("row").filter({ hasText: "Audits" });
    await expect(rows.filter({ hasText: "Create" }).first(), "a Create row for Audits").toBeVisible({ timeout: 45_000 });
    await expect(rows.filter({ hasText: "Delete" }).first(), "a Delete row for Audits").toBeVisible();
  });

  test("AUD-175 the auditor's refused attempts are recorded as Denied in the audit log @p1", async ({ externalAudit, audits, me, framework, apiAs, page }) => {
    const auditorApi = await apiAs("external_auditor");
    const create = await auditorApi.post("/audits/create", audits.internalPayload(framework.id, me.id));
    expect([401, 403], `create -> ${create.status}`).toContain(create.status);
    expect(externalAudit.audit.id).toBeTruthy();
    await page.goto("/settings/audit-logs");
    await expect(page.getByRole("row").filter({ hasText: "Denied" }).filter({ hasText: "Audits" }).first()).toBeVisible({ timeout: 45_000 });
  });

  test("AUD-174 a role without audit permissions cannot open Audits @p1 @negative", async ({ pageAs }) => {
    test.skip(!hasUser("viewer"), "no viewer account is configured");
    const viewerPage = await pageAs("viewer");
    await viewerPage.goto("/audits/active-audits");
    await expect(viewerPage.getByRole("button", { name: "Create Audit" })).toHaveCount(0);
  });
});
