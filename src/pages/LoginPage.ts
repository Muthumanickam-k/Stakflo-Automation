import { expect, type Locator, type Page } from "@playwright/test";
import { reserveAuthSlot } from "../auth/authThrottle";

/**
 * Two-step email -> password login form. The admin (`/login`), vendor (`/tprm-login`) and
 * auditor (`/auditor-login`) portals share this markup: `#email`, "Continue", `#password`, "Sign in".
 */
export class LoginPage {
  readonly email: Locator;
  readonly continueButton: Locator;
  readonly password: Locator;
  /** Shown instead of the password field when the account also has SSO (Microsoft/Google). */
  readonly usePasswordButton: Locator;
  readonly signInButton: Locator;
  /** Server-side error under the form (`#api-error` on the admin portal). */
  readonly apiError: Locator;

  constructor(
    readonly page: Page,
    readonly path: "/login" | "/tprm-login" | "/auditor-login" = "/login",
  ) {
    this.email = page.locator("#email");
    this.continueButton = page.getByRole("button", { name: "Continue", exact: true });
    this.password = page.locator("#password");
    this.usePasswordButton = page.getByText("Use password instead", { exact: true });
    this.signInButton = page.getByRole("button", { name: "Sign in", exact: true });
    this.apiError = page.locator("#api-error");
  }

  /** Throttle bucket prefix of this portal's API routes. */
  private get apiPrefix(): string {
    return { "/login": "", "/tprm-login": "vendor/", "/auditor-login": "auditor/" }[this.path];
  }

  async open(): Promise<this> {
    await this.page.goto(this.path);
    await expect(this.email).toBeVisible();
    return this;
  }

  async submitEmail(email: string): Promise<void> {
    await this.email.fill(email);
    // Vendor/auditor check-email is throttled; admin /check-email is not.
    if (this.path !== "/login") await reserveAuthSlot(this.page.context(), `${this.apiPrefix}check-email`);
    await this.continueButton.click();
  }

  /** Reserves the throttle slot first, so assertions after the click don't time out while it queues. */
  async submitPassword(password: string): Promise<void> {
    await expect(this.password.or(this.usePasswordButton).first()).toBeVisible();
    if (await this.usePasswordButton.isVisible()) await this.usePasswordButton.click();
    await expect(this.password).toBeVisible();
    await this.password.fill(password);
    await reserveAuthSlot(this.page.context(), `${this.apiPrefix}login`);
    await this.signInButton.click();
  }

  async login(email: string, password: string): Promise<void> {
    await this.submitEmail(email);
    await this.submitPassword(password);
  }
}
