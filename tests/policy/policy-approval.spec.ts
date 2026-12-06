import { expect, test } from "../../src/fixtures/policy";

/** Approval with exactly one approver. The approval of the last (here only) approver publishes. */
test.describe("Policy approval, single approver @policy @slow", () => {
  test.describe.configure({ timeout: 15 * 60_000 });

  test("POL-010 reject with a reason, fix, approve, published @p0 @smoke", async ({ policies, pendingPolicy, approvals, policyDetails, approver, page }) => {
    const { id, title } = pendingPolicy;
    let version = await policies.latestVersion(id);

    await test.step("exactly one pending approver; publishing is refused", async () => {
      expect(version.approvers.map((a) => [a.approver_id, a.status])).toEqual([[approver.id, "pending"]]);
      expect((await policies.publish(id, version.id)).status).toBe(422);
    });

    await test.step("reject on My Approvals (reason required)", async () => {
      await approvals.openPolicy(title);
      await approvals.reject("Scope is incomplete");
      version = await policies.latestVersion(id);
      expect(version.status).toBe("draft");
      expect(version.approvers[0].status).toBe("rejected");
    });

    await test.step("the reason is shown on the policy", async () => {
      await policyDetails.open(id);
      await expect.soft(page.getByText("Scope is incomplete").first()).toBeVisible();
    });

    await test.step("edit and send for approval again", async () => {
      await policyDetails.edit({ text: "Scope completed.", approverName: approver.name });
      version = await policies.latestVersion(id);
      expect(version.approvers.map((a) => a.status)).toEqual(["pending"]);
    });

    await test.step("approve: the version is published", async () => {
      await approvals.openPolicy(title);
      await approvals.approve();
      await expect.poll(async () => (await policies.latestVersion(id)).status).toBe("published");
      expect((await policies.latestVersion(id)).is_current).toBe(true);
    });
  });
});
