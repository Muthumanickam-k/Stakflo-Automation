import { expect, type Locator, type Page } from "@playwright/test";

/** The invite link (`/vendor/verify-link`) and the registration form it leads to (`/registration`). */
export class VendorRegistrationPage {
  readonly name: Locator;
  readonly password: Locator;
  readonly confirmPassword: Locator;
  readonly registerButton: Locator;

  constructor(readonly page: Page) {
    this.name = page.locator("#name");
    this.password = page.locator("#password");
    this.confirmPassword = page.locator("#confirm_password");
    this.registerButton = page.getByRole("button", { name: "Register", exact: true });
  }

  async openInvite(link: string): Promise<void> {
    await this.page.goto(link);
    await expect(this.registerButton).toBeVisible({ timeout: 30_000 });
  }

  async submit(password: string, confirm = password): Promise<void> {
    await this.password.fill(password);
    await this.confirmPassword.fill(confirm);
    await this.registerButton.click();
  }
}
