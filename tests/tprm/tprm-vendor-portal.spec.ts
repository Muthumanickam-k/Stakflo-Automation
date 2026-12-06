import { getUser } from "../../src/config/users";
import { freshLogin } from "../../src/fixtures/contexts";
import { expect, test } from "../../src/fixtures/tprm";
import { LoginPage } from "../../src/pages";
import { VendorAssessmentListPage, VendorProfilePage } from "../../src/pages/tprm/VendorPortalPages";
import { answerAll, evidenceFile } from "../../src/tprm/helpers";
import { TPRM } from "../../src/tprm/tprmData";
import { evidenceRequired, pickAnswer } from "../../src/tprm/VendorApi";
import { uniqueEmail } from "../../src/utils/data";

/**
 * Vendor portal, driven by the long-lived anchor vendor (test-data/tprm/vendors.json -> anchorVendor).
 * The `anchorAssessment` fixture resets the assessment to a clean slate before each test, so runs are
 * repeatable on the same vendor, and holds a cross-worker lock while it runs.
 */

test.describe("TPRM vendor portal @tprm @portal", () => {
  test("TPRM-VP-001 vendor login: valid credentials work, invalid ones are refused @p0 @smoke", async ({ browser, anchor }) => {
    void anchor;
    test.setTimeout(6 * 60_000); // three throttled logins can queue behind other workers
    const vendorUser = getUser("vendor");

    await test.step("wrong password", async () => {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      const login = await new LoginPage(page, "/tprm-login").open();
      await login.login(vendorUser.email, `${vendorUser.password}-wrong`);
      await expect(page.getByText(/invalid|incorrect|credentials/i).first()).toBeVisible();
      await expect(page).toHaveURL(/\/tprm-login/);
      await ctx.close();
    });

    await test.step("unknown email", async () => {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      const login = await new LoginPage(page, "/tprm-login").open();
      await login.submitEmail(uniqueEmail("no-vendor"));
      // The login screen does not reveal whether the address exists.
      await expect(login.password).toBeVisible();
      await ctx.close();
    });

    await test.step("valid credentials (first login also confirms the profile once)", async () => {
      const session = await freshLogin(browser, "vendor");
      await expect(session.page).toHaveURL(/\/tprm-(profile|assessment-list|assessment-questions|select-provider)/);
      await new VendorProfilePage(session.page).confirmIfNeeded();
      await session.close();
    });
  });

  test("TPRM-VP-002 vendor completes the assessment; admin rejects one answer, vendor fixes it, admin approves @p0 @sendsmail", async ({
    anchorAssessment,
    vendorAdmin,
    vendorSession,
  }) => {
    // Sends real emails: org admins on each submit (2 per run) and the vendor's rejection notice.
    // On by default; set TPRM_ALLOW_EMAILS=false to skip this test.
    test.skip(process.env.TPRM_ALLOW_EMAILS === "false", "TPRM_ALLOW_EMAILS=false: skipping the full lifecycle because it sends emails.");
    test.setTimeout(240_000);

    const { assessmentId, questions, anchor } = anchorAssessment;
    const { page, portal, questions: qp } = vendorSession;
    const [rejected, ...rest] = questions;
    const rejectedRow = async () =>
      (await vendorAdmin.questions(assessmentId)).find((q) => q.vendor_assessment_question_bank_id === rejected.vendor_assessment_question_bank_id)!;

    await test.step("skip AI pre-fill if offered, open the questions", () => qp.enter());

    await test.step("answer the first question in the UI", () => qp.answer(rejected.question.question, pickAnswer(rejected.question).key));

    await test.step("answer the remaining questions (API, same session)", async () => {
      await answerAll(portal, assessmentId, rest);
      await page.reload();
    });

    await test.step("submit in the UI", async () => {
      expect((await qp.submit()).status(), "submit").toBe(200);
      const a = (await vendorAdmin.assessments(anchor.vendor.id)).find((x) => x.id === assessmentId)!;
      expect(["submitted", "inreview"]).toContain(a.status);
    });

    await test.step("review rules: reject without reason / invalid status -> 422", async () => {
      const row = await rejectedRow();
      expect.soft((await vendorAdmin.review(row.id, "rejected")).status).toBe(422);
      const invalid = await vendorAdmin.api.post(`/vendor/assessment/questions/${row.id}/review`, { status: "maybe" });
      expect.soft(invalid.status).toBe(422);
    });

    await test.step("admin rejects one answer with a reason", async () => {
      const res = await vendorAdmin.review((await rejectedRow()).id, "rejected", TPRM.rejectionReason);
      expect(res.status, res.message).toBe(200);
    });

    await test.step("admin sends the rejection notice -> vendor is emailed", async () => {
      // The app only allows the notice once every question has been reviewed.
      for (const row of (await vendorAdmin.questions(assessmentId)).filter((q) => q.review_status === "pending")) {
        const approved = await vendorAdmin.review(row.id, "approved");
        expect.soft(approved.status, `approve "${row.question.question}": ${approved.message ?? ""}`).toBe(200);
      }
      const notice = await vendorAdmin.sendRejectionNotice(assessmentId);
      test.info().annotations.push({ type: "rejection-notice", description: `${notice.status} ${notice.message ?? ""}` });
      expect.soft(notice.status, `rejection notice: ${notice.message ?? ""}`).toBe(200);
    });

    await test.step("vendor sees the rejection reason and re-answers in the UI", async () => {
      await qp.openAssessment(assessmentId);
      await qp.expectRejectionReason(rejected.question.question, TPRM.rejectionReason);
      const current = pickAnswer(rejected.question).key;
      const other = Object.keys(rejected.question.weightage ?? {}).find((o) => o !== current && !evidenceRequired(rejected.question, o)) ?? current;
      await qp.answer(rejected.question.question, other);
    });

    await test.step("vendor resubmits", async () => {
      expect((await qp.submit()).status(), "resubmit").toBe(200);
    });

    await test.step("admin approves every remaining answer one by one -> assessment completed", async () => {
      // Per-question approval, not bulk-approve: bulk-approve emails the vendor that the assessment is approved.
      for (const row of (await vendorAdmin.questions(assessmentId)).filter((q) => q.review_status !== "approved")) {
        const res = await vendorAdmin.review(row.id, "approved");
        expect.soft(res.status, `approve "${row.question.question}": ${res.message ?? ""}`).toBe(200);
      }
      const a = (await vendorAdmin.assessments(anchor.vendor.id)).find((x) => x.id === assessmentId)!;
      expect(a.status).toBe("completed");
    });

    await test.step("review rules after approval: approving again is refused, vendor cannot edit", async () => {
      const row = await rejectedRow();
      const again = await vendorAdmin.review(row.id, "approved");
      expect.soft(again.status).toBe(422);
      expect.soft(again.message).toBe("This question is already approved and cannot be changed.");
      const edit = await portal.answer(assessmentId, row.vendor_assessment_question_bank_id, pickAnswer(row.question).answer);
      expect.soft(edit.status, `edit approved answer -> ${edit.status} ${edit.message ?? ""}`).toBeGreaterThanOrEqual(400);
    });

    await test.step("vendor list shows the assessment as completed", async () => {
      const list = await new VendorAssessmentListPage(page).open();
      await expect(list.rowWithStatus(/completed/i)).toBeVisible();
    });
  });

  test("TPRM-VP-003 submission rules are enforced @p0 @negative", async ({ anchorAssessment, vendorPortal }) => {
    const { assessmentId, questions } = anchorAssessment;

    await test.step("submit with nothing answered -> 422", async () => {
      const res = await vendorPortal.complete(assessmentId);
      expect.soft(res.status).toBe(422);
      expect.soft(res.message).toBe("Please answer all questions before submitting the assessment.");
    });

    const needsEvidence = questions.find((q) => Object.keys(q.question.weightage ?? {}).some((o) => evidenceRequired(q.question, o)));
    test.skip(!needsEvidence, "no question in this assessment requires evidence");

    await test.step("answer that requires evidence, submit without it -> 422", async () => {
      await answerAll(vendorPortal, assessmentId, questions.filter((q) => q !== needsEvidence));
      await answerAll(vendorPortal, assessmentId, [needsEvidence!], { wantEvidence: true });
      const res = await vendorPortal.complete(assessmentId);
      expect.soft(res.status).toBe(422);
      expect.soft(res.message).toBe("Upload required evidence before submitting the assessment.");
    });

    await test.step("evidence upload for the required answer is accepted", async () => {
      // Stops here on purpose: a successful submit emails the organization's reviewers (covered once, in VP-002).
      const up = await vendorPortal.uploadEvidence(assessmentId, needsEvidence!.vendor_assessment_question_bank_id, evidenceFile());
      expect.soft(up.ok, `upload: ${up.status} ${up.message ?? ""}`).toBe(true);
    });
  });

  test("TPRM-VP-004 answer rules @p1 @negative @edge", async ({ anchorAssessment, vendorPortal }) => {
    // Evidence rules (type, size, link, title, answer-first) live in tprm-evidence-validation.api.spec.ts.
    const { assessmentId, questions } = anchorAssessment;
    const q = questions[0];
    const bankId = q.vendor_assessment_question_bank_id;

    await test.step("answer for an assessment that is not the vendor's -> 404", async () => {
      const res = await vendorPortal.answer("00000000-0000-4000-8000-000000000000", bankId, pickAnswer(q.question).answer);
      expect.soft(res.status).toBe(404);
    });

    await test.step("missing answer -> 422", async () => {
      const res = await vendorPortal.api.post("/vendor/assessment/questions/store", { vendor_assessment_id: assessmentId, vendor_assessment_question_bank_id: bankId });
      expect.soft(res.status).toBe(422);
    });
  });

  test("TPRM-VP-006 an option the question does not offer is refused @p1 @negative @suspect", async ({ anchorAssessment, vendorPortal, vendorAdmin }) => {
    // VendorDashboardController::assessmentAnswer keeps only options found in the question's weightage, so an
    // unknown option is silently dropped: the call answers 200 and the question is stored as "Answered" with an
    // empty answer, which counts toward "all questions answered". Expected to fail until it answers 422.
    const { assessmentId, questions, anchor } = anchorAssessment;
    const q = questions[0];

    const res = await vendorPortal.answer(assessmentId, q.vendor_assessment_question_bank_id, { "Definitely not an option": 10 });
    expect.soft(res.status, `unknown option -> HTTP ${res.status} ${res.message ?? ""}`).toBe(422);

    const stored = (await vendorAdmin.questions(assessmentId)).find((x) => x.id === q.id)!;
    expect.soft(stored.status, "the question must not be recorded as answered").not.toBe("Answered");
    expect(anchor.vendor.id).toBeTruthy();
  });
});
