import { expect, type Page } from "@playwright/test";
import { env } from "../config/env";
import type { TestUser } from "../config/users";
import { loginPasswordPortalUi } from "../auth/login";
import { deleteMailFor, mailAlias, mailboxConfigured, waitForMailLink } from "../mail/mailbox";
import type { Cleanup } from "../fixtures/cleanup";
import { strongPassword } from "../utils/data";

/** The link in the invite mail sent to an external auditor. */
export const AUDITOR_INVITE_LINK = /\/auditor\/verify-link/;

export const auditorUser = (email: string, password: string): TestUser => ({
  role: "external_auditor",
  portal: "audit",
  email,
  password,
  orgDomain: env.orgDomain,
});

/** A new external auditor address on the test mailbox (every test gets its own "+" alias). */
export function newAuditorEmail(tag: string, cleanup: Cleanup): string {
  const email = mailAlias(tag.toLowerCase());
  cleanup.add(`delete mail for ${email}`, () => deleteMailFor(email));
  return email;
}

export const canRegisterAuditors = () => mailboxConfigured();

/**
 * Completes an invited auditor's registration on screen (invite mail -> link -> name and password), then signs in
 * on the auditor portal with a fresh browser page. Returns the signed-in page.
 */
export async function registerAndSignIn(page: Page, email: string): Promise<{ password: string }> {
  const link = await waitForMailLink(email, AUDITOR_INVITE_LINK);
  const password = strongPassword();
  await page.goto(link);
  await expect(page.getByPlaceholder("Name")).toBeVisible({ timeout: 45_000 });
  await page.getByPlaceholder("Name").fill("E2E Second Auditor");
  await page.locator('input[name="password"]').fill(password);
  await page.locator('input[name="confirm_password"]').fill(password);
  await page.getByRole("button", { name: "Register" }).click();
  await expect(page).toHaveURL(/auditor-login/, { timeout: 45_000 });
  await loginPasswordPortalUi(page, auditorUser(email, password));
  return { password };
}
