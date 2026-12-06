import { expect, type Locator, type Page } from "@playwright/test";

/** Layout chrome shared by admin-portal pages: sidebar, user menu, access-denied states. */
export class AppShell {
  readonly sidebar: Locator;
  readonly sidebarContent: Locator;
  readonly userMenuButton: Locator;
  /** Both access-denied renderings (full-page `UnauthorizedPage` and in-layout `UnauthorizedContent`). */
  readonly unauthorized: Locator;
  readonly pageNotFound: Locator;

  constructor(readonly page: Page) {
    this.sidebar = page.locator('[data-sidebar="sidebar"]').first();
    this.sidebarContent = page.locator('[data-sidebar="content"]').first();
    this.userMenuButton = page.locator('[data-sidebar="footer"] [data-sidebar="menu-button"]').first();
    this.unauthorized = page.getByRole("heading", { name: "Unauthorized", exact: true });
    this.pageNotFound = page.getByRole("heading", { name: /not found/i });
  }

  /** Top-level sidebar entry by its visible label. */
  navItem(label: string): Locator {
    return this.sidebarContent.locator('[data-sidebar="menu-button"]').filter({
      has: this.page.getByText(label, { exact: true }),
    });
  }

  async waitForReady(): Promise<void> {
    await expect(this.sidebarContent).toBeVisible();
    // The menu is empty until GET /me resolves; wait for at least one entry.
    await expect(this.sidebarContent.locator('[data-sidebar="menu-button"]').first()).toBeVisible();
  }

  async logout(): Promise<void> {
    await this.userMenuButton.click();
    await this.page.getByRole("menuitem", { name: "Log out" }).click();
    const confirm = this.page.getByRole("button", { name: /^(Yes|Log out|Logout)$/ });
    if (await confirm.isVisible({ timeout: 2_000 }).catch(() => false)) await confirm.click();
  }

  async expectUnauthorized(): Promise<void> {
    await expect(this.unauthorized).toBeVisible();
  }
}
