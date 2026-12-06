import { expect, test } from "../../src/fixtures/tprm";
import { mailboxConfigured } from "../../src/mail/mailbox";
import { answerFirstOption, evidenceFile } from "../../src/tprm/helpers";
import { registerVendor, signInVendor } from "../../src/tprm/registeredVendor";
import { pickAnswer } from "../../src/tprm/VendorApi";

/** One vendor must never see or change another vendor's assessment or evidence. */
test.describe("TPRM vendor isolation @tprm @security @sendsmail", () => {
  test.skip(!mailboxConfigured(), "needs the test mailbox to register a second vendor");

  test("TPRM-ISO-001 a vendor cannot read or change another vendor's assessment @p0 @negative", async ({ anchorAssessment, vendorPortal, vendorAdmin, anonApi, cleanup }) => {
    test.setTimeout(8 * 60_000);
    const { assessmentId, questions } = anchorAssessment;
    const q = questions[0];
    const bank = q.vendor_assessment_question_bank_id;

    await answerFirstOption(vendorPortal, assessmentId, q);
    const upload = await vendorPortal.uploadEvidence(assessmentId, bank, evidenceFile());
    expect(upload.ok, `owner upload: ${upload.status} ${upload.message}`).toBe(true);
    const [doc] = await vendorPortal.evidenceDocs(assessmentId, bank);

    const other = await registerVendor(vendorAdmin, anonApi, cleanup, "other");
    const { api } = await signInVendor(other.email, other.password, cleanup);

    const attempts: [string, () => Promise<{ status: number; body: unknown }>][] = [
      ["read questions", () => api.get(`/vendor/assessment/${assessmentId}/questions`)],
      ["list evidence", () => api.get(`/vendor/assessment/get-assessment-docs/${assessmentId}/${bank}`)],
      ["download evidence", () => api.get(`/vendor/assessment/assessment-docs/${doc.id}/document`)],
      ["answer", () => api.post("/vendor/assessment/questions/store", { vendor_assessment_id: assessmentId, vendor_assessment_question_bank_id: bank, answer: JSON.stringify(pickAnswer(q.question).answer) })],
      ["upload evidence", () => api.post(`/vendor/assessment/store-assessment-docs/${assessmentId}/${bank}`, undefined, { multipart: { title: "x", file: evidenceFile() } })],
      ["delete evidence", () => api.delete(`/vendor/assessment/assessment-docs/${doc.id}/delete`)],
      ["submit", () => api.post(`/vendor/assessment/${assessmentId}/complete`, {})],
      ["admin vendor list", () => api.get("/vendor/list")],
      ["admin reset answers", () => api.post(`/vendor/assessment/${assessmentId}/reset-answers`, {})],
    ];

    for (const [name, call] of attempts) {
      await test.step(name, async () => {
        const res = await call();
        const leaked = JSON.stringify(res.body).includes(q.question.question) || JSON.stringify(res.body).includes(doc.id);
        // A 200 with an empty list leaks nothing; any data or any accepted write is a failure.
        if (res.status === 200 && /^(read|list)/.test(name)) expect.soft(leaked, `${name}: another vendor's data returned`).toBe(false);
        else expect.soft([401, 403, 404, 422], `${name} -> ${res.status}`).toContain(res.status);
      });
    }

    await test.step("the owner's evidence is untouched", async () => {
      const ids = (await vendorPortal.evidenceDocs(assessmentId, bank)).map((d) => d.id);
      expect(ids).toEqual([doc.id]);
    });
  });
});
