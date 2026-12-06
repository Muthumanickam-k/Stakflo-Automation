import { expect, type Locator, type Page } from "@playwright/test";
import { pickApprover, pickOneWorkforce } from "./pickers";

const submitAndWait = async (page: Page, button: Locator, endpoint: string) => {
  const sent = page.waitForResponse((r) => r.url().includes(endpoint) && r.request().method() === "POST", { timeout: 150_000 });
  await button.click();
  const response = await sent;
  expect(response.status(), `${endpoint}: ${await response.text().catch(() => "")}`).toBe(200);
};

/** "Import policies": source -> files -> details table -> Submit. */
export class ImportPolicyDialog {
  readonly dialog: Locator;
  constructor(readonly page: Page) {
    this.dialog = page.getByRole("dialog").filter({ hasText: "Import Policy" });
  }

  async chooseFiles(file: { name: string; mimeType: string; buffer: Buffer }): Promise<void> {
    await this.dialog.getByText(/Choose PDF, DOC, or DOCX files from your device/).click();
    await this.dialog.locator('input[type="file"]').first().setInputFiles(file);
  }

  async submit(title: string): Promise<void> {
    await this.dialog.getByRole("button", { name: "Continue to policy details" }).click();
    await this.dialog.getByPlaceholder("Policy name").fill(title);
    await submitAndWait(this.page, this.dialog.getByRole("button", { name: "Submit" }), "/import-policy");
  }
}

/** "Create new policy using Stakflo AI": title, department, workforce, one approver, description. */
export class AiPolicyDialog {
  readonly dialog: Locator;
  readonly submitButton: Locator;
  constructor(readonly page: Page) {
    this.dialog = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Generate Policy" }) });
    this.submitButton = this.dialog.getByRole("button", { name: "Submit" });
  }

  async create(input: { title: string; description: string; approverName: string }): Promise<void> {
    await this.dialog.getByPlaceholder("Enter policy name").fill(input.title);
    await this.dialog.getByPlaceholder("Enter department").fill("Security");
    await pickOneWorkforce(this.page, this.dialog);
    await pickApprover(this.page, this.dialog, input.approverName);
    await this.dialog.getByPlaceholder("Enter policy description").fill(input.description);
    await submitAndWait(this.page, this.submitButton, "/policy-generate");
  }
}

/** /policies/library: "Add" on a template opens the create form with its title. */
export class PolicyLibraryPage {
  readonly search: Locator;
  readonly dialog: Locator;
  constructor(readonly page: Page) {
    this.search = page.getByPlaceholder("Search by name");
    this.dialog = page.getByRole("dialog");
  }

  async open(): Promise<this> {
    await this.page.goto("/policies/library");
    await expect(this.search).toBeVisible({ timeout: 30_000 });
    return this;
  }

  row(title: string): Locator {
    return this.page.getByRole("row").filter({ has: this.page.getByText(title, { exact: true }) });
  }

  async add(title: string, approverName: string): Promise<void> {
    await this.search.fill(title);
    await this.row(title).getByRole("button", { name: "Add" }).click();
    const department = this.dialog.getByPlaceholder(/department/i);
    await expect(this.dialog.getByRole("button", { name: "Create", exact: true })).toBeVisible({ timeout: 30_000 });
    if ((await department.count()) && (await department.isEditable()) && !(await department.inputValue())) await department.fill("Security");
    await pickOneWorkforce(this.page, this.dialog);
    await pickApprover(this.page, this.dialog, approverName);
    await submitAndWait(this.page, this.dialog.getByRole("button", { name: "Create", exact: true }), "/policy-initialized");
  }
}
