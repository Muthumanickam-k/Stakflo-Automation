import { expect, test } from "../../src/fixtures/audits";
import { env } from "../../src/config/env";
import { getUser } from "../../src/config/users";
import { AuditDetailsPage, AuditRequirementPanel } from "../../src/pages/audits/AuditDetailsPage";
import { CreateAuditWizard } from "../../src/pages/audits/CreateAuditWizard";
import { prepareContext } from "../../src/auth/sessions";
import { canRegisterAuditors, newAuditorEmail, registerAndSignIn } from "../../src/audits/secondAuditor";
import { isoDay } from "../../src/audits/AuditApi";
import { uniqueName } from "../../src/utils/data";

/**
 * Scope and auditor assignment on an external audit: in-scope and out-of-scope items, two auditors, each with their own
 * control categories, then each auditor signs in and sees only the categories assigned to them.
 */
test.describe("External audit scope and auditor categories @audits @slow", () => {
  test.describe.configure({ timeout: 10 * 60_000 });

  test("AUD-130 two auditors with different categories each see only their own @p0", async ({
    page,
    browser,
    audits,
    me,
    framework,
    makeInternalAudit,
    activeAudits,
    cleanup,
    pageAs,
  }) => {
    test.skip(!canRegisterAuditors(), "needs the test mailbox (TEST_MAIL_*) to register the second auditor");
    const categories = (await audits.controlCategories(framework.id)).map((c) => c.category);
    test.skip(categories.length < 2, "the framework has fewer than two control categories to assign");
    const [catOne, catTwo] = categories;
    const first = getUser("external_auditor");
    const secondEmail = newAuditorEmail(uniqueName("auditor2"), cleanup);
    const title = uniqueName("audit-scope");

    // The external audit follows an internal one, which starts today like the external one.
    await makeInternalAudit({ start_date: isoDay(0), end_date: isoDay(30) });

    // Delete the audit by title however far the test gets (the wizard may create it before an assertion fails).
    cleanup.add(`delete external audit titled ${title}`, async () => {
      const found = (await audits.list()).find((a) => a.audit_title === title);
      if (found) await audits.remove(found.id);
    });

    // 1. Create it on screen: a category moved out of scope, two external auditors, one category each.
    // (This framework has control categories, so scope is chosen in the picker, with everything in scope to start with.)
    const outCategory = categories[2];
    await activeAudits.open();
    const wizard = await new CreateAuditWizard(page).open();
    await wizard.create({
      framework: framework.name,
      type: "external",
      title,
      scope: { outCategories: outCategory ? [outCategory] : [] },
      external: { name: "E2E Auditor One", email: first.email, organization: "E2E Auditors Ltd" },
      externals: [
        { name: "E2E Auditor One", email: first.email, categories: [catOne] },
        { name: "E2E Auditor Two", email: secondEmail, categories: [catTwo] },
      ],
    });
    await expect(activeAudits.card(title)).toBeVisible({ timeout: 30_000 });
    const created = (await audits.list()).find((a) => a.audit_title === title);
    expect(created, "the external audit exists").toBeTruthy();

    // 2. The audit keeps both auditors and their categories (and the out-of-scope category, when there is a third one).
    const detail = JSON.stringify((await audits.get(created!.id)).data);
    for (const text of ["E2E Auditor One", "E2E Auditor Two", catOne, catTwo, ...(outCategory ? [outCategory] : [])]) {
      expect.soft(detail, text).toContain(text);
    }

    // 3. The second auditor was never mailed (creating an audit sends no invite): invite them from the card.
    await activeAudits.card(title).getByRole("button", { name: "Invite E2E Auditor Two" }).click();

    // 4. Admin sees every requirement group of the audit; each auditor only their own.
    const slug = framework.slug ?? "";
    await new AuditDetailsPage(page).open(slug, created!.id);
    const adminGroups = await new AuditRequirementPanel(page).groupTitles();

    const pageOne = await pageAs("external_auditor");
    await new AuditDetailsPage(pageOne).open(slug, created!.id);
    const groupsOne = await new AuditRequirementPanel(pageOne).groupTitles();

    // An isolated session: explicitly empty, or Playwright hands this context the admin's session.
    const contextTwo = await browser.newContext({ baseURL: env.baseUrl, reducedMotion: "reduce", storageState: { cookies: [], origins: [] } });
    await prepareContext(contextTwo);
    const pageTwo = await contextTwo.newPage();
    try {
      await registerAndSignIn(pageTwo, secondEmail);
      await new AuditDetailsPage(pageTwo).open(slug, created!.id);
      const groupsTwo = await new AuditRequirementPanel(pageTwo).groupTitles();

      expect(groupsOne.length, "auditor one sees requirements").toBeGreaterThan(0);
      expect(groupsTwo.length, "auditor two sees requirements").toBeGreaterThan(0);
      expect.soft(groupsOne.filter((g) => groupsTwo.includes(g)), "no group is shared between the two auditors").toEqual([]);
      expect.soft(groupsOne.every((g) => adminGroups.includes(g)) && groupsTwo.every((g) => adminGroups.includes(g)), "auditors see a subset of the admin's groups").toBe(true);
      expect.soft(adminGroups.length, "categories assigned to nobody stay hidden from both auditors").toBeGreaterThanOrEqual(groupsOne.length + groupsTwo.length);
    } finally {
      await contextTwo.close();
    }
  });
});
