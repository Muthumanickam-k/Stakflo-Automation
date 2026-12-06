import { expect, test } from "../../src/fixtures/workforce";
import { newEmployee } from "../../src/workforce/WorkforceApi";

/** Add, validate, edit, deactivate on screen. The API checks the saved record. */
test.describe("Workforce employees @workforce", () => {
  test("WF-001 add an employee manually @p0 @smoke", async ({ workforcePage, workforce, removeAfter }) => {
    const person = newEmployee("add");
    removeAfter(person.email);
    await workforcePage.open();
    await workforcePage.openAddForm();
    await workforcePage.fillAddForm(person);
    expect(await workforcePage.submitAdd()).toBeLessThan(300);
    await expect(workforcePage.addDialog).toBeHidden();
    await workforcePage.searchFor(person.email);
    await expect(workforcePage.row(person.email)).toBeVisible();
    expect(await workforce.find(person.email)).toMatchObject({ department: person.department, designation: person.designation });
  });

  test("WF-002 the add form requires the mandatory fields @p1 @negative", async ({ page, workforcePage }) => {
    await workforcePage.open();
    await workforcePage.openAddForm();
    let called = false;
    page.on("request", (r) => {
      if (r.url().includes("/employee/create")) called = true;
    });
    await workforcePage.addDialog.getByRole("button", { name: "Create", exact: true }).click();
    for (const field of ["#add-emp-name", "#add-emp-email", "#add-emp-dept", "#add-emp-desig"]) {
      await expect.soft(workforcePage.addDialog.locator(field), field).toHaveAttribute("aria-invalid", "true");
    }
    expect(called, "nothing is sent").toBe(false);
  });

  test("WF-003 duplicate email and a foreign email domain are refused @p0 @negative", async ({ employee, workforcePage, workforce, removeAfter }) => {
    await workforcePage.open();
    await test.step("same email again", async () => {
      await workforcePage.openAddForm();
      await workforcePage.fillAddForm(employee);
      expect.soft(await workforcePage.submitAdd()).toBe(422);
      await workforcePage.addDialog.getByRole("button", { name: "Cancel" }).click();
    });
    await test.step("another domain", async () => {
      const outsider = { ...newEmployee("outside"), email: `outsider-${Date.now()}@example.com` };
      removeAfter(outsider.email);
      const res = await workforce.create(outsider);
      expect(res.status, res.message).toBe(422);
    });
  });

  test("WF-004 edit, deactivate and reactivate an employee @p0", async ({ employee, workforcePage, workforce }) => {
    await workforcePage.open();
    await workforcePage.searchFor(employee.email);
    await workforcePage.editEmployee(employee.email, { designation: "Lead Analyst" });
    expect((await workforce.find(employee.email))?.designation).toBe("Lead Analyst");

    for (const status of ["Inactive", "Active"] as const) {
      await test.step(status, async () => {
        await workforcePage.open();
        await workforcePage.searchFor(employee.email);
        await workforcePage.editEmployee(employee.email, { employee_status: status });
        expect((await workforce.find(employee.email))?.employee_status).toBe(status);
      });
    }
  });
});
