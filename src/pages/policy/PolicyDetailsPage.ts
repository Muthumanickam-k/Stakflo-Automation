import { expect, type Locator, type Page } from "@playwright/test";
import { pickApprover, pickOneWorkforce } from "./pickers";

/** /policies/all-policies/:id: version tools and archive / unarchive. */
export class PolicyDetailsPage {
  readonly compareButton: Locator;
  readonly moreActions: Locator;
  readonly compareDialog: Locator;

  constructor(readonly page: Page) {
    this.compareButton = page.getByRole("button", { name: "Compare Versions" });
    this.moreActions = page.getByRole("button", { name: "More actions" });
    this.compareDialog = page.getByRole("dialog");
  }

  async open(policyId: string): Promise<this> {
    await this.page.goto(`/policies/all-policies/${policyId}`);
    await expect(this.moreActions).toBeVisible({ timeout: 30_000 });
    return this;
  }

  /** A header fact ("Owner", "Approvers", "Department"...): the label's container, which holds the value too. */
  headerFact(label: string): Locator {
    return this.page.getByText(label, { exact: true }).first().locator("xpath=..");
  }

  private async confirmFromMenu(action: "Archive" | "Unarchive", endpoint: string): Promise<void> {
    await this.moreActions.click();
    await this.page.getByRole("menuitem", { name: `${action} policy` }).click();
    const done = this.page.waitForResponse((r) => r.url().includes(endpoint) && r.request().method() === "POST");
    await this.page.getByRole("dialog").getByRole("button", { name: action, exact: true }).click();
    expect((await done).status(), action).toBe(200);
  }

  archive = () => this.confirmFromMenu("Archive", "/policy-archive");
  unarchive = () => this.confirmFromMenu("Unarchive", "/policy-unarchive");

  async compareVersions(): Promise<Locator> {
    await this.compareButton.click();
    await expect(this.compareDialog).toBeVisible();
    return this.compareDialog;
  }

  /**
   * Edits the document and saves. On a draft the button is "Edit"; on a published version it is
   * "New version" and asks for minor or major first. Assigns the single approver if none is set.
   */
  async edit(opts: { text: string; approverName?: string; bump?: "Minor" | "Major"; workforce?: string }): Promise<void> {
    await this.page.getByRole("button", { name: opts.bump ? "New version" : "Edit", exact: true }).click();
    // "New version" opens the editor on a copy; its save button is "Create version", and the minor/major choice
    // comes afterwards in a "Create a new version?" confirmation.
    const saveName = opts.bump ? "Create version" : "Update Policy";
    const dialog = this.page.getByRole("dialog").filter({ has: this.page.getByRole("button", { name: saveName }) });
    const editor = dialog.locator(".ProseMirror").first();
    await expect(editor).toBeVisible({ timeout: 60_000 });
    await editor.click();
    await this.page.keyboard.press("Control+End");
    await this.page.keyboard.press("Enter");
    await this.page.keyboard.type(opts.text);

    if (await dialog.getByRole("combobox").filter({ hasText: /Workforce Assignment/ }).filter({ hasText: "Select" }).count())
      await pickOneWorkforce(this.page, dialog, opts.workforce);
    if (opts.approverName && (await dialog.getByRole("combobox").filter({ hasText: "Select Approver" }).count()))
      await pickApprover(this.page, dialog, opts.approverName);
    // Department is a plain input named "department" (no placeholder); an import may leave it empty and it is required.
    const department = dialog.locator('input[name="department"]');
    if ((await department.count()) && (await department.isEditable()) && !(await department.inputValue())) await department.fill("Security");

    const saved = this.page.waitForResponse((r) => r.url().includes("/policy-update-initialized"), { timeout: 200_000 });
    await dialog.getByRole("button", { name: saveName }).click();
    if (opts.bump) {
      const confirm = this.page.getByRole("alertdialog");
      await confirm.getByText(new RegExp(`^${opts.bump}, `)).click();
      await confirm.getByRole("button", { name: "Confirm" }).click();
    }
    expect((await saved).status(), "policy-update-initialized").toBe(200);
  }
}
