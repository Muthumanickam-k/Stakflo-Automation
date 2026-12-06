import { expect, type Locator, type Page } from "@playwright/test";

/** /policies/library: template table (Name, Description, Framework, Action: Add or Added), search and filters. */
export class PolicyLibraryPage {
  readonly search: Locator;
  readonly filterButton: Locator;
  readonly clearAll: Locator;
  readonly rows: Locator;

  constructor(readonly page: Page) {
    this.search = page.getByPlaceholder("Search by name");
    this.filterButton = page.getByRole("button", { name: /^(Open|Close) filter$/ });
    this.clearAll = page.getByRole("button", { name: "Clear all" });
    // A template row has the View button; the empty table has one "No policies found." row without it.
    this.rows = page.getByRole("row").filter({ has: page.getByRole("button", { name: "View" }) });
  }

  async open(): Promise<this> {
    await this.page.goto("/policies/library");
    await expect(this.search).toBeVisible({ timeout: 30_000 });
    // The library keeps the last search and filters between visits and puts them back a moment after the page loads:
    // wait until the table has settled (rows or the empty message), then clear them and wait for the full list.
    await expect(this.rows.first().or(this.page.getByText("No policies found."))).toBeVisible({ timeout: 30_000 });
    await this.page.waitForTimeout(500);
    if ((await this.search.inputValue()) !== "") await this.search.fill("");
    if (await this.clearAll.isVisible()) await this.clearAll.click();
    await expect(this.rows.first()).toBeVisible({ timeout: 30_000 });
    return this;
  }

  /** Library rows only (the header row has no cells; an empty table shows one "No data" row). */
  row(title: string): Locator {
    return this.rows.filter({ hasText: title });
  }

  /** Filter menu -> a section (Framework or Status) -> tick an option. */
  async filter(section: "Framework" | "Status", option: string): Promise<void> {
    if (!(await this.page.getByRole("button", { name: new RegExp(`^${section}`) }).isVisible())) await this.filterButton.click();
    await this.page.getByRole("button", { name: new RegExp(`^${section}`) }).click();
    await this.page.getByText(option, { exact: true }).last().click();
    await this.page.keyboard.press("Escape");
  }
}
