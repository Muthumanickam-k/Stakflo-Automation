import { expect, test } from "../../src/fixtures/audits";

/** The Active Audits screen. Audits are created through the API (the create wizard is covered by the rules spec). */
test.describe("Active Audits list @audits", () => {
  test("AUD-001 the Active Audits tab opens with the search box @p0 @smoke", async ({ activeAudits, page }) => {
    await activeAudits.open();
    await expect(page.getByRole("tab", { name: "Active Audits" })).toHaveAttribute("aria-selected", "true");
  });

  test("AUD-003 a new audit shows as a card with its type, title and Pending status @p0", async ({ activeAudits, makeInternalAudit, page }) => {
    const audit = await makeInternalAudit();
    await activeAudits.open();
    const card = activeAudits.card(audit.audit_title);
    await expect(card).toBeVisible();
    await expect.soft(card, "audit type badge").toContainText(/internal/i);
    await expect.soft(card, "status").toContainText(/pending/i);
    expect(page.url()).toContain("/audits/active-audits");
  });

  test("AUD-002 search by title finds the audit and an unknown title shows the empty state @p1", async ({ activeAudits, makeInternalAudit }) => {
    const audit = await makeInternalAudit();
    await activeAudits.open();
    await activeAudits.searchFor(audit.audit_title);
    await expect(activeAudits.card(audit.audit_title)).toBeVisible();

    await activeAudits.searchFor("zz-no-such-audit-title");
    await expect(activeAudits.empty).toBeVisible();
    await expect(activeAudits.card(audit.audit_title)).toHaveCount(0);

    await activeAudits.searchFor("");
    await expect(activeAudits.card(audit.audit_title)).toBeVisible();
  });

  test("AUD-033b delete an audit from its actions menu @p0", async ({ activeAudits, audits, makeInternalAudit }) => {
    const audit = await makeInternalAudit();
    await activeAudits.open();
    await activeAudits.deleteAudit(audit.audit_title);
    await expect(activeAudits.card(audit.audit_title)).toHaveCount(0);
    expect((await audits.list()).map((a) => a.id), "removed from the API").not.toContain(audit.id);
  });

  test("AUD-034 cancelling the delete dialog keeps the audit @p2", async ({ activeAudits, makeInternalAudit, page }) => {
    const audit = await makeInternalAudit();
    await activeAudits.open();
    await activeAudits.card(audit.audit_title).getByRole("button", { name: "Audit actions" }).click();
    await page.getByRole("menuitem", { name: "Delete Audit" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
    await expect(activeAudits.card(audit.audit_title)).toBeVisible();
  });
});
