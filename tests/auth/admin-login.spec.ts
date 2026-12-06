import { totpOffset } from "../../src/auth/totp";
import { getUser, hasUser } from "../../src/config/users";
import { expect, test } from "../../src/fixtures/test";
import { AppShell, LoginPage, MfaPage } from "../../src/pages";
import { uniqueEmail } from "../../src/utils/data";

/**
 * Admin-portal login. These tests make real /login and /verify-2fa calls, which share one Laravel
 * throttle bucket per IP; the fixtures pace them machine-wide (src/auth/authThrottle.ts).
 */
test.describe("Admin portal login @auth", () => {
  test.skip(!hasUser("admin"), "USER_ADMIN_* not configured");
  // A test may queue for throttle slots more than once.
  test.describe.configure({ timeout: 240_000 });

  test("AUTH-004 valid credentials + TOTP land on the app with HttpOnly auth cookies @smoke @p0", async ({ page }) => {
    const user = getUser("admin");
    const login = await new LoginPage(page).open();
    await login.login(user.email, user.password);

    const mfa = new MfaPage(page);
    expect(await mfa.waitForPage()).toBe("verify");
    const res = await mfa.submitValidCode(user.totpSecret!);
    expect(res.status()).toBe(200);

    await page.waitForURL((url) => !/\/(login|authentication)\b/.test(url.pathname));
    await new AppShell(page).waitForReady();

    const cookies = await page.context().cookies();
    for (const name of ["access_token", "refresh_token"]) {
      const cookie = cookies.find((c) => c.name === name);
      expect(cookie, `${name} cookie`).toBeDefined();
      expect(cookie!.httpOnly, `${name} must be HttpOnly`).toBe(true);
    }
    // The SPA keeps only a sentinel, never the token itself, in localStorage.
    expect(await page.evaluate(() => localStorage.getItem("authToken"))).toBe("cookie");
  });

  test("AUTH-005 deep link while signed out returns to that page after login @p1", async ({ page }) => {
    const user = getUser("admin");
    await page.goto("/risk/register");
    await expect(page).toHaveURL(/\/login$/);

    const login = new LoginPage(page);
    await login.login(user.email, user.password);
    const mfa = new MfaPage(page);
    await mfa.waitForPage();
    const res = await mfa.submitValidCode(user.totpSecret!);
    expect(res.status()).toBe(200);

    await expect(page).toHaveURL(/\/risk\/register/);
  });

  // /login/discover answers "password" for unknown addresses, so the screen does not reveal who exists.
  test("AUTH-006 unknown email goes on to the password step like any other @p0 @negative", async ({ page }) => {
    const login = await new LoginPage(page).open();
    await login.submitEmail(uniqueEmail("unknown"));
    await expect(login.password).toBeVisible();
    await expect(login.apiError).toBeHidden();
  });

  test("AUTH-007 wrong password shows a generic error @p0 @negative", async ({ page }) => {
    const user = getUser("admin");
    const login = await new LoginPage(page).open();
    await login.login(user.email, `${user.password}-wrong`);
    await expect(login.apiError).toHaveText("Invalid email or password");
    await expect(page).toHaveURL(/\/login$/);
  });

  test("AUTH-008 /login gives the same answer for unknown email and wrong password (no enumeration) @p0 @negative @api", async ({ anonApi }) => {
    const user = getUser("admin");
    const wrongPassword = await anonApi.post("/login", { email: user.email, password: "Wrong-Password-123!" });
    const unknownEmail = await anonApi.post("/login", { email: uniqueEmail("ghost"), password: "Wrong-Password-123!" });
    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(wrongPassword.status);
    expect(unknownEmail.message).toBe(wrongPassword.message);
  });

  test("AUTH-009 TOTP codes three steps (90 s) old or early are rejected @p0 @negative", async ({ page }) => {
    const user = getUser("admin");
    const login = await new LoginPage(page).open();
    await login.login(user.email, user.password);
    const mfa = new MfaPage(page);
    await mfa.waitForPage();

    // The backend allows one step of drift (OTP_WINDOW = 1).
    for (const steps of [-3, 3]) {
      // The code is computed after the throttle slot is taken, so "+1 step" is still in the future.
      const res = await mfa.submitCode(() => totpOffset(user.totpSecret!, steps));
      expect(res.status(), `code ${steps > 0 ? "+" : ""}${steps} step(s)`).toBe(400);
      await expect(page).toHaveURL(MfaPage.URL);
      await mfa.codeInput.fill("");
    }
  });

  test("AUTH-010 verify-2fa with an unknown temp token returns 401 @p1 @negative @api", async ({ anonApi }) => {
    const res = await anonApi.post("/verify-2fa", { code: "123456", temp_token: "00000000-0000-0000-0000-000000000000" });
    expect(res.status).toBe(401);
  });

  test("AUTH-011 client-side validation on the login form @p2 @negative", async ({ page }) => {
    const login = await new LoginPage(page).open();

    await test.step("empty email: Continue is disabled", async () => {
      await expect(login.continueButton).toBeDisabled();
    });

    await test.step("invalid format: validation message, no API call", async () => {
      let checkEmailCalled = false;
      page.on("request", (r) => {
        if (r.url().includes("/check-email")) checkEmailCalled = true;
      });
      await login.email.fill("not-an-email");
      await expect(login.continueButton).toBeEnabled();
      await login.continueButton.click();
      await expect(page.getByText("Please enter a valid email address")).toBeVisible();
      expect(checkEmailCalled, "invalid email must not reach the API").toBe(false);
    });
  });
});

test.describe("Signed-in user on login pages @auth", () => {
  test.use({ role: "admin" });

  test("AUTH-012 signed in: own login page goes home, other portals' login pages show 403 @p1", async ({ page, shell }) => {
    await test.step("/login", async () => {
      await page.goto("/login");
      await expect.soft(page, "/login should send a signed-in admin home").toHaveURL(/\/dashboard$/);
      await expect.soft(page.locator("#email"), "/login must not show the form").toHaveCount(0);
    });
    for (const path of ["/tprm-login", "/auditor-login", "/policy-login"]) {
      await test.step(path, async () => {
        await page.goto(path);
        await expect.soft(shell.unauthorized, `${path} should show 403`).toBeVisible();
        await expect.soft(page.locator("#email"), `${path} must not show the form`).toHaveCount(0);
      });
    }
  });
});
