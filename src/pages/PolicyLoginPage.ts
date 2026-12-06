import { expect, type Locator, type Page } from "@playwright/test";
import { reserveAuthSlot } from "../auth/authThrottle";

/** `/policy-login` (email only) and `/policy-login/verify-otp` (six-digit code sent by email). */
export class PolicyLoginPage {
  static readonly OTP_URL = /\/policy-login\/verify-otp/;

  readonly email: Locator;
  readonly continueButton: Locator;
  /** Shown first when the employee's organization has SSO. */
  readonly useEmailCodeButton: Locator;
  readonly verifyButton: Locator;

  constructor(readonly page: Page) {
    this.email = page.locator("#email");
    this.continueButton = page.getByRole("button", { name: "Continue", exact: true });
    this.useEmailCodeButton = page.getByRole("button", { name: "Use email code instead" });
    this.verifyButton = page.getByRole("button", { name: "Verify OTP" });
  }

  /** Enters the email and stops on the code page, after the app has sent the OTP. */
  async requestOtp(email: string): Promise<void> {
    await this.page.goto("/policy-login");
    await this.email.fill(email);
    await reserveAuthSlot(this.page.context(), "employee/check-email");
    await this.continueButton.click();
    const otpPage = this.verifyButton;
    await expect(otpPage.or(this.useEmailCodeButton).first()).toBeVisible({ timeout: 30_000 });
    if (await this.useEmailCodeButton.isVisible()) await this.useEmailCodeButton.click();
    await expect(this.page).toHaveURL(PolicyLoginPage.OTP_URL);
  }
}
