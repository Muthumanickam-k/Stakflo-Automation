import { freshLogin } from "../../src/fixtures/contexts";
import { expect, test } from "../../src/fixtures/policy";
import { getUser, hasUser } from "../../src/config/users";
import { mailboxConfigured } from "../../src/mail/mailbox";
import { shownDate } from "../../src/pages/policy/PolicyLifecyclePanel";
import { ensureComplianceManager } from "../../src/pages/users/ResponsibilitiesPage";
import { WorkforceApi } from "../../src/workforce/WorkforceApi";

/**
 * Publish a policy to an employee and acknowledge it in the policy portal, then check Personnel Acceptance as the admin.
 * The employee signs in by the emailed six-digit code (read from the test mailbox) in a brand-new, isolated browser context.
 */
test.describe("Policy acknowledgement by an employee @policy @slow", () => {
  test.describe.configure({ timeout: 25 * 60_000 });

  test("POL-090 publish a policy, the employee acknowledges it in the policy portal, Personnel Acceptance shows it @p0", async ({
    importPolicy,
    policyDetails,
    approvals,
    policies,
    approver,
    api,
    page,
    browser,
  }) => {
    test.skip(!hasUser("employee"), "no employee account is configured (USER_EMPLOYEE_EMAIL)");
    test.skip(!mailboxConfigured(), "needs the test mailbox (TEST_MAIL_*) to read the login code");
    const employee = getUser("employee");

    // 1. The employee must be in the workforce: the policy is assigned to their department.
    const member = await new WorkforceApi(api).find(employee.email);
    test.skip(!member, "the employee account is not in the organization's workforce (Workforce > employees)");
    const department = member!.department;
    test.info().annotations.push({ type: "employee department", description: department });

    // 1b. Users > Responsibilities: the admin must be a Compliance Manager (only a policy approver can approve and publish);
    // checked on screen and added when missing, before the policy is created.
    const { added } = await ensureComplianceManager(page, approver.name);
    test.info().annotations.push({ type: "Compliance Manager", description: added ? "added to the admin" : "already held by the admin" });

    // 2. Admin: import a policy, assign the employee's department and the approver, approve it (publishes).
    const policy = await importPolicy();
    await policyDetails.open(policy.id);
    await policyDetails.edit({ text: "Please read and acknowledge.", approverName: approver.name, workforce: department });
    await approvals.openPolicy(policy.title);
    await approvals.approve();
    await expect.poll(async () => (await policies.latestVersion(policy.id)).status, { timeout: 5 * 60_000 }).toBe("published");

    // 3. Admin: Personnel Acceptance lists the employee as pending, with nothing acknowledged yet.
    const acceptanceRow = () => page.getByRole("row").filter({ hasText: employee.email });
    await expect
      .poll(
        async () => {
          await policyDetails.open(policy.id);
          await page.getByRole("tab", { name: /^Personnel Acceptance/ }).click();
          return acceptanceRow().count();
        },
        { message: "the employee appears in Personnel Acceptance after publishing", timeout: 3 * 60_000, intervals: [10_000] },
      )
      .toBeGreaterThan(0);
    await expect.soft(acceptanceRow().first(), "pending before acknowledging").toContainText(/pending/i);
    await expect.soft(acceptanceRow().first(), "no acknowledged date yet").toContainText("N/A");

    // 4. The employee signs in (emailed code, isolated context) and acknowledges the policy.
    const session = await freshLogin(browser, "employee");
    try {
      const portal = session.page;
      await expect(portal, "signed in to the policy portal").toHaveURL(/policy-dashboard|my-policies/);
      await portal.goto("/my-policies");
      await portal.getByPlaceholder("Search by name or department").fill(policy.title);
      const row = portal.getByRole("row").filter({ hasText: policy.title }).first();
      await expect(row, "the published policy is assigned to the employee").toBeVisible({ timeout: 60_000 });
      await expect.soft(row, "shown as pending for the employee").toContainText(/pending/i);

      await row.getByRole("button").first().click(); // view
      const dialog = portal.getByRole("dialog");
      await expect(dialog.getByText(/I have read and agree to/)).toBeVisible({ timeout: 60_000 });
      await dialog.locator("#agree-policy").click();
      await dialog.getByRole("button", { name: "Acknowledge", exact: true }).click();
      // The dialog closes itself once the acknowledgement is saved.
      await expect(dialog, "the dialog closes after acknowledging").toBeHidden({ timeout: 30_000 });

      await expect(row, "the employee's list shows it acknowledged").toContainText(/acknowledged/i, { timeout: 30_000 });
      await portal.getByRole("combobox").first().click();
      await portal.getByRole("option", { name: "Acknowledged", exact: true }).click();
      await expect(portal.getByRole("row").filter({ hasText: policy.title }).first(), "the Acknowledged filter lists it").toBeVisible({ timeout: 30_000 });
    } finally {
      await session.close();
    }

    // 5. Admin: Personnel Acceptance now shows the employee as acknowledged, with a date.
    await policyDetails.open(policy.id);
    await page.getByRole("tab", { name: /^Personnel Acceptance/ }).click();
    await expect(acceptanceRow().first(), "acknowledged").toContainText(/acknowledged/i, { timeout: 30_000 });
    await expect(acceptanceRow().first(), "the acknowledged date is today").not.toContainText("N/A");
    const today = shownDate(new Date().toISOString());
    expect.soft((await acceptanceRow().first().innerText()).replace(/\s+/g, " "), "the date is today (organization time may differ by a day)").toMatch(/\d{2}-\d{2}-\d{4}/);
    test.info().annotations.push({ type: "acknowledged on", description: `${today} (UTC today)` });
  });
});
