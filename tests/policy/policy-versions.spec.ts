import { expect, test } from "../../src/fixtures/policy";

/** Version numbers, superseding and the compare screen. */
test.describe("Policy versions @policy @slow", () => {
  test.describe.configure({ timeout: 20 * 60_000 });

  test("POL-020 minor and major versions, superseded, compare @p0", async ({ policies, pendingPolicy, approvals, policyDetails, approver, page }) => {
    const { id, title } = pendingPolicy;
    const statuses = async () => Object.fromEntries((await policies.get(id)).policy_versions.map((v) => [v.version, v.status]));
    const approve = async () => {
      await approvals.openPolicy(title);
      await approvals.approve();
      await expect.poll(async () => (await policies.latestVersion(id)).status).toBe("published");
      return policies.latestVersion(id);
    };

    const first = await approve();
    const [major, minor] = first.version.split(".").map(Number);

    await test.step("minor version: new number, old one stays published", async () => {
      await policyDetails.open(id);
      await policyDetails.edit({ bump: "Minor", text: "Added in minor version.", approverName: approver.name });
      const next = await policies.latestVersion(id);
      expect(next.version).toBe(`${major}.${(minor || 0) + 1}`);
      expect(next.status).not.toBe("published");
      expect((await statuses())[first.version]).toBe("published");
    });

    const second = await approve();
    await test.step("the new version supersedes the old one", async () => {
      expect((await statuses())[first.version]).toBe("superseded");
      expect((await policies.get(id)).policy_versions.filter((v) => v.is_current).map((v) => v.version)).toEqual([second.version]);
    });

    await test.step("major version", async () => {
      await policyDetails.open(id);
      await policyDetails.edit({ bump: "Major", text: "Added in major version.", approverName: approver.name });
      expect((await policies.latestVersion(id)).version).toBe(`${major + 1}.0`);
    });

    await test.step("compare versions shows the change", async () => {
      await policyDetails.open(id);
      const dialog = await policyDetails.compareVersions();
      await expect.soft(dialog.getByText(/Added in major version/).first()).toBeVisible();
      await expect.soft(dialog.getByText("No differences")).toBeHidden();
      await page.keyboard.press("Escape");
    });
  });
});
