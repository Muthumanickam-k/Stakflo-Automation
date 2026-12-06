import { expect, test } from "../../src/fixtures/tprm";
import { mailboxConfigured } from "../../src/mail/mailbox";
import { answerAll } from "../../src/tprm/helpers";
import { registerVendor, signInVendor } from "../../src/tprm/registeredVendor";
import { contractDates, TPRM } from "../../src/tprm/tprmData";

/** Admin review on screen, then the next assessment cycle. Uses its own throwaway vendor. */
test.describe("TPRM review and reassignment @tprm @sendsmail", () => {
  test.use({ role: "admin" });
  test.skip(!mailboxConfigured(), "needs the test mailbox");

  test("TPRM-REV-001 admin rejects and approves on screen, completes, then sends the next assessment @p0", async ({ page, vendorAdmin, anonApi, cleanup }) => {
    test.setTimeout(10 * 60_000);
    const v = await registerVendor(vendorAdmin, anonApi, cleanup, "review");
    const { portal } = await signInVendor(v.email, v.password, cleanup);
    const assessment = await vendorAdmin.latestAssessment(v.vendor.id);
    const questions = await vendorAdmin.questions(assessment.id);
    await answerAll(portal, assessment.id, questions);
    const submit = await portal.complete(assessment.id);
    expect(submit.status, `submit: ${submit.message}`).toBe(200);

    const reviewed = async (status: string) => (await vendorAdmin.questions(assessment.id)).filter((q) => q.review_status === status).length;

    await test.step("reject one answer on screen (a reason is required)", async () => {
      await page.goto(`/tprm/inventory/assessment-list/${v.vendor.id}/assessment-view/${assessment.id}`);
      await page.getByRole("button", { name: "Reject", exact: true }).first().click();
      const confirm = page.getByRole("button", { name: "Confirm rejection" });
      await expect(confirm).toBeDisabled();
      await page.locator("#question-rejection-reason").fill(TPRM.rejectionReason);
      await confirm.click();
      await expect.poll(() => reviewed("rejected")).toBe(1);
    });

    await test.step("approve one answer on screen", async () => {
      await page.getByRole("button", { name: "Approve", exact: true }).first().click();
      await expect.poll(() => reviewed("approved")).toBe(1);
    });

    await test.step("a new assessment is refused while this one is open", async () => {
      const res = await vendorAdmin.reassign(v.vendor.id, { data_exposure: "medium", ...contractDates(TPRM.anchorVendor.contract) });
      expect.soft(res.status, res.message).toBe(422);
    });

    await test.step("vendor fixes and resubmits, admin approves everything", async () => {
      const rejected = (await vendorAdmin.questions(assessment.id)).filter((q) => q.review_status === "rejected");
      await answerAll(portal, assessment.id, rejected);
      const again = await portal.complete(assessment.id);
      expect(again.status, `resubmit: ${again.message}`).toBe(200);
      for (const q of (await vendorAdmin.questions(assessment.id)).filter((x) => x.review_status !== "approved")) {
        expect.soft((await vendorAdmin.review(q.id, "approved")).status).toBe(200);
      }
      expect((await vendorAdmin.latestAssessment(v.vendor.id)).status).toBe("completed");
    });

    await test.step("next assessment: a past due date is refused, a valid one is created", async () => {
      const dates = contractDates(TPRM.anchorVendor.contract);
      const past = await vendorAdmin.reassign(v.vendor.id, { data_exposure: "medium", ...dates, assessment_due_date: "2020-01-01" });
      expect.soft(past.status, past.message).toBe(422);
      const next = await vendorAdmin.reassign(v.vendor.id, { data_exposure: "medium", ...dates });
      expect(next.status, next.message).toBe(200);
      expect((await vendorAdmin.assessments(v.vendor.id)).length).toBe(2);
    });
  });
});
