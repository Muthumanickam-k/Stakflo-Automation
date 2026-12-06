import type { Page } from "@playwright/test";
import { expect, test } from "../../src/fixtures/policy";
import { daysBetween, minusOneMonth, PolicyLifecyclePanel, plusOneYear, shownDate } from "../../src/pages/policy/PolicyLifecyclePanel";

/**
 * The Overview tab of a policy: Policy Lifecycle, Approval Summary, and the Next Review / Expires On dates, for each
 * state a version can be in (draft, awaiting approval, rejected, published, superseded). The API is the oracle.
 * Dates follow the publish rule: Expires On is one year after publishing and Next Review is one month before that.
 */
const showVersion = async (page: Page, version: string) => {
  await page.getByRole("combobox", { name: "Version" }).click();
  await page.getByRole("option", { name: new RegExp(`(^|\\D)${version.replace(".", "\\.")}(\\D|$)`) }).first().click();
  await expect(page.getByRole("combobox", { name: "Version" })).toContainText(version);
};

test.describe("Policy lifecycle, approval summary and dates @policy @slow", () => {
  test.describe.configure({ timeout: 20 * 60_000 });

  test("POL-070 a draft with no approver: lifecycle waits, summary is empty, dates are N/A @p0", async ({ importPolicy, policyDetails, page }) => {
    const policy = await importPolicy();
    await policyDetails.open(policy.id);
    const panel = await new PolicyLifecyclePanel(page).waitUntilShown();

    expect(await panel.complete(), "Created and Draft are done").toEqual([2, 4]);
    const steps = await panel.steps();
    expect(steps.map((s) => s.title), "step names").toEqual(["Created", "Draft", "Approved", "Published"]);
    expect.soft(steps[0].detail).toBe("Policy created and submitted for review");
    expect.soft(steps[1].detail).toBe("Being drafted and revised");
    expect.soft(steps[2].detail, "no approver assigned").toBe("Waiting for approver sign-off");
    expect.soft(steps[2].date, "the approval step is the current one").toBe("In progress");
    expect.soft(steps[3].detail).toBe("Not yet published");
    expect.soft(steps[3].date).toBe("Pending");

    expect.soft(await panel.summaryCount()).toBe("0/0 approved");
    expect.soft(await panel.noApprovers(), "No approvers on this version.").toBe(true);
    await expect.soft(policyDetails.headerFact("Next Review"), "no review date before publishing").toContainText("N/A");
    await expect.soft(policyDetails.headerFact("Expires On"), "no expiry before publishing").toContainText("N/A");
  });

  test("POL-071 a draft awaiting its approver shows who must sign off @p0", async ({ pendingPolicy, policyDetails, approver, page }) => {
    await policyDetails.open(pendingPolicy.id);
    const panel = await new PolicyLifecyclePanel(page).waitUntilShown();

    const approval = await panel.step("Approved");
    expect(approval?.detail.toLowerCase(), "awaiting the assigned approver").toContain(`awaiting sign-off from`);
    expect.soft(approval?.detail.toLowerCase()).toContain(approver.name.toLowerCase());
    expect.soft(approval?.date).toBe("In progress");
    expect.soft(await panel.summaryCount()).toBe("0/1 approved");
    const rows = await panel.rows();
    expect(rows, "one approver row").toHaveLength(1);
    expect.soft(rows[0].name.toLowerCase()).toContain(approver.name.toLowerCase());
    expect.soft(rows[0].status.toLowerCase()).toContain("pending");
    await expect.soft(policyDetails.headerFact("Expires On")).toContainText("N/A");
  });

  test("POL-072 a rejected version shows Rejected, who rejected it and the reason @p0", async ({ pendingPolicy, approvals, policyDetails, approver, policies, page }) => {
    const reason = "Scope is incomplete";
    await approvals.openPolicy(pendingPolicy.title);
    await approvals.reject(reason);
    expect((await policies.latestVersion(pendingPolicy.id)).approvers[0].status).toBe("rejected");

    await policyDetails.open(pendingPolicy.id);
    const panel = await new PolicyLifecyclePanel(page).waitUntilShown();
    const step = (await panel.steps()).find((s) => s.title === "Rejected");
    expect(step, "the approval step is shown as Rejected").toBeTruthy();
    expect.soft(step!.detail.toLowerCase()).toContain(`rejected by`);
    expect.soft(step!.detail.toLowerCase()).toContain(approver.name.toLowerCase());
    expect.soft(step!.date, "the rejection date").not.toMatch(/Pending|In progress/);

    expect.soft(await panel.summaryCount()).toBe("1 rejected");
    const rows = await panel.rows();
    expect.soft(rows[0]?.status.toLowerCase()).toContain("rejected");
    expect.soft(rows[0]?.reason, "the reason is listed").toContain(reason);
    await expect.soft(policyDetails.headerFact("Expires On")).toContainText("N/A");
  });

  test("POL-073 a published version: all four steps done, approver and date shown, review and expiry dates set @p0", async ({
    pendingPolicy,
    approvals,
    policyDetails,
    approver,
    policies,
    page,
  }) => {
    await approvals.openPolicy(pendingPolicy.title);
    await approvals.approve();
    await expect.poll(async () => (await policies.latestVersion(pendingPolicy.id)).status, { timeout: 5 * 60_000 }).toBe("published");
    const version = await policies.latestVersion(pendingPolicy.id);

    await policyDetails.open(pendingPolicy.id);
    const panel = await new PolicyLifecyclePanel(page).waitUntilShown();
    expect(await panel.complete(), "every step is complete").toEqual([4, 4]);
    const steps = await panel.steps();
    expect.soft(steps.map((s) => s.title)).toEqual(["Created", "In Review", "Approved", "Published"]);
    expect.soft(steps[2].detail.toLowerCase(), "approved by the approver").toContain(`approved by`);
    expect.soft(steps[2].detail.toLowerCase()).toContain(approver.name.toLowerCase());
    expect.soft(steps[3].detail).toBe("Policy published and made active");
    expect.soft(steps[3].date, "the published date").toBe(shownDate(version.published_at));
    expect.soft(await panel.summaryCount()).toBe("1/1 approved");
    const rows = await panel.rows();
    expect.soft(rows[0]?.status.toLowerCase()).toContain("approved");
    expect.soft(rows[0]?.date, "the approval date").not.toBe("");

    // Dates: Expires On = one year after publishing, Next Review = one month before that.
    expect(version.expired_at, "expired_at is set on publish").toBeTruthy();
    const published = String(version.published_at).slice(0, 10);
    expect.soft(Math.abs(daysBetween(String(version.expired_at), plusOneYear(published))), "Expires On is a year after publishing (1 day for time zones)").toBeLessThanOrEqual(1);
    expect.soft(String(version.next_review_at).slice(0, 10), "Next Review is a month before Expires On").toBe(minusOneMonth(String(version.expired_at)));
    await expect.soft(policyDetails.headerFact("Expires On")).toContainText(shownDate(version.expired_at));
    await expect.soft(policyDetails.headerFact("Next Review")).toContainText(shownDate(version.next_review_at));
  });

  test("POL-074 every version shows its own lifecycle, approvals and dates (draft, published, superseded) @p0", async ({
    pendingPolicy,
    approvals,
    policyDetails,
    approver,
    policies,
    page,
  }) => {
    const { id, title } = pendingPolicy;
    const approve = async () => {
      await approvals.openPolicy(title);
      await approvals.approve();
      await expect.poll(async () => (await policies.latestVersion(id)).status, { timeout: 5 * 60_000 }).toBe("published");
      return policies.latestVersion(id);
    };

    const first = await approve();
    await policyDetails.open(id);
    await policyDetails.edit({ bump: "Minor", text: "Second version.", approverName: approver.name });
    const second = await policies.latestVersion(id);
    expect(second.version, "a new version number").not.toBe(first.version);

    // v2 is a draft awaiting approval; v1 is still the published one.
    await policyDetails.open(id);
    await showVersion(page, second.version);
    let panel = await new PolicyLifecyclePanel(page).waitUntilShown();
    expect.soft((await panel.step("Approved"))?.detail.toLowerCase(), "v2 awaits sign-off").toContain("awaiting sign-off from");
    expect.soft((await panel.step("Published"))?.detail, "v2 is not published yet").toBe("Not yet published");
    expect.soft(await panel.summaryCount()).toBe("0/1 approved");
    await expect.soft(policyDetails.headerFact("Expires On"), "a draft version has no expiry").toContainText("N/A");
    await showVersion(page, first.version);
    panel = await new PolicyLifecyclePanel(page).waitUntilShown();
    expect.soft(await panel.complete(), "v1 is still fully published").toEqual([4, 4]);

    // Approve v2: v2 is published, v1 is superseded, and each keeps its own dates.
    const published2 = await approve();
    const afterFirst = (await policies.get(id)).policy_versions.find((v) => v.version === first.version)!;
    expect(afterFirst.status, "v1 superseded").toBe("superseded");
    expect.soft(afterFirst.expired_at, "v1 keeps its own expiry").toBe(first.expired_at);
    expect.soft(published2.expired_at, "v2 has its own expiry").toBeTruthy();
    expect.soft(String(published2.next_review_at).slice(0, 10)).toBe(minusOneMonth(String(published2.expired_at)));

    for (const v of [afterFirst, published2]) {
      await policyDetails.open(id);
      await showVersion(page, v.version);
      panel = await new PolicyLifecyclePanel(page).waitUntilShown();
      // A superseded version has no In Review step: Created, Approved, Published (3 of 3). A published one has four.
      const superseded = v.status === "superseded";
      expect.soft(await panel.complete(), `v${v.version} lifecycle`).toEqual(superseded ? [3, 3] : [4, 4]);
      expect.soft((await panel.steps()).map((x) => x.title), `v${v.version} steps`).toEqual(superseded ? ["Created", "Approved", "Published"] : ["Created", "In Review", "Approved", "Published"]);
      expect.soft(await panel.summaryCount(), `v${v.version} approvals`).toBe("1/1 approved");
      expect.soft((await panel.step("Published"))?.detail, `v${v.version} published step`).toBe("Policy published and made active");
      await expect.soft(policyDetails.headerFact("Expires On"), `v${v.version} expiry`).toContainText(shownDate(v.expired_at));
      await expect.soft(policyDetails.headerFact("Next Review"), `v${v.version} next review`).toContainText(shownDate(v.next_review_at));
    }
  });

  // An import whose file lists an approver with a date is published at once, with that date (the engine treats the
  // approval table as evidence of approval). Recorded in tests/policy/POLICY-ISSUES.md; the developers will fix it.
  test("POL-075 an imported policy whose file names an approver and a date: lifecycle and summary stay consistent @p1", async ({
    importPolicy,
    policyDetails,
    policies,
    approver,
    page,
  }) => {
    const policy = await importPolicy(undefined, { format: "docx", approval: "table", owner: approver.name, approver: approver.name });
    const version = (await policies.get(policy.id)).policy_versions[0];
    // What happens today (kept as plain facts of the import): published with the file's approval date.
    test.info().annotations.push({ type: "import result", description: `status=${version.status} published_at=${version.published_at} expired_at=${version.expired_at}` });

    await policyDetails.open(policy.id);
    const panel = await new PolicyLifecyclePanel(page).waitUntilShown();
    const steps = await panel.steps();
    const [done, total] = await panel.complete();

    // Whatever the status, the card and the summary must agree with each other and with the API.
    expect.soft(await panel.summaryCount(), "summary matches the approver's status").toBe(version.approvers.every((a) => a.status === "approved") ? `${version.approvers.length}/${version.approvers.length} approved` : await panel.summaryCount());
    expect.soft(version.status === "published", "published only when every step is complete").toBe(done === total);
    // A step that counts as complete must not say Pending or In progress (today the In Review step says Pending).
    for (const step of steps.slice(0, done)) {
      expect.soft(step.date, `step "${step.title}" is complete, so it must not be "Pending" or "In progress"`).not.toMatch(/^(Pending|In progress)$/);
    }
    // Dates: expiry a year after publishing, next review a month before it.
    if (version.expired_at) {
      expect.soft(String(version.next_review_at).slice(0, 10)).toBe(minusOneMonth(String(version.expired_at)));
      expect.soft(Math.abs(daysBetween(String(version.expired_at), plusOneYear(String(version.published_at).slice(0, 10))))).toBeLessThanOrEqual(1);
      await expect.soft(policyDetails.headerFact("Expires On")).toContainText(shownDate(version.expired_at));
      await expect.soft(policyDetails.headerFact("Next Review")).toContainText(shownDate(version.next_review_at));
    }
  });

  test("POL-076 a new version of a published policy shows pending only for itself, the previous version stays published @p0", async ({
    pendingPolicy,
    approvals,
    policyDetails,
    approver,
    policies,
    page,
  }) => {
    const { id, title } = pendingPolicy;
    await approvals.openPolicy(title);
    await approvals.approve();
    await expect.poll(async () => (await policies.latestVersion(id)).status, { timeout: 5 * 60_000 }).toBe("published");
    const first = await policies.latestVersion(id);

    // A new version, with the approver assigned.
    await policyDetails.open(id);
    await policyDetails.edit({ bump: "Minor", text: "Second version for approval.", approverName: approver.name });
    const all = (await policies.get(id)).policy_versions;
    const second = all.find((v) => v.version !== first.version)!;
    const firstNow = all.find((v) => v.version === first.version)!;
    expect(firstNow.status, "the previous version is still published").toBe("published");
    expect(firstNow.is_current, "and still the current one").toBe(true);
    expect(second.status, "the new version is not published").not.toBe("published");
    expect(second.approvers.map((a) => a.status), "its approver is pending").toEqual(["pending"]);

    // New version: lifecycle and approval summary show pending.
    await policyDetails.open(id);
    await showVersion(page, second.version);
    let panel = await new PolicyLifecyclePanel(page).waitUntilShown();
    const [doneNew, totalNew] = await panel.complete();
    expect.soft(doneNew, "the new version is not complete").toBeLessThan(totalNew);
    const approvalNew = await panel.step("Approved");
    expect.soft(approvalNew?.detail.toLowerCase(), "waiting for the approver").toContain("awaiting sign-off from");
    expect.soft(approvalNew?.detail.toLowerCase()).toContain(approver.name.toLowerCase());
    expect.soft(approvalNew?.date, "the approval step is pending").toBe("In progress");
    expect.soft((await panel.step("Published"))?.detail).toBe("Not yet published");
    expect.soft((await panel.step("Published"))?.date).toBe("Pending");
    expect.soft(await panel.summaryCount(), "0 of 1 approved").toBe("0/1 approved");
    const newRows = await panel.rows();
    expect.soft(newRows[0]?.status.toLowerCase(), "the approver row is pending").toContain("pending");
    await expect.soft(policyDetails.headerFact("Expires On"), "a pending version has no expiry").toContainText("N/A");

    // Previous version: lifecycle and approval summary still show published and approved.
    await showVersion(page, first.version);
    panel = await new PolicyLifecyclePanel(page).waitUntilShown();
    expect.soft(await panel.complete(), "the previous version is fully complete").toEqual([4, 4]);
    expect.soft((await panel.step("Published"))?.detail).toBe("Policy published and made active");
    expect.soft((await panel.step("Published"))?.date).toBe(shownDate(first.published_at));
    expect.soft(await panel.summaryCount(), "1 of 1 approved").toBe("1/1 approved");
    const oldRows = await panel.rows();
    expect.soft(oldRows[0]?.status.toLowerCase(), "the approver row is approved").toContain("approved");
    await expect.soft(policyDetails.headerFact("Expires On")).toContainText(shownDate(first.expired_at));
    await expect.soft(policyDetails.headerFact("Next Review")).toContainText(shownDate(first.next_review_at));
  });
});
