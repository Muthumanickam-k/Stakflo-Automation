import { expect, type Locator, type Page } from "@playwright/test";
import type { NewEmployee } from "../../workforce/WorkforceApi";

/** /employees: list, search, filters, add and edit. */
export class WorkforcePage {
  readonly search: Locator;
  readonly addButton: Locator;
  readonly addDialog: Locator;
  readonly editDialog: Locator;
  readonly filterButton: Locator;

  constructor(readonly page: Page) {
    this.search = page.getByPlaceholder("Search by name, email or department");
    this.addButton = page.getByRole("button", { name: "Add Employee" });
    this.addDialog = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Add Employee" }) });
    this.editDialog = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Edit Employee" }) });
    this.filterButton = page.getByRole("button", { name: /^(Open|Close) filter$/ });
  }

  async open(): Promise<this> {
    await this.page.goto("/employees");
    await expect(this.search).toBeVisible({ timeout: 30_000 });
    return this;
  }

  row(email: string): Locator {
    return this.page.getByRole("row").filter({ hasText: email });
  }

  async searchFor(text: string): Promise<void> {
    const loaded = this.page.waitForResponse((r) => r.url().includes("/employee/list") && r.url().includes("search="), { timeout: 20_000 });
    await this.search.fill(text);
    await loaded;
  }

  async openAddForm(): Promise<void> {
    await this.addButton.click();
    await this.page.getByRole("menuitem", { name: "Add Manually" }).click();
    await expect(this.addDialog).toBeVisible();
  }

  async openImport(): Promise<void> {
    await this.addButton.click();
    await this.page.getByRole("menuitem", { name: "Import Employee" }).click();
  }

  private async choose(dialog: Locator, placeholderOrCurrent: RegExp, option: string): Promise<void> {
    await dialog.getByRole("combobox").filter({ hasText: placeholderOrCurrent }).click();
    await this.page.getByRole("option", { name: option, exact: true }).click();
  }

  async fillAddForm(e: Partial<NewEmployee>): Promise<void> {
    const d = this.addDialog;
    if (e.name !== undefined) await d.locator("#add-emp-name").fill(e.name);
    if (e.email !== undefined) await d.locator("#add-emp-email").fill(e.email);
    if (e.department !== undefined) await d.locator("#add-emp-dept").fill(e.department);
    if (e.designation !== undefined) await d.locator("#add-emp-desig").fill(e.designation);
    if (e.employee_status) await this.choose(d, /Select employee status|Active|Inactive/, e.employee_status);
    if (e.employee_type) await this.choose(d, /Select employee type|Full-time|Part-time|Contract/, e.employee_type);
  }

  /** Clicks Create and returns the API status. */
  async submitAdd(): Promise<number> {
    const sent = this.page.waitForResponse((r) => r.url().includes("/employee/create") && r.request().method() === "POST");
    await this.addDialog.getByRole("button", { name: "Create", exact: true }).click();
    return (await sent).status();
  }

  async editEmployee(email: string, change: { designation?: string; employee_status?: "Active" | "Inactive" }): Promise<void> {
    await this.row(email).getByRole("button", { name: "Edit employee" }).click();
    const d = this.editDialog;
    await expect(d).toBeVisible();
    const update = d.getByRole("button", { name: "Update", exact: true });
    await expect(update, "Update is disabled until something changes").toBeDisabled();
    if (change.designation !== undefined) await d.getByLabel("Designation").fill(change.designation);
    if (change.employee_status) await this.choose(d, /^(Active|Inactive)$/, change.employee_status);
    const sent = this.page.waitForResponse((r) => r.url().includes("/employee/update/"));
    await update.click();
    expect((await sent).status(), "update").toBe(200);
  }

  /** Filter menu -> group -> tick one value. */
  async filterBy(group: "Employee Status" | "Employee Type", value: string): Promise<void> {
    await this.filterButton.click();
    await this.page.getByRole("button", { name: new RegExp(`^${group}`) }).click();
    await this.page.locator("label").filter({ hasText: new RegExp(`^${value}$`, "i") }).first().click();
    await this.page.keyboard.press("Escape");
  }

  chipRemove(value: string): Locator {
    return this.page.getByRole("button", { name: new RegExp(`^Remove .* filter ${value}$`, "i") });
  }
}
