import * as fs from "node:fs";
import * as path from "node:path";
import { loginUi, MANUAL_OTP_TIMEOUT_MS, manualOtpEnabled } from "../../src/auth/login";
import { settleAndSave } from "../../src/auth/sessions";
import { ApiClient } from "../../src/api/ApiClient";
import { env } from "../../src/config/env";
import { PORTALS } from "../../src/config/portals";
import { findUser, getUser, type RoleKey } from "../../src/config/users";
import { expect, test } from "../../src/fixtures/test";
import { LoginPage } from "../../src/pages/LoginPage";

/**
 * Auth flow of every portal, one identity each:
 *   login  -> lands in the portal, HttpOnly cookies, session accepted by the API, saved to .auth/
 *   wrong password -> refused (password portals)
 *   signed out     -> a protected page asks for a login
 *
 *   npm run test:auth:portals   admin, vendor, auditor
 *   npm run test:auth:policy    policy portal: type the emailed OTP into the browser
 */
const CASES: { role: RoleKey; protectedPath: string; loginApi?: RegExp }[] = [
  { role: "admin", protectedPath: "/dashboard", loginApi: /\/api\/login$/ },
  { role: "vendor", protectedPath: "/tprm-assessment-list", loginApi: /\/api\/vendor\/login$/ },
  { role: "external_auditor", protectedPath: "/audits/active-audits", loginApi: /\/api\/auditor\/login$/ },
  { role: "employee", protectedPath: "/policy-dashboard" },
];

for (const { role, protectedPath, loginApi } of CASES) {
  test.describe(`${role} portal auth @auth @portal`, () => {
    test(`AUTH-001 ${role}: login reaches the portal and saves the session @p0 @smoke`, async ({ page, context }) => {
      test.skip(!findUser(role), `USER_${role.toUpperCase()}_* not configured`);
      const user = getUser(role);
      const portal = PORTALS[user.portal];
      if (portal.flow === "email-otp") {
        test.skip(!manualOtpEnabled(), "needs a person to type the OTP: npm run test:auth:policy");
        test.setTimeout(MANUAL_OTP_TIMEOUT_MS + 60_000);
      }

      await loginUi(page, user);
      await expect(page).toHaveURL(portal.landing);

      for (const name of ["access_token", "refresh_token"]) {
        const cookie = (await context.cookies()).find((c) => c.name === name);
        expect.soft(cookie?.httpOnly, `${name} cookie must exist and be HttpOnly`).toBe(true);
      }

      // Saved where the session manager looks, so `test.use({ role })` reuses it.
      const file = path.join(env.authDir, "worker-0", `${role}.json`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      await settleAndSave(context, file);

      const probe = await new ApiClient(context.request, user.portal, user.orgDomain).get(portal.probe, { noRefresh: true });
      expect(probe.status, `GET ${portal.probe}`).toBe(200);
    });

    if (loginApi) {
      test(`AUTH-002 ${role}: wrong password is refused @p0 @negative`, async ({ page }) => {
        test.skip(!findUser(role), `USER_${role.toUpperCase()}_* not configured`);
        const user = getUser(role);
        const loginPath = PORTALS[user.portal].loginPath as "/login" | "/tprm-login" | "/auditor-login";
        const login = await new LoginPage(page, loginPath).open();
        const response = page.waitForResponse((r) => loginApi.test(r.url()) && r.request().method() === "POST", { timeout: 90_000 });
        await login.login(user.email, `${user.password}-wrong`);
        expect((await response).status()).toBeGreaterThanOrEqual(400);
        await expect(page).toHaveURL(new RegExp(`${loginPath}$`));
      });
    }

    test(`AUTH-003 ${role}: signed out, ${protectedPath} asks for a login @p1`, async ({ page }) => {
      await page.goto(protectedPath);
      await expect(page).toHaveURL(/login$/);
    });
  });
}
