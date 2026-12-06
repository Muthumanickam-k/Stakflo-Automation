import { request as playwrightRequest } from "@playwright/test";
import { ApiClient } from "../../src/api/ApiClient";
import { env } from "../../src/config/env";
import { hasUser } from "../../src/config/users";
import { copyOfRoleSession, freshLogin, tamperCookies } from "../../src/fixtures/contexts";
import { expect, test } from "../../src/fixtures/test";
import { AppShell } from "../../src/pages";

test.describe("Session lifecycle @auth", () => {
  test("AUTH-016 logout clears the session and revokes the token server-side @p0 @smoke", async ({ browser }) => {
    test.skip(!hasUser("admin"), "USER_ADMIN_* not configured");
    const session = await freshLogin(browser, "admin");
    try {
      const shell = new AppShell(session.page);
      await shell.waitForReady();
      const cookiesBeforeLogout = await session.context.cookies();

      await shell.logout();
      await expect(session.page).toHaveURL(/\/login/);

      // Protected page now bounces to login.
      await session.page.goto("/dashboard");
      await expect(session.page).toHaveURL(/\/login/);

      // Replaying the pre-logout cookies must not work: the access token was revoked.
      const replay = await playwrightRequest.newContext({
        storageState: { cookies: cookiesBeforeLogout, origins: [] },
      });
      const me = await new ApiClient(replay).get("/me", { noRefresh: true });
      expect(me.status).toBe(401);
      await replay.dispose();
    } finally {
      await session.close();
    }
  });

  test("AUTH-017 logout-all ends every session of the user @p1", async ({ browser }) => {
    test.skip(!hasUser("auth_disposable"), "USER_AUTH_DISPOSABLE_* not configured (logout-all must not hit shared users)");
    const first = await freshLogin(browser, "auth_disposable");
    const second = await freshLogin(browser, "auth_disposable");
    try {
      const res = await first.page.request.post(`${env.apiUrl}/logout-all`, {
        headers: { Accept: "application/json", "domain-name": env.orgDomain },
      });
      expect(res.status()).toBe(200);

      const me = await second.page.request.get(`${env.apiUrl}/me`, {
        headers: { Accept: "application/json", "domain-name": env.orgDomain },
      });
      expect(me.status()).toBe(401);

      await second.page.goto("/dashboard");
      await expect(second.page).toHaveURL(/\/login/);
    } finally {
      await first.close();
      await second.close();
    }
  });

  test("AUTH-018 tampered access and refresh tokens end in the login page @p0 @negative", async ({ browser, sessions }) => {
    test.skip(!hasUser("admin"), "USER_ADMIN_* not configured");
    // Both cookies are tampered before the first navigation, so the copied real tokens are never
    // used (and never rotated) — the worker's cached session stays valid.
    const session = await copyOfRoleSession(browser, sessions, "admin");
    try {
      await tamperCookies(session.context, ["access_token", "refresh_token"]);
      const refresh = session.page.waitForResponse((r) => r.url().includes("/refresh-token"));
      await session.page.goto("/dashboard");
      expect((await refresh).status()).toBeGreaterThanOrEqual(400);
      await expect(session.page).toHaveURL(/\/login/);
    } finally {
      await session.close();
    }
  });

  test("AUTH-019 refresh rotates tokens and revokes the previous pair (why sessions are per worker) @p1 @api", async ({ browser }) => {
    test.skip(!hasUser("admin"), "USER_ADMIN_* not configured");
    const session = await freshLogin(browser, "admin");
    try {
      const original = (await session.context.cookies()).filter((c) => ["access_token", "refresh_token"].includes(c.name));
      await session.close(); // stop the SPA from refreshing behind our back

      const holderA = await playwrightRequest.newContext({ storageState: { cookies: original, origins: [] } });
      const apiA = new ApiClient(holderA);
      expect((await apiA.get("/me", { noRefresh: true })).status, "original pair works").toBe(200);

      // Consumer B refreshes using a copy of the same stored state.
      const holderB = await playwrightRequest.newContext({ storageState: { cookies: original, origins: [] } });
      const apiB = new ApiClient(holderB);
      expect(await apiB.refresh(), "refresh succeeds").toBe(true);
      expect((await apiB.get("/me", { noRefresh: true })).status, "rotated pair works").toBe(200);

      // Consumer A still holds the old pair: both are now revoked.
      expect((await apiA.get("/me", { noRefresh: true })).status, "old access token revoked").toBe(401);
      expect(await apiA.refresh(), "old refresh token revoked").toBe(false);

      await apiB.post("/logout", {});
      await holderA.dispose();
      await holderB.dispose();
    } finally {
      await session.close().catch(() => undefined);
    }
  });

  test.describe("with the worker session", () => {
    test.use({ role: "admin" });

    test("AUTH-020 an invalid access token is silently refreshed with a valid refresh token @p1", async ({ page, context, shell }) => {
      await tamperCookies(context, ["access_token"]);
      const refresh = page.waitForResponse((r) => r.url().includes("/refresh-token"));
      await page.goto("/dashboard");
      expect((await refresh).status()).toBe(200);
      await shell.waitForReady();
      await expect(page).toHaveURL(/\/dashboard/);
      // The context fixture persists the rotated cookies for the next test.
    });
  });

  test("AUTH-021 requests without the domain-name header are rejected @p1 @negative @api", async ({ apiAs }) => {
    test.skip(!hasUser("admin"), "USER_ADMIN_* not configured");
    const api = await apiAs("admin");
    const res = await api.get("/me", { domain: null, noRefresh: true });
    expect(res.status).toBe(400);
    expect(res.message).toBe("Invalid domain");
  });
});
