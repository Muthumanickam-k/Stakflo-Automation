import { expect, type Locator, type Page } from "@playwright/test";

export type PolicyStatusLabel = "Published" | "In Review" | "Draft" | "Expired" | "Archived" | "Rejected";

/** /policies/all-policies: search, status filter and the create menu. */
export class PolicyListPage {
  readonly search: Locator;
  readonly createButton: Locator;
  readonly filterButton: Locator;
  readonly clearAll: Locator;

  constructor(readonly page: Page) {
    this.search = page.getByPlaceholder("Search by name");
    this.createButton = page.getByRole("button", { name: "Create Policy" });
    this.filterButton = page.getByRole("button", { name: /^(Open|Close) filter$/ });
    this.clearAll = page.getByRole("button", { name: "Clear all" });
  }

  async open(): Promise<this> {
    await this.page.goto("/policies/all-policies");
    await expect(this.search).toBeVisible({ timeout: 30_000 });
    // The list keeps its last search and filters between visits and puts them back a moment after the page loads
    // (filters are toggles: a leftover chip would be switched off, not on). Let the list settle, then start clean.
    await expect(this.page.getByRole("row").nth(1).or(this.page.getByText("No data found")).first()).toBeVisible({ timeout: 30_000 });
    await this.page.waitForTimeout(500);
    if (await this.clearAll.isVisible()) await this.clearAll.click();
    if ((await this.search.inputValue()) !== "") await this.search.fill("");
    return this;
  }

  row(title: string): Locator {
    return this.page.getByRole("row").filter({ hasText: title });
  }

  async searchFor(text: string): Promise<void> {
    const loaded = this.page.waitForResponse((r) => r.url().includes("/policies?"), { timeout: 20_000 });
    await this.search.fill(text);
    await loaded;
  }

  async filterByStatus(status: PolicyStatusLabel): Promise<void> {
    await this.filterButton.click();
    await this.page.getByRole("button", { name: /^Status/ }).click();
    await this.page.getByText(status, { exact: true }).last().click();
    await this.page.keyboard.press("Escape");
  }

  async openCreateMenu(): Promise<{ ai: Locator; importPolicies: Locator }> {
    await this.createButton.click();
    return {
      ai: this.page.getByRole("menuitem", { name: "Create new policy using Stakflo AI" }),
      importPolicies: this.page.getByRole("menuitem", { name: "Import policies" }),
    };
  }

  /** Filter menu -> Approvers or Frameworks -> tick one entry. */
  async filterBy(group: "Approvers" | "Frameworks", name?: string): Promise<boolean> {
    await this.filterButton.click();
    await this.page.getByRole("button", { name: new RegExp(`^${group}`) }).click();
    const box = this.page.getByRole("searchbox", { name: /^Search (approvers|frameworks)/i });
    await expect(box).toBeVisible();
    if (name) await box.fill(name);
    const option = name
      ? this.page.locator("label").filter({ hasText: name }).first()
      : box.locator("xpath=ancestor::div[.//label][1]").locator("label").first();
    const found = await option.waitFor({ timeout: 10_000 }).then(() => true, () => false);
    if (found) await option.click();
    await this.page.keyboard.press("Escape");
    return found;
  }
}
