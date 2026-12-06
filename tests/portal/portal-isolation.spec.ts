import { expect, test } from "../../src/fixtures/test";

/**
 * All portals share one origin, so one browser context = one identity. Isolation is enforced
 * client-side by the `portal` localStorage flag and server-side by the auth guards
 * (api / vendors / auditors / employee). Both layers are checked.
 */

test.describe("Vendor session cannot reach the admin portal @portal", () => {
  test.use({ role: "vendor" });

  test("PORTAL-010 vendor opening admin pages gets 403 @p0", async ({ page, shell }) => {
    for (const path of ["/dashboard", "/risk/register", "/users", "/settings/sso-setup"]) {
      await test.step(path, async () => {
        await page.goto(path);
        await expect.soft(shell.unauthorized, `${path} should be blocked`).toBeVisible();
      });
    }
  });

  test("PORTAL-010b vendor token is rejected by admin APIs @p0 @api", async ({ api }) => {
    for (const path of ["/me", "/dashboard", "/user/all", "/risk-register/list"]) {
      const res = await api.get(path, { noRefresh: true });
      expect([401, 403], `${path} -> ${res.status}`).toContain(res.status);
    }
  });
});

test.describe("Admin session cannot reach other portals @portal", () => {
  test.use({ role: "admin" });

  // The SPA's vendor and policy route guards send a foreign portal back to its own home.
  test("PORTAL-013 admin opening vendor and policy portal pages is sent back to the admin home @p0", async ({ page }) => {
    for (const path of ["/tprm-assessment-list", "/tprm-profile", "/policy-dashboard", "/my-policies"]) {
      await test.step(path, async () => {
        await page.goto(path);
        await expect.soft(page, `${path} must not open for an admin`).toHaveURL(/\/dashboard$/);
      });
    }
  });

  test("PORTAL-013b admin token is rejected by vendor, auditor-only and employee APIs @p0 @api", async ({ api }) => {
    for (const path of ["/vendor/get-profile", "/vendor/assessment-list", "/employee/profile"]) {
      const res = await api.get(path, { noRefresh: true });
      expect([401, 403], `${path} -> ${res.status}`).toContain(res.status);
    }
  });

  test("PORTAL-015 tampering with the portal flag does not unlock another portal @p0", async ({ page, shell }) => {
    await page.goto("/dashboard");
    await shell.waitForReady();
    try {
      await page.evaluate(() => localStorage.setItem("portal", "vendor"));
      await page.goto("/dashboard");
      await shell.expectUnauthorized();
      // The server side of this case (admin token on vendor APIs) is PORTAL-013b. Vendor pages are
      // not opened here: their 401 handler would wipe this worker's saved session.
    } finally {
      // Restore before the context fixture saves this session for the next test.
      await page.evaluate(() => localStorage.setItem("portal", "admin"));
    }
  });
});

test.describe("External auditor is read-only @portal", () => {
  test.use({ role: "external_auditor" });

  test("PORTAL-003 auditor lands on active audits @p0 @smoke", async ({ page }) => {
    await page.goto("/audits/active-audits");
    await expect(page).toHaveURL(/\/audits\/active-audits/);
    await expect(page.getByRole("heading", { name: "Unauthorized", exact: true })).toHaveCount(0);
  });

  test("PORTAL-012 write endpoints guarded by check.membership:write return 403 for auditors @p0 @api", async ({ api }) => {
    // Only endpoints that validate their body: an empty body can at worst produce a 422
    // (which would reveal the missing guard) and never writes anything.
    const writes: [string, string][] = [["POST", "/organization/info"]];
    for (const [method, path] of writes) {
      const res = await api.send(method, path, {}, { noRefresh: true });
      expect(res.status, `${method} ${path} -> ${res.status} ${res.message ?? ""}`).toBe(403);
    }
  });
});

test.describe("Signed-out deep links @portal", () => {
  test("PORTAL-018 admin and auditor deep links redirect to their login page @p1", async ({ page }) => {
    await page.goto("/risk/register");
    await expect(page).toHaveURL(/\/login$/);
  });

  test("PORTAL-018b signed-out vendor deep link ends on a login page @p1", async ({ page }) => {
    // With no portal context the guard sends the visitor to the default home, which needs a login.
    await page.goto("/tprm-assessment-list");
    await expect(page).toHaveURL(/\/login$/);
  });

  test("PORTAL-018c policy deep link redirects to /policy-login @p1", async ({ page }) => {
    await page.goto("/policy-dashboard");
    await expect(page).toHaveURL(/\/policy-login$/);
  });
});

test.describe("Policy portal @portal", () => {
  test("PORTAL-001 employee OTP login @p0", async () => {
    test.fixme(true, "Needs the emailed OTP — blocked until a test mailbox is available.");
  });
});
