import { expect, test } from "../../src/fixtures/policy";

/** Create menu, filters, search and archive / unarchive on screen. */
test.describe("Policy list and archive @policy", () => {
  test("POL-030 create menu offers AI and import @p1", async ({ policyList }) => {
    await policyList.open();
    const menu = await policyList.openCreateMenu();
    await expect(menu.ai).toBeVisible();
    await expect(menu.importPolicies).toBeVisible();
  });

  test("POL-031 status, approver and framework filters @p1", async ({ page, policyList }) => {
    await policyList.open();
    for (const status of ["Draft", "In Review", "Published", "Archived"] as const) {
      await test.step(`status ${status}`, async () => {
        const loaded = page.waitForResponse((r) => r.url().includes("/policies?") && r.url().includes("status="));
        await policyList.filterByStatus(status);
        expect.soft((await loaded).status()).toBe(200);
        await policyList.clearAll.click();
      });
    }
    for (const [group, param] of [["Approvers", "assignee="], ["Frameworks", "framework="]] as const) {
      await test.step(group, async () => {
        const loaded = page.waitForResponse((r) => r.url().includes("/policies?") && r.url().includes(param), { timeout: 30_000 }).catch(() => null);
        if (!(await policyList.filterBy(group))) {
          test.info().annotations.push({ type: "not checked", description: `no ${group} to filter by` });
          return;
        }
        expect.soft((await loaded)?.status(), `${group} filter request`).toBe(200);
        await policyList.clearAll.click();
      });
    }
  });

  test("POL-032 search, archive, Archived filter, unarchive @p0 @slow", async ({ importPolicy, policies, policyList, policyDetails }) => {
    test.setTimeout(15 * 60_000);
    const { id, title } = await importPolicy();
    const before = (await policies.get(id)).policy_versions.map((v) => [v.version, v.status]);

    await test.step("search by name", async () => {
      await policyList.open();
      await policyList.searchFor(title);
      await expect(policyList.row(title)).toBeVisible();
      await policyList.searchFor(`${title}-nothing`);
      await expect(policyList.row(title)).toHaveCount(0);
    });

    await test.step("archive", async () => {
      await policyDetails.open(id);
      await policyDetails.archive();
      expect((await policies.get(id)).status).toBe("archived");
    });

    await test.step("the Archived filter shows it", async () => {
      await policyList.open();
      await policyList.filterByStatus("Archived");
      await policyList.searchFor(title);
      await expect(policyList.row(title)).toBeVisible();
      await policyList.clearAll.click();
    });

    await test.step("unarchive keeps each version's status", async () => {
      await policyDetails.open(id);
      await policyDetails.unarchive();
      const after = await policies.get(id);
      expect(after.status).not.toBe("archived");
      expect(after.policy_versions.map((v) => [v.version, v.status])).toEqual(before);
    });
  });
});
