import { expect, type Locator, type Page } from "@playwright/test";
import { reserveAuthSlot } from "../auth/authThrottle";
import { freshTotp, secondsLeftInStep } from "../auth/totp";

/** `/authentication/mfa-verify` — six-digit TOTP (input-otp renders one real input). */
export class MfaPage {
  static readonly URL = /\/authentication\/mfa-verify/;
  static readonly QR_URL = /\/authentication\/mfa-scan-qr-code/;

  readonly codeInput: Locator;
  readonly verifyButton: Locator;

  constructor(readonly page: Page) {
    this.codeInput = page
      .locator('input[autocomplete="one-time-code"], input[inputmode="numeric"]')
      .first();
    this.verifyButton = page.getByRole("button", { name: "Verify", exact: true });
  }

  async waitForPage(): Promise<"verify" | "qr"> {
    await this.page.waitForURL(new RegExp(`${MfaPage.URL.source}|${MfaPage.QR_URL.source}`));
    return MfaPage.QR_URL.test(this.page.url()) ? "qr" : "verify";
  }

  /** Types the code. The page auto-submits once all six digits are present — never click Verify too. */
  async enterCode(code: string): Promise<void> {
    await expect(this.codeInput).toBeVisible();
    await this.codeInput.fill(code);
  }

  /**
   * Submits the current code. A code works only once and can straddle a 30 s boundary, so a 400 is
   * retried once with the next step's code.
   */
  async submitValidCode(secret: string) {
    let response = await this.submitCode(() => freshTotp(secret));
    if (response.status() === 400) {
      await this.codeInput.fill("");
      await new Promise((resolve) => setTimeout(resolve, secondsLeftInStep() * 1000 + 500));
      response = await this.submitCode(() => freshTotp(secret));
    }
    return response;
  }

  /**
   * Reserves an auth-throttle slot (may wait up to a minute), THEN computes the code and submits it,
   * so the code is always fresh when it reaches the backend. Returns the /verify-2fa response.
   */
  async submitCode(code: () => string | Promise<string>) {
    await reserveAuthSlot(this.page.context(), "verify-2fa");
    const response = this.page.waitForResponse(
      (r) => r.url().includes("/verify-2fa") && r.request().method() === "POST",
    );
    await this.enterCode(await code());
    return response;
  }
}
