import { expect, test } from "../../src/fixtures/audits";
import { isoDay } from "../../src/audits/AuditApi";

/**
 * Create-audit rules (AuditController::create). The create form is a 3-step wizard with a date-range picker,
 * so the rules are checked on the API; the on-screen flows are in audits-list.spec.ts. Nothing here sends mail:
 * the external cases are all rejected before an auditor is invited.
 */
test.describe("Audit create rules @audits", () => {
  test("AUD-010 a valid internal audit is created as pending and listed @p0 @smoke", async ({ audits, makeInternalAudit }) => {
    const audit = await makeInternalAudit();
    expect(audit.status, "a new audit is pending").toBe("pending");
    expect(audit.audit_type).toBe("internal");
    expect((await audits.list()).map((a) => a.id)).toContain(audit.id);
  });

  test("AUD-011 an empty request is rejected with the required fields @p0 @negative", async ({ audits }) => {
    const res = await audits.create({});
    expect(res.status).toBe(422);
    const fields = Object.keys(res.body?.errors ?? {});
    for (const field of ["audit_type", "audit_title", "framework_id", "start_date", "end_date", "poc_id", "auditors"]) {
      expect.soft(fields, `${field} is required`).toContain(field);
    }
  });

  test("AUD-012 an end date before the start date is rejected @p0 @negative", async ({ audits, me, framework }) => {
    const res = await audits.create(audits.internalPayload(framework.id, me.id, { start_date: isoDay(60), end_date: isoDay(30) }));
    expect(res.status).toBe(422);
    expect(res.message).toBe("End date must be on or after start date");
  });

  test("AUD-013 a title of 256 characters is rejected @p2 @negative", async ({ audits, me, framework }) => {
    const res = await audits.create(audits.internalPayload(framework.id, me.id, { audit_title: "e".repeat(256) }));
    expect(res.status).toBe(422);
    expect(Object.keys(res.body?.errors ?? {})).toContain("audit_title");
  });

  test("AUD-014 an audit with no auditor is rejected @p0 @negative", async ({ audits, me, framework }) => {
    const res = await audits.create(audits.internalPayload(framework.id, me.id, { auditors: [] }));
    expect(res.status).toBe(422);
    expect(res.message).toBe("At least one auditor is required");
  });

  test("AUD-015 a second internal audit for the same framework is rejected @p0 @negative", async ({ audits, me, framework, makeInternalAudit }) => {
    await makeInternalAudit();
    const res = await audits.create(audits.internalPayload(framework.id, me.id));
    expect(res.status).toBe(422);
    expect(res.message).toBe("An internal audit already exists for this framework.");
  });

  test("AUD-020 an external audit needs an internal audit first @p0 @negative", async ({ audits, me, framework }) => {
    const res = await audits.create(audits.externalPayload(framework.id, me.id));
    expect(res.status).toBe(422);
    expect(res.message).toBe("An internal audit must be created for this framework before creating an external audit.");
  });

  test("AUD-022 an external audit needs the auditor organization, name and email @p0 @negative", async ({ audits, me, framework }) => {
    const res = await audits.create(audits.externalPayload(framework.id, me.id, { auditor_organization: null, auditors: [{}] }));
    expect(res.status).toBe(422);
    const fields = Object.keys(res.body?.errors ?? {});
    expect.soft(fields, "organization").toContain("auditor_organization");
    expect.soft(fields, "auditor name").toContain("auditors.0.name");
    expect.soft(fields, "auditor email").toContain("auditors.0.email");
  });

  test("AUD-023 an invalid auditor email is rejected @p1 @negative", async ({ audits, me, framework }) => {
    const res = await audits.create(audits.externalPayload(framework.id, me.id, { auditors: [{ name: "E2E Auditor", email: "not-an-email" }] }));
    expect(res.status).toBe(422);
    expect(res.message).toBe("Invalid email format");
  });

  test("AUD-024 an external access end before its start is rejected @p1 @negative", async ({ audits, me, framework, makeInternalAudit }) => {
    await makeInternalAudit();
    const res = await audits.create(audits.externalPayload(framework.id, me.id, { access_start_date: isoDay(50), access_end_date: isoDay(40) }));
    expect(res.status).toBe(422);
    expect(res.message).toBe("Access end date must be on or after access start date");
  });

  test("AUD-025 an external access window over 90 days is rejected @p0 @negative", async ({ audits, me, framework, makeInternalAudit }) => {
    await makeInternalAudit();
    const res = await audits.create(audits.externalPayload(framework.id, me.id, { access_start_date: isoDay(30), access_end_date: isoDay(30 + 91) }));
    expect(res.status).toBe(422);
    expect(res.message).toBe("External auditor access cannot exceed 90 days.");
  });

  test("AUD-033 an audit can be deleted @p0", async ({ audits, makeInternalAudit }) => {
    const audit = await makeInternalAudit();
    const res = await audits.remove(audit.id);
    expect(res.ok, `DELETE /audits/${audit.id} -> ${res.status} ${res.message ?? ""}`).toBe(true);
    expect((await audits.list()).map((a) => a.id)).not.toContain(audit.id);
  });
});
