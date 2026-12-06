import { expect, test } from "../../src/fixtures/workforce";
import { newEmployee } from "../../src/workforce/WorkforceApi";

const HEADERS = "Name,Email,Department,Designation,Employee status,Employee type";
const csv = (name: string, text: string) => ({ name, mimeType: "text/csv", buffer: Buffer.from(text) });

/** Import: upload -> preview (staged) -> approve. */
test.describe("Workforce import @workforce", () => {
  test("WF-020 import a CSV, approve the staged row @p0", async ({ workforcePage, importPage, workforce, removeAfter }) => {
    const person = newEmployee("import");
    removeAfter(person.email);
    await workforcePage.open();
    await workforcePage.openImport();
    const row = [person.name, person.email, person.department, person.designation, person.employee_status, person.employee_type].join(",");
    expect(await importPage.upload(csv("employees.csv", `${HEADERS}\n${row}\n`))).toBeLessThan(300);
    await expect(importPage.page).toHaveURL(/import-preview/);
    expect(await workforce.find(person.email), "staged, not yet an employee").toBeUndefined();
    await importPage.approve(person.email);
    await expect.poll(async () => Boolean(await workforce.find(person.email))).toBe(true);
  });

  test("WF-021 wrong columns are refused @p1 @negative", async ({ workforcePage, importPage }) => {
    await workforcePage.open();
    await workforcePage.openImport();
    expect(await importPage.upload(csv("wrong.csv", "a,b,c\n1,2,3\n"))).toBeGreaterThanOrEqual(400);
  });
});
