import { EmployeeImportPage } from "../pages/workforce/EmployeeImportPage";
import { WorkforcePage } from "../pages/workforce/WorkforcePage";
import { newEmployee, WorkforceApi, type NewEmployee } from "../workforce/WorkforceApi";
import { expect, test as base } from "./test";

type WorkforceFixtures = {
  workforce: WorkforceApi;
  /** Removes an employee (and any staged import row) after the test. */
  removeAfter: (email: string) => void;
  /** An active employee created before the test and removed afterwards. */
  employee: NewEmployee;
  workforcePage: WorkforcePage;
  importPage: EmployeeImportPage;
};

export const test = base.extend<WorkforceFixtures>({
  role: "admin",
  workforce: async ({ api }, use) => use(new WorkforceApi(api)),
  removeAfter: async ({ workforce, cleanup }, use) => {
    await use((email) => cleanup.add(`remove employee ${email}`, () => workforce.removeIfPresent(email)));
  },
  employee: async ({ workforce, removeAfter }, use) => {
    const person = newEmployee();
    removeAfter(person.email);
    const res = await workforce.create(person);
    expect(res.ok, `create employee: ${res.status} ${res.message} ${JSON.stringify(res.body?.errors ?? {})}`).toBe(true);
    await use(person);
  },
  workforcePage: async ({ page }, use) => use(new WorkforcePage(page)),
  importPage: async ({ page }, use) => use(new EmployeeImportPage(page)),
});

export { expect };
