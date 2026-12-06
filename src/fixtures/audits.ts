import { AuditApi, isoDay, type AuditRow } from "../audits/AuditApi";
import { getUser, hasUser } from "../config/users";
import { ActiveAuditsPage } from "../pages/audits/ActiveAuditsPage";
import { expect, test as base } from "./test";

type AuditFixtures = {
  audits: AuditApi;
  /** The signed-in admin: used as internal POC and internal auditor. */
  me: { id: string; name: string; email: string };
  /** A framework with no audit yet; skips the test when every framework already has one. */
  framework: { id: string; name: string; slug?: string };
  /** An external audit for the configured external auditor (with its internal audit), and the framework slug for URLs. */
  externalAudit: { audit: AuditRow; slug: string };
  /** Creates an internal audit through the API and deletes it after the test. */
  makeInternalAudit: (over?: Record<string, unknown>) => Promise<AuditRow>;
  activeAudits: ActiveAuditsPage;
};

export const test = base.extend<AuditFixtures>({
  role: "admin",

  audits: async ({ api }, use) => use(new AuditApi(api)),
  me: async ({ audits }, use) => use(await audits.me()),

  // One internal and one external audit are allowed per framework. When none is free, every existing audit of the TEST
  // framework is deleted (QA is a testing environment, as the user confirmed): the framework named in AUDIT_FRAMEWORK,
  // else the first active one. Audits of other frameworks are never touched. A deleted audit cannot be restored, so
  // each one is written to the test annotations.
  framework: async ({ audits }, use, testInfo) => {
    let chosen = await audits.freeFramework();
    if (!chosen) {
      const frameworks = await audits.frameworks();
      base.skip(!frameworks.length, "no active framework to audit");
      const wanted = (process.env.AUDIT_FRAMEWORK ?? "").trim().toLowerCase();
      chosen = (wanted && frameworks.find((f) => f.name.toLowerCase().includes(wanted))) || frameworks[0];
      const theirs = (await audits.list()).filter((a) => (a.framework_id ?? a.framework?.id) === chosen!.id);
      for (const old of theirs) {
        const res = await audits.remove(old.id);
        expect(res.ok, `delete existing audit "${old.audit_title}" -> ${res.status} ${res.message ?? ""}`).toBe(true);
        testInfo.annotations.push({
          type: "deleted existing audit",
          description: `"${old.audit_title}" (${old.audit_type}, ${old.status}, framework ${old.framework?.name ?? old.framework_id ?? "?"}, id ${old.id})`,
        });
      }
    }
    await use(chosen);
  },

  makeInternalAudit: async ({ audits, me, framework, cleanup }, use) => {
    await use(async (over = {}) => {
      const audit = await audits.createInternal(framework.id, me.id, over);
      cleanup.add(`delete audit ${audit.id}`, async () => {
        await audits.remove(audit.id);
      });
      return audit;
    });
  },

  // An internal audit plus an external audit that names the configured external auditor, so that account sees it.
  // Creating an audit sends no mail: invites go out from the card's "Invite <name>" button. That account is already registered.
  externalAudit: async ({ audits, me, framework, makeInternalAudit, cleanup }, use) => {
    base.skip(!hasUser("external_auditor"), "no external_auditor account is configured");
    await makeInternalAudit({ start_date: isoDay(0), end_date: isoDay(30) }); // the external audit may not start before the internal one
    const auditor = getUser("external_auditor");
    const audit = await audits.createExternal(framework.id, me.id, { name: "E2E External Auditor", email: auditor.email });
    cleanup.add(`delete external audit ${audit.id}`, async () => {
      await audits.remove(audit.id);
    });
    await use({ audit, slug: framework.slug ?? "" });
  },

  activeAudits: async ({ page }, use) => use(new ActiveAuditsPage(page)),
});

export { expect };
