import { expect, type Locator, type Page } from "@playwright/test";

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Users > Responsibilities (`/users/responsibilities`): who holds each responsibility, and adding an assignee. */
export class ResponsibilitiesPage {
  constructor(readonly page: Page) {}

  async open(): Promise<this> {
    await this.page.goto("/users/responsibilities");
    await expect(this.page.getByPlaceholder("Search responsibilities")).toBeVisible({ timeout: 45_000 });
    return this;
  }

  /** A responsibility's row: Responsibility, Access unlocked, Assigned to (holders, or N/A), Status, Action (arrow). */
  row(name: string): Locator {
    return this.page.getByRole("row").filter({ has: this.page.getByText(name, { exact: true }) }).first();
  }

  /** The row's Action arrow opens a panel with the current holders and "Add assignee". */
  async openResponsibility(name: string): Promise<void> {
    await this.row(name).getByRole("button").last().click();
    await expect(this.page.getByRole("button", { name: `Add assignee to ${name}` }).or(this.page.getByText(/Only one person can hold/)).first()).toBeVisible({ timeout: 30_000 });
  }

  /** Whether `person` is named in the responsibility's "Assigned to" column. */
  async isHolder(name: string, person: string): Promise<boolean> {
    return (await this.row(name).getByText(new RegExp(escapeRegExp(person), "i")).count()) > 0;
  }

  /** Add assignee: choose the person, keep today as the start date, Submit. */
  async addAssignee(responsibility: string, person: string): Promise<void> {
    await this.page.getByRole("button", { name: `Add assignee to ${responsibility}` }).click();
    const dialog = this.page.getByRole("dialog").filter({ hasText: "Add Assignee" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("combobox", { name: "Assignee" }).click();
    await this.page.getByPlaceholder("Search by name, email or job title").fill(person);
    const option: Locator = this.page.getByRole("option").filter({ hasText: new RegExp(escapeRegExp(person), "i") }).first();
    await expect(option, `${person} can be chosen as an assignee`).toBeVisible({ timeout: 30_000 });
    await option.click();
    await dialog.getByRole("button", { name: "Submit" }).click();
    await expect(this.page.getByText("Responsibility assigned.")).toBeVisible({ timeout: 30_000 });
  }
}

/**
 * Before a policy is created: Users > Responsibilities must list the admin as Compliance Manager (only a policy approver
 * can be chosen as approver and can approve and publish). Checks on screen, and adds the admin when missing.
 */
export async function ensureComplianceManager(page: Page, person: string): Promise<{ added: boolean }> {
  const responsibilities = await new ResponsibilitiesPage(page).open();
  let added = false;
  if (!(await responsibilities.isHolder("Compliance Manager", person))) {
    await responsibilities.openResponsibility("Compliance Manager");
    // Only one person can hold it: when "Add assignee" is disabled someone already does (the panel's Holder card names them,
    // and the table column may show the account name rather than the display name).
    // When disabled, its accessible name changes to "Only one person can hold ... Remove X first.", so find it by its label.
    const addButton = page.getByRole("dialog").getByRole("button", { name: /Add assignee|Only one person can hold/ }).first();
    if (await addButton.isEnabled()) {
      await responsibilities.addAssignee("Compliance Manager", person);
      added = true;
    }
  }
  // Leave the app and let its own token refresh settle: the next API call refreshes the token too, and two refreshes
  // at once revoke each other and end the session (the page then shows "Unauthorized" on the sign-in screen).
  // Leaving at once could abort the app's refresh half way (new tokens issued, never stored), so wait for it first.
  await page.waitForTimeout(6_000);
  await page.waitForLoadState("networkidle").catch(() => undefined);
  await page.goto("about:blank");
  await page.waitForTimeout(3_000);
  return { added };
}
