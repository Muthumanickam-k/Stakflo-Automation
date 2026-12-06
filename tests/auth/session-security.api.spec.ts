import { request as playwrightRequest } from "@playwright/test";
import { ApiClient } from "../../src/api/ApiClient";
import { apiLogin, AUTH_API } from "../../src/auth/apiAuth";
import { PORTALS } from "../../src/config/portals";
import { findUser, getUser, type RoleKey } from "../../src/config/users";
import { expect, test } from "../../src/fixtures/test";

/** Cookie hardening and server-side logout, on a private session per portal. */
const ROLES_UNDER_TEST: RoleKey[] = ["admin", "vendor", "external_auditor"];
const DAY = 86_400;

for (const role of ROLES_UNDER_TEST) {
  test(`AUTH-022 ${role}: session cookies are hardened and logout revokes them @auth @security @api @p0 @smoke`, async () => {
    test.skip(!findUser(role), `USER_${role.toUpperCase()}_* not configured`);
    test.setTimeout(240_000);
    const user = getUser(role);
    const { api, context, response } = await apiLogin(user);
    const state = await context.storageState();
    const cookies = state.cookies.filter((c) => ["access_token", "refresh_token"].includes(c.name));

    await test.step("cookie flags and lifetime", async () => {
      expect(cookies.map((c) => c.name).sort()).toEqual(["access_token", "refresh_token"]);
      const now = Date.now() / 1000;
      for (const cookie of cookies) {
        expect.soft(cookie.httpOnly, `${cookie.name} HttpOnly`).toBe(true);
        expect.soft(cookie.secure, `${cookie.name} Secure`).toBe(true);
        expect.soft(["Lax", "Strict"], `${cookie.name} SameSite=${cookie.sameSite}`).toContain(cookie.sameSite);
        const maxLifetime = cookie.name === "access_token" ? DAY : 7 * DAY;
        expect.soft(cookie.expires - now, `${cookie.name} lifetime (seconds)`).toBeLessThanOrEqual(maxLifetime + 300);
        expect.soft(JSON.stringify(response.body), `${cookie.name} must not be in the response body`).not.toContain(cookie.value);
      }
      expect.soft(response.headers["cache-control"] ?? "", "login response must not be cached").toMatch(/no-store|no-cache/);
    });

    await test.step("logout revokes the pair server-side", async () => {
      expect((await api.get(PORTALS[user.portal].probe, { noRefresh: true })).status, "before logout").toBe(200);
      const out = await api.post(AUTH_API[user.portal].logout, {}, { noRefresh: true });
      expect(out.status, `logout: ${out.message}`).toBe(200);

      const replay = await playwrightRequest.newContext({ storageState: state });
      const stolen = new ApiClient(replay, user.portal, user.orgDomain);
      expect.soft((await stolen.get(PORTALS[user.portal].probe, { noRefresh: true })).status, "old access token").toBe(401);
      expect.soft(await stolen.refresh(), "old refresh token").toBe(false);
      await replay.dispose();
    });
    await context.dispose();
  });
}

test.describe("Change password @auth @security @api", () => {
  test.use({ role: "admin" });

  // Neither request can succeed, so the account's password is never changed.
  test("AUTH-023 change password needs the current password and a strong new one @p0 @negative", async ({ api }) => {
    const wrongCurrent = await api.post("/user/change-password", {
      current_password: "Not-The-Current-1!",
      new_password: "Zq#7-another-Long-Phrase-e2e",
      new_password_confirmation: "Zq#7-another-Long-Phrase-e2e",
    });
    expect.soft(wrongCurrent.status, `wrong current password: ${wrongCurrent.message}`).toBe(422);

    const weak = await api.post("/user/change-password", {
      current_password: "Not-The-Current-1!",
      new_password: "short",
      new_password_confirmation: "short",
    });
    expect.soft(weak.status, `weak new password: ${weak.message}`).toBe(422);
  });
});
