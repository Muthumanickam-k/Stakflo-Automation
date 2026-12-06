import { expect, test } from "../../src/fixtures/audits";
import { AuditDetailsPage, AuditRequirementPanel } from "../../src/pages/audits/AuditDetailsPage";
import { isoDay } from "../../src/audits/AuditApi";
import { uniqueName } from "../../src/utils/data";

/** The overview cards of an audit, in the admin portal and the external auditor portal, against /overview-stats. */
type Stats = Awaited<ReturnType<import("../../src/audits/AuditApi").AuditApi["overviewStats"]>>;
const CARDS: [string, (s: Stats) => number][] = [
  ["Total Requirements", (s) => s.requirements.total],
  ["In Progress", (s) => s.requirements.in_progress],
  ["Not Started", (s) => s.requirements.not_started],
  ["Review Completed", (s) => s.requirements.review_completed],
  ["Evidence", (s) => s.evidence.total],
  ["Risk Registers", (s) => s.risk_registers.total],
  ["Finding", (s) => s.findings.finding],
  ["Observation", (s) => s.findings.observation],
];

test.describe("Audit overview cards @audits @slow", () => {
  test.describe.configure({ timeout: 8 * 60_000 });

  test("AUD-140 every card shows the same count to the admin, the auditor and the API @p0", async ({
    externalAudit,
    audits,
    pageAs,
    page,
  }) => {
    const { audit, slug } = externalAudit;
    const auditorPage = await pageAs("external_auditor");

    const expectCards = async (label: string) => {
      const stats = await audits.overviewStats(audit.id);
      const admin = await new AuditDetailsPage(page).open(slug, audit.id);
      const auditor = await new AuditDetailsPage(auditorPage).open(slug, audit.id);
      for (const [card, pick] of CARDS) {
        await admin.expectCard(card, pick(stats), `${label}: admin "${card}"`);
        await auditor.expectCard(card, pick(stats), `${label}: auditor "${card}"`);
      }
      return stats;
    };

    // A fresh audit: nothing started, no findings.
    const start = await expectCards("fresh audit");
    expect(start.requirements.in_progress + start.requirements.review_completed, "nothing started yet").toBe(0);
    expect(start.requirements.not_started).toBe(start.requirements.total);

  });

  // Findings can only be raised by an assigned auditor: on an internal audit that is the admin, so the API can do it.
  test("AUD-141 a finding, an observation and a CAPA move the cards on screen @p0", async ({ makeInternalAudit, audits, framework, page, api }) => {
    const audit = await makeInternalAudit();
    const slug = framework.slug ?? "";
    const view = await new AuditDetailsPage(page).open(slug, audit.id);
    const start = await audits.overviewStats(audit.id);
    const { clauseId } = await new AuditRequirementPanel(page).selectRequirementWhere(audit.id, () => true);
    for (const subcategory of ["finding", "observation", "capa"]) {
      const res = await api.post("/tasks/create", {
        name: uniqueName(subcategory),
        description: `E2E ${subcategory}`,
        priority: "P3",
        estimated_effort: "low",
        due_date: isoDay(7),
        audit_id: audit.id,
        clause_id: clauseId,
        category: "audit",
        subcategory,
      });
      expect(res.ok, `create ${subcategory} -> ${res.status} ${res.message ?? ""}`).toBe(true);
    }
    const after = await audits.overviewStats(audit.id);
    expect.soft(after.findings.finding, "one more finding").toBe(start.findings.finding + 1);
    expect.soft(after.findings.observation, "one more observation").toBe(start.findings.observation + 1);
    expect.soft(after.capa.open, "one open CAPA").toBe(start.capa.open + 1);
    await view.open(slug, audit.id);
    await view.expectCard("Finding", after.findings.finding, "Finding card");
    await view.expectCard("Observation", after.findings.observation, "Observation card");
  });
});
