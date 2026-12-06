import { expect, type Page } from "@playwright/test";
import { PORTALS } from "../config/portals";
import type { TestUser } from "../config/users";
import { LoginPage } from "../pages/LoginPage";
import { MfaPage } from "../pages/MfaPage";
import { PolicyLoginPage } from "../pages/PolicyLoginPage";
import { mailboxConfigured, waitForMailCode } from "../mail/mailbox";

/** Clicks the organization card whose text contains the user's org domain. */
async function selectOrganizationIfAsked(page: Page, user: TestUser): Promise<void> {
  const { selectOrgPath } = PORTALS[user.portal];
  if (!selectOrgPath.test(new URL(page.url()).pathname)) return;
  await page.getByRole("button").filter({ hasText: user.orgDomain }).first().click();
  await page.waitForURL((url) => !selectOrgPath.test(url.pathname));
}

/** Admin portal: email -> password -> TOTP (rate-limited across workers). */
export async function loginAdminUi(page: Page, user: TestUser): Promise<void> {
  if (!user.totpSecret) throw new Error(`User ${user.email} has no TOTP secret configured.`);
  const login = await new LoginPage(page, "/login").open();
  await login.login(user.email, user.password);

  const mfa = new MfaPage(page);
  const step = await mfa.waitForPage();
  if (step === "qr") {
    throw new Error(
      `${user.email} has not enrolled MFA yet (landed on the QR page). Enrol once manually and ` +
        `put the authenticator secret in USER_${user.role.toUpperCase()}_TOTP.`,
    );
  }

  const response = await mfa.submitValidCode(user.totpSecret);
  if (!response.ok()) {
    throw new Error(`verify-2fa failed for ${user.email}: HTTP ${response.status()} ${await response.text()}`);
  }
  await page.waitForURL((url) => !/\/(login|authentication)\b/.test(url.pathname), { timeout: 30_000 });
  await selectOrganizationIfAsked(page, user);

  const path = new URL(page.url()).pathname;
  if (/\/(initial-setup|compliance-onboarding)/.test(path)) {
    throw new Error(
      `${user.email} landed on ${path}: the test organization "${user.orgDomain}" has not finished onboarding.`,
    );
  }
}

/** Vendor (`/tprm-login`) and auditor (`/auditor-login`) portals: email -> password. */
export async function loginPasswordPortalUi(page: Page, user: TestUser): Promise<void> {
  const { loginPath, landing } = PORTALS[user.portal];
  const login = await new LoginPage(page, loginPath as "/tprm-login" | "/auditor-login").open();
  await login.login(user.email, user.password);
  await page.waitForURL(landing, { timeout: 30_000 });
  await selectOrganizationIfAsked(page, user);
}

/** How long a person has to type the emailed code. */
export const MANUAL_OTP_TIMEOUT_MS = 5 * 60_000;
export const manualOtpEnabled = () => process.env.MANUAL_OTP === "true";

/** Policy portal: email -> OTP typed by a person into the visible browser (the page submits itself). */
export async function loginPolicyUi(page: Page, user: TestUser): Promise<void> {
  if (mailboxConfigured() && !manualOtpEnabled()) {
    // The code is read from the test mailbox (the employee's address must deliver to it).
    const startedAt = new Date();
    await new PolicyLoginPage(page).requestOtp(user.email);
    const code = await waitForMailCode(user.email, startedAt);
    // The digit boxes are drawn; the real <input data-input-otp> lies over them and takes the clicks and the typing.
    const otpInput = page.locator("input[data-input-otp]");
    await otpInput.click();
    await otpInput.pressSequentially(code, { delay: 50 });
    await page.getByRole("button", { name: "Verify OTP" }).click();
    await page.waitForURL(PORTALS.policy.landing, { timeout: 60_000 });
    await selectOrganizationIfAsked(page, user);
    return;
  }
  if (!manualOtpEnabled()) {
    throw new Error("Policy-portal login needs the emailed OTP. Run `npm run test:auth:policy` and type it in the browser.");
  }
  await new PolicyLoginPage(page).requestOtp(user.email);
  console.log(`\n>>> OTP sent to ${user.email}. Type it in the browser window (5 minutes).\n`);
  await page.waitForURL(PORTALS.policy.landing, { timeout: MANUAL_OTP_TIMEOUT_MS });
  await selectOrganizationIfAsked(page, user);
}

export async function loginUi(page: Page, user: TestUser): Promise<void> {
  switch (PORTALS[user.portal].flow) {
    case "password-totp":
      return loginAdminUi(page, user);
    case "password":
      return loginPasswordPortalUi(page, user);
    case "email-otp":
      return loginPolicyUi(page, user);
  }
}

/** Asserts the browser is on an authenticated page of the user's portal. */
export async function expectLoggedIn(page: Page, user: TestUser): Promise<void> {
  await expect(page).toHaveURL(PORTALS[user.portal].landing);
}
