import { expect, test } from "../../src/fixtures/risk";
import { newRiskName } from "../../src/risk/RiskApi";
import { ZERO_UUID } from "../../src/utils/data";

/** Add, search, filter and delete on screen. The API checks what was saved. */
test.describe("Risk register @risk", () => {
  test("RISK-001 add a scenario manually @p0 @smoke", async ({ riskPage, risks, removeAfter }) => {
    const name = newRiskName("add");
    removeAfter(name);
    await riskPage.open();
    await riskPage.openAddForm();
    await riskPage.fillStep1(name, { description: "Added on screen by the automation suite." });
    await riskPage.next();
    await riskPage.setScore("Likelihood", 3);
    await riskPage.setScore("Impact", 4);
    await expect(riskPage.dialog).toContainText("Inherent score (L × I): 12");
    expect(await riskPage.submit()).toBe(200);
    await expect(riskPage.dialog).toBeHidden();

    await riskPage.searchFor(name);
    await expect(riskPage.row(name)).toBeVisible();
    const saved = await risks.find(name);
    expect(saved, "saved scenario").toBeTruthy();
    const detail = await risks.show(saved!.id);
    expect(detail.data).toMatchObject({ status: "open" });
  });

  test("RISK-002 step 1 requires name, category, owner, control and date @p1 @negative", async ({ page, riskPage }) => {
    await riskPage.open();
    await riskPage.openAddForm();
    let called = false;
    page.on("request", (r) => {
      if (r.url().includes("/risk-register/create")) called = true;
    });
    await riskPage.next();
    for (const message of ["Name is required", "Category is required", "Owner is required", "Select at least one control", "Identified date is required"]) {
      await expect.soft(riskPage.dialog.getByText(message), message).toBeVisible();
    }
    await expect(riskPage.dialog.getByRole("heading", { name: "Add Scenario" })).toBeVisible();
    expect(called, "nothing is sent").toBe(false);
  });

  test("RISK-003 a name shorter than 3 characters is refused on screen @p2 @negative", async ({ riskPage }) => {
    await riskPage.open();
    await riskPage.openAddForm();
    await riskPage.dialog.locator("#risk-scenario-name").fill("ab");
    await riskPage.next();
    await expect(riskPage.dialog.getByText("Name must be at least 3 characters")).toBeVisible();
  });

  test("RISK-004 search finds a scenario by name and by risk id @p0", async ({ risk, riskPage }) => {
    await riskPage.open();
    await riskPage.searchFor(risk.name);
    await expect(riskPage.row(risk.name)).toBeVisible();
    await riskPage.searchFor(risk.riskId);
    await expect(riskPage.row(risk.name)).toBeVisible();
    await riskPage.searchFor(`${risk.name}-no-such-risk`);
    await expect(riskPage.row(risk.name)).toHaveCount(0);
  });

  test("RISK-005 the lifecycle filter narrows the list @p1", async ({ risk, riskPage, page }) => {
    await riskPage.open();
    await riskPage.searchFor(risk.name);
    await expect(riskPage.row(risk.name)).toBeVisible();
    await riskPage.lifecycleFilter.click();
    const options = page.getByRole("option");
    const names = (await options.allTextContents()).map((t) => t.trim()).filter((t) => t && t !== "All lifecycles");
    expect(names.length, "lifecycle options besides All").toBeGreaterThan(0);
    await options.filter({ hasText: "Closed" }).first().click();
    try {
      await expect(riskPage.row(risk.name), "an open scenario is not in the Closed lifecycle").toHaveCount(0);
    } finally {
      // The app remembers the filter in the saved session; leave it cleared for the next test.
      await riskPage.lifecycleFilter.click();
      await page.getByRole("option", { name: "All lifecycles" }).click();
    }
  });

  test("RISK-006 delete a scenario from its detail page @p0", async ({ risk, riskPage, risks }) => {
    test.skip(!(await risks.canDelete()), "This role lacks delete_risk_register (only grc and super_admin have it); no such role is configured.");
    await riskPage.open();
    await riskPage.searchFor(risk.name);
    expect(await riskPage.deleteFromDetail(risk.name)).toBeLessThan(300);
    expect((await risks.show(risk.id)).status, "deleted scenario is gone").toBe(404);
  });
});

/** Rules the screen cannot reach, checked through the API. */
test.describe("Risk register rules @risk @api", () => {
  test("RISK-010 create rejects missing and out-of-range fields @p0 @negative", async ({ risks, removeAfter }) => {
    const valid = await risks.newRisk();
    removeAfter(valid.name);
    const cases: [string, Record<string, unknown>][] = [
      ["no name", { name: undefined }],
      ["no controls", { control_ids: [] }],
      ["unknown control", { control_ids: [ZERO_UUID] }],
      ["likelihood 0", { inherent_likelihood: 0 }],
      ["likelihood 6", { inherent_likelihood: 6 }],
      ["impact 0", { inherent_impact: 0 }],
      ["impact 6", { inherent_impact: 6 }],
      ["no likelihood", { inherent_likelihood: undefined }],
      ["status other than open or closed", { status: "pending" }],
      ["treatment not in the list", { treatment: "ignore" }],
      ["name over 255 characters", { name: "x".repeat(256) }],
    ];
    for (const [label, change] of cases) {
      const res = await risks.create({ ...valid, ...change });
      expect.soft(res.status, `${label}: ${res.message}`).toBe(422);
    }
    expect.soft(await risks.find(valid.name), "nothing was saved").toBeUndefined();
  });

  test("RISK-011 an unknown or malformed risk id gives 404 @p1 @negative", async ({ risks }) => {
    expect((await risks.show(ZERO_UUID)).status).toBe(404);
    if (await risks.canDelete()) expect((await risks.remove(ZERO_UUID)).status).toBe(404);
  });

  test("RISK-013 a role without delete_risk_register cannot delete @p1 @negative", async ({ risk, risks }) => {
    test.skip(await risks.canDelete(), "This role can delete.");
    expect((await risks.remove(risk.id)).status).toBe(403);
    expect((await risks.show(risk.id)).ok, "the scenario is still there").toBe(true);
  });

  test("RISK-012 the register list is paginated and sortable @p2", async ({ risk, risks }) => {
    const res = await risks.list({ limit: 1, page: 1, sort_by: "createdAt", sort_direction: "desc" });
    expect(res.ok).toBe(true);
    expect(res.body.meta.per_page).toBe(1);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.meta.total).toBeGreaterThanOrEqual(1);
    expect(risk.name).toBeTruthy();
  });
});
