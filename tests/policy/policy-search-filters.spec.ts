import type { Page } from "@playwright/test";
import { expect, test } from "../../src/fixtures/policy";

/**
 * Search and filters on the policy tabs: All Policies (rows must match the filter, combined filters, no-match, Clear all)
 * and My Approvals (search by name or department, the version-status dropdown, Clear Filter).
 * The Policy Library is covered in policy-library-download-controls.spec.ts (POL-063 to 065).
 */
const listRows = (page: Page) => page.getByRole("row").filter({ has: page.getByRole("cell") }).filter({ hasNotText: "No data found" });

test.describe("All Policies: filters and search @policy", () => {
  test("POL-081 each status filter lists only that status, and Clear all restores the list @p1", async ({ page, policyList }) => {
    await policyList.open();
    await expect(listRows(page).first()).toBeVisible({ timeout: 30_000 });
    const all = await listRows(page).count();
    for (const status of ["Draft", "Published", "Archived"] as const) {
      await test.step(`status ${status}`, async () => {
        await policyList.filterByStatus(status);
        await page.waitForTimeout(1_500);
        const rows = await listRows(page).all();
        if (rows.length === 0) {
          test.info().annotations.push({ type: "not checked", description: `no ${status} policy to list` });
        }
        for (const row of rows) await expect.soft(row, `a ${status} row`).toContainText(new RegExp(status, "i"));
        await policyList.clearAll.click();
        await expect(listRows(page).first()).toBeVisible({ timeout: 20_000 });
      });
    }
    expect(await listRows(page).count(), "Clear all brings the list back").toBeGreaterThanOrEqual(Math.min(all, 1));
  });

  // Today the Framework filter returns no policies (the API answers total 0 for framework=ISO/IEC 27001 alone, while
  // status=draft returns 9), so this fails until the developers fix it. See tests/policy/POLICY-ISSUES.md item 8.
  test("POL-082 the Framework filter lists that framework's policies, also together with a status; a search with no match shows no data @p1", async ({
    page,
    policyList,
  }) => {
    await policyList.open();
    await expect(listRows(page).first()).toBeVisible({ timeout: 30_000 });
    const chosen = await policyList.filterBy("Frameworks");
    test.skip(!chosen, "no framework to filter by");
    await page.waitForTimeout(2_000);
    const chip = await page.getByText(/^Framework:/).first().locator("xpath=..").innerText();
    const framework = chip.replace(/^Framework:s*/, "").replace(/s+/g, " ").trim();
    await test.step(`framework ${framework} alone`, async () => {
      expect(await listRows(page).count(), "the framework filter lists policies of that framework").toBeGreaterThan(0);
      for (const row of await listRows(page).all()) await expect.soft(row, `a ${framework} row`).toContainText(framework);
    });

    await test.step("together with the Draft status", async () => {
      await policyList.filterByStatus("Draft");
      await page.waitForTimeout(2_000);
      expect(await listRows(page).count(), "draft policies of that framework are listed").toBeGreaterThan(0);
      for (const row of await listRows(page).all()) {
        await expect.soft(row, "a Draft row").toContainText(/draft/i);
        await expect.soft(row, `a ${framework} row`).toContainText(framework);
      }
      await policyList.clearAll.click();
    });

    await test.step("a search with no match shows no data", async () => {
      await policyList.search.fill("zz-no-such-policy-title");
      await expect(page.getByText("No data found")).toBeVisible({ timeout: 20_000 });
      await policyList.search.fill("");
      await expect(listRows(page).first()).toBeVisible({ timeout: 20_000 });
    });
  });
});

test.describe("My Approvals: search and status filter @policy @slow", () => {
  test.describe.configure({ timeout: 30 * 60_000 });

  // My Approvals lists the policies still waiting for this approver's decision: a pending one, and one this approver
  // rejected (it stays, as a draft, until it is edited and sent again). An approved policy leaves the list.
  test("POL-080 search by name and department, the version-status dropdown, Clear Filter, and approved policies leave the list @p0", async ({
    importPolicy,
    policyDetails,
    approvals,
    approver,
    policies,
    page,
  }) => {
    const assign = async (text: string) => {
      const policy = await importPolicy();
      await policyDetails.open(policy.id);
      await policyDetails.edit({ text, approverName: approver.name });
      return policy;
    };
    const waiting = await assign("Waiting for approval.");
    const rejected = await assign("To be rejected.");
    const approved = await assign("To be approved.");
    await approvals.openPolicy(rejected.title);
    await approvals.reject("Not ready");
    await approvals.openPolicy(approved.title);
    await approvals.approve();
    await expect.poll(async () => (await policies.latestVersion(approved.id)).status, { timeout: 5 * 60_000 }).toBe("published");

    await page.goto("/policies/my-approvals");
    const search = approvals.search;
    const row = (title: string) => page.getByRole("row").filter({ hasText: title });

    await test.step("waiting and rejected policies are listed, the approved one has left", async () => {
      await search.fill("e2e-");
      await page.waitForTimeout(1_200); // the search is applied after a short debounce
      await expect(row(waiting.title).first()).toBeVisible({ timeout: 30_000 });
      await expect(row(rejected.title).first(), "a rejected policy stays until it is resubmitted").toBeVisible();
      await expect(row(approved.title), "an approved policy leaves My Approvals").toHaveCount(0);
    });

    await test.step("search by name finds only that policy", async () => {
      await search.fill(waiting.title);
      await page.waitForTimeout(1_200); // the search is applied after a short debounce
      await expect(row(waiting.title).first()).toBeVisible({ timeout: 30_000 });
      await expect(row(rejected.title), "the other policy is filtered out").toHaveCount(0);
    });

    await test.step("search by department (the edit sets Security)", async () => {
      await search.fill("Security");
      await page.waitForTimeout(1_200); // the search is applied after a short debounce
      await expect(row(waiting.title).first()).toBeVisible({ timeout: 30_000 });
    });

    await test.step("a search with no match shows no data", async () => {
      await search.fill("zz-no-such-policy");
      await page.waitForTimeout(1_200); // the search is applied after a short debounce
      await expect(page.getByText("No data found")).toBeVisible({ timeout: 20_000 });
    });

    await test.step("status dropdown: Draft lists both, In Review and Published list neither", async () => {
      await search.fill("e2e-");
      await page.waitForTimeout(1_200); // the search is applied after a short debounce
      const pick = async (label: string) => {
        await page.getByRole("combobox").filter({ hasText: /All Status|Draft|In Review|Published/ }).first().click();
        await page.getByRole("option", { name: label, exact: true }).click();
      };
      await pick("Draft");
      await expect(row(waiting.title).first()).toBeVisible({ timeout: 30_000 });
      await expect(row(rejected.title).first()).toBeVisible();
      await pick("In Review");
      await expect(row(waiting.title)).toHaveCount(0);
      await expect(row(rejected.title)).toHaveCount(0);
      await pick("Published");
      await expect(row(waiting.title)).toHaveCount(0);
      await expect(row(approved.title), "the approved policy is not in My Approvals even when Published is chosen").toHaveCount(0);
    });

    await test.step("Clear Filter brings the waiting and rejected ones back", async () => {
      await page.getByRole("button", { name: "Clear Filter" }).click();
      await expect(row(waiting.title).first()).toBeVisible({ timeout: 30_000 });
      await expect(row(rejected.title).first()).toBeVisible();
    });
  });
});
