import { deleteMailFor, mailAlias, mailboxConfigured, waitForMailLink } from "../../src/mail/mailbox";
import { expect, test } from "../../src/fixtures/tprm";
import { LoginPage } from "../../src/pages/LoginPage";
import { VendorRegistrationPage } from "../../src/pages/tprm/VendorRegistrationPage";
import { strongPassword, uniqueName } from "../../src/utils/data";

/**
 * New vendor, end to end: admin adds them, the invite arrives in the test mailbox, they register
 * and sign in. A fresh "+" alias each run, because removing a vendor keeps its login account.
 * Sends real mail. The vendor and the mail are removed afterwards.
 */
test.describe("TPRM vendor registration @tprm @sendsmail", () => {
  test.skip(!mailboxConfigured(), "TEST_MAIL_USER / TEST_MAIL_APP_PASSWORD not configured");
  test.skip(process.env.TPRM_ALLOW_EMAILS === "false", "TPRM_ALLOW_EMAILS=false");

  test("TPRM-REG-001 invited vendor registers from the email and signs in @p0 @smoke", async ({ page, anonApi, createVendor, cleanup }) => {
    test.setTimeout(8 * 60_000);
    const email = mailAlias(uniqueName("reg").toLowerCase());
    const password = strongPassword();

    await createVendor("reg", { email });
    cleanup.add(`delete mail for ${email}`, () => deleteMailFor(email));

    const link = await test.step("invite email arrives", () => waitForMailLink(email, /\/vendor\/verify-link\?_token=/));
    const token = new URL(link).searchParams.get("_token")!;
    const form = new VendorRegistrationPage(page);

    await test.step("link opens the registration form", async () => {
      await form.openInvite(link);
    });

    await test.step("weak and mismatched passwords are refused", async () => {
      await form.submit("short");
      await expect.soft(page, "weak password stays on the form").toHaveURL(/\/registration/);
      await form.submit(password, `${password}x`);
      await expect.soft(page.getByText("Passwords must match")).toBeVisible();
      const weak = await anonApi.post("/vendor/register/complete", { token, name: "E2E Vendor", password: "short", password_confirmation: "short" });
      expect.soft(weak.status, `server side: ${weak.message}`).toBe(422);
    });

    await test.step("register and sign in", async () => {
      await form.submit(password);
      await expect(page).toHaveURL(/\/tprm-login/);
      const login = new LoginPage(page, "/tprm-login");
      await login.login(email, password);
      await expect(page).toHaveURL(/\/tprm-(profile|select-provider|assessment-list|assessment-questions)/);
    });

    await test.step("the invite cannot be used again", async () => {
      const next = strongPassword();
      const again = await anonApi.post("/vendor/register/complete", { token, name: "E2E Vendor", password: next, password_confirmation: next });
      expect(again.status, again.message).toBe(400);
    });
  });
});
