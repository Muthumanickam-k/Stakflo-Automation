import { expect, type Locator, type Page } from "@playwright/test";

/** /audits/active-audits: one card per audit ("<framework> - <title>"), search box, per-card actions menu. */
export class ActiveAuditsPage {
  readonly search: Locator;
  readonly empty: Locator;
  constructor(readonly page: Page) {
    this.search = page.getByPlaceholder("Search by audit title");
    this.empty = page.getByText("No active audits found.");
  }

  async open(): Promise<this> {
    await this.page.goto("/audits/active-audits");
    await expect(this.search).toBeVisible({ timeout: 30_000 });
    return this;
  }

  /** The card of an audit, found by its title. The list sits inside an outer card too, so take the innermost match. */
  card(title: string): Locator {
    return this.page.locator('[data-slot="card"]').filter({ has: this.page.getByRole("heading", { name: title }) }).last();
  }

  /** The list only searches from 3 characters, after a short delay. */
  async searchFor(text: string): Promise<void> {
    await this.search.fill(text);
  }

  /** Audit actions -> Delete Audit -> Delete. */
  async deleteAudit(title: string): Promise<void> {
    await this.card(title).getByRole("button", { name: "Audit actions" }).click();
    await this.page.getByRole("menuitem", { name: "Delete Audit" }).click();
    const dialog = this.page.getByRole("dialog").filter({ hasText: "Delete Audit" });
    await expect(dialog).toContainText(title);
    await dialog.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(dialog).toBeHidden();
  }
}
