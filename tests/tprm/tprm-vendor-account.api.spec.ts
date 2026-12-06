import { apiLogin } from "../../src/auth/apiAuth";
import { expect, test } from "../../src/fixtures/tprm";
import { mailboxConfigured, waitForMailLink } from "../../src/mail/mailbox";
import { completeInvite, INVITE_LINK, inviteVendor, registerVendor, RESET_LINK, signInVendor, tokenOf, vendorUser } from "../../src/tprm/registeredVendor";
import { strongPassword } from "../../src/utils/data";

/** Invite re-use and password flows. Every test uses its own throwaway vendor and sends real mail. */
test.describe("TPRM vendor account @tprm @sendsmail", () => {
  test.skip(!mailboxConfigured(), "needs the test mailbox");
  test.describe.configure({ timeout: 8 * 60_000 });

  const canLogin = (anonApi: any, email: string, password: string) =>
    anonApi.post("/vendor/login", { email, password }, { noRefresh: true });

  test("TPRM-INV-001 re-added vendor accepts the invite and keeps their password @p1", async ({ vendorAdmin, anonApi, cleanup }) => {
    const first = await registerVendor(vendorAdmin, anonApi, cleanup, "again");
    expect((await vendorAdmin.remove(first.vendor.id)).status, "remove").toBe(200);

    await vendorAdmin.createAndFind(first.payload);
    const link = await waitForMailLink(first.email, INVITE_LINK, 3 * 60_000, [first.link]);
    const accept = await anonApi.post("/vendor/register/complete", { token: tokenOf(link) }, { noRefresh: true });
    expect(accept.status, `accept without a password: ${accept.message}`).toBe(200);
    expect((await canLogin(anonApi, first.email, first.password)).status, "old password still works").toBe(200);
  });

  test("TPRM-INV-002 after a resend the old invite link stops working @p1 @negative", async ({ vendorAdmin, anonApi, cleanup }) => {
    const invited = await inviteVendor(vendorAdmin, cleanup, "resend");
    expect((await vendorAdmin.resendInvite(invited.vendor.id)).status, "resend").toBe(200);
    const newer = await waitForMailLink(invited.email, INVITE_LINK, 3 * 60_000, [invited.link]);

    const old = await completeInvite(anonApi, tokenOf(invited.link), strongPassword());
    expect.soft(old.status, `old link: ${old.message}`).toBe(400);
    if (old.status !== 200) {
      const res = await completeInvite(anonApi, tokenOf(newer), strongPassword());
      expect(res.status, `new link: ${res.message}`).toBe(200);
    }
  });

  test("TPRM-PWD-001 forgot password: reset from the email, once only @p0", async ({ vendorAdmin, anonApi, cleanup }) => {
    const v = await registerVendor(vendorAdmin, anonApi, cleanup, "forgot");
    const asked = await anonApi.post("/vendor/forgot-password", { email: v.email }, { noRefresh: true });
    expect(asked.status, asked.message).toBe(200);

    const token = tokenOf(await waitForMailLink(v.email, RESET_LINK));
    const password = strongPassword();
    const reset = () => anonApi.post("/vendor/forgot-password/update", { token, password, password_confirmation: password }, { noRefresh: true });
    expect((await reset()).status, "reset").toBe(200);
    expect.soft((await canLogin(anonApi, v.email, v.password)).status, "old password refused").toBe(401);
    expect.soft((await canLogin(anonApi, v.email, password)).status, "new password works").toBe(200);
    expect.soft((await reset()).status, "the reset link works once").toBe(400);
  });

  test("TPRM-PWD-002 change password checks the current one and ends other sessions @p0", async ({ vendorAdmin, anonApi, cleanup }) => {
    const v = await registerVendor(vendorAdmin, anonApi, cleanup, "change");
    const mine = await signInVendor(v.email, v.password, cleanup);
    const elsewhere = await apiLogin(vendorUser(v.email, v.password));
    cleanup.add("close second session", () => elsewhere.context.dispose());

    const next = strongPassword();
    const change = (current: string, password: string, confirm = password) =>
      mine.api.post("/vendor/change-password", { current_password: current, new_password: password, confirm_password: confirm }, { noRefresh: true });

    expect.soft((await change(`${v.password}x`, next)).status, "wrong current password").toBe(401);
    expect.soft((await change(v.password, next, `${next}x`)).status, "mismatch").toBe(422);
    expect.soft((await change(v.password, "short")).status, "weak password").toBe(422);

    const done = await change(v.password, next);
    expect(done.status, done.message).toBe(200);
    expect.soft((await elsewhere.api.get("/vendor/get-profile", { noRefresh: true })).status, "other session ended").toBe(401);
    expect.soft((await canLogin(anonApi, v.email, v.password)).status, "old password refused").toBe(401);
    expect.soft((await canLogin(anonApi, v.email, next)).status, "new password works").toBe(200);
  });
});
