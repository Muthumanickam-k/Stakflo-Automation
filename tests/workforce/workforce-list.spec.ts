import { expect, test } from "../../src/fixtures/workforce";

test.describe("Workforce list @workforce", () => {
  test("WF-010 search by name and email, and no match @p1", async ({ employee, workforcePage }) => {
    await workforcePage.open();
    for (const term of [employee.email, employee.name]) {
      await test.step(term, async () => {
        await workforcePage.searchFor(term);
        await expect.soft(workforcePage.row(employee.email)).toBeVisible();
      });
    }
    await workforcePage.searchFor(`${employee.email}-nothing`);
    await expect(workforcePage.row(employee.email)).toHaveCount(0);
  });

  test("WF-011 status and type filters include and exclude correctly @p1", async ({ employee, workforcePage }) => {
    await workforcePage.open();
    await workforcePage.searchFor(employee.email);
    const cases = [
      ["Employee Status", "Active", 1],
      ["Employee Status", "Inactive", 0],
      ["Employee Type", "Full-time", 1],
      ["Employee Type", "Contract", 0],
    ] as const;
    for (const [group, value, rows] of cases) {
      await test.step(`${group}: ${value}`, async () => {
        await workforcePage.filterBy(group, value);
        await expect.soft(workforcePage.row(employee.email)).toHaveCount(rows);
        await workforcePage.chipRemove(value).click();
      });
    }
  });
});
