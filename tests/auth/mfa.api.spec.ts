import { request as playwrightRequest } from "@playwright/test";
import { ApiClient } from "../../src/api/ApiClient";
import { freshTotp, secondsLeftInStep, totpOffset } from "../../src/auth/totp";
import { getUser, hasUser, type TestUser } from "../../src/config/users";
import { expect, test } from "../../src/fixtures/test";

/**
 * MFA is mandatory on the admin portal. Backend rules (TwoFactorController): one step of clock
 * drift either side, a code works once, 5 wrong codes burn the login attempt.
 */
test.describe("Admin MFA @auth @security @api", () => {
  test.skip(!hasUser("admin"), "USER_ADMIN_* not configured");
  test.describe.configure({ mode: "serial", timeout: 240_000 });

  async function passwordStep(user: TestUser) {
    const context = await playwrightRequest.newContext();
    const api = new ApiClient(context, "admin", user.orgDomain);
    const res = await api.post("/login", { email: user.email, password: user.password }, { noRefresh: true });
    expect(res.status, `password step: ${res.message}`).toBe(200);
    const verify = (code: string) => api.post("/verify-2fa", { temp_token: res.data.temp_token, code }, { noRefresh: true });
    return { api, context, res, verify };
  }

  /** A six-digit code that is not valid now or in the neighbouring steps. */
  function wrongCode(secret: string): string {
    const valid = new Set([-2, -1, 0, 1, 2].map((step) => totpOffset(secret, step)));
    let n = 0;
    while (valid.has(String(n).padStart(6, "0"))) n += 1;
    return String(n).padStart(6, "0");
  }

  test("AUTH-013 password alone does not create a session @p0", async () => {
    const { api, context, res } = await passwordStep(getUser("admin"));
    const cookies = (await context.storageState()).cookies.filter((c) => ["access_token", "refresh_token"].includes(c.name) && c.value);
    expect(cookies, "no token cookies before MFA").toEqual([]);
    expect(res.data.temp_token).toBeTruthy();
    const me = await api.get("/me", { headers: { Authorization: `Bearer ${res.data.temp_token}` }, noRefresh: true });
    expect(me.status, "temp token is not an access token").toBe(401);
    await context.dispose();
  });

  test("AUTH-014 five wrong codes burn the login attempt @p0 @negative @slow", async () => {
    const user = getUser("admin");
    const { context, verify } = await passwordStep(user);
    const bad = wrongCode(user.totpSecret!);
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      expect((await verify(bad)).status, `wrong code ${attempt}`).toBe(400);
    }
    expect((await verify(bad)).status, "5th wrong code ends the attempt").toBe(401);
    await context.dispose();
  });

  test("AUTH-015 a used code cannot be replayed @p0 @negative @slow", async () => {
    const user = getUser("admin");
    // Start early in a step so the same code is still inside the window for the replay.
    if (secondsLeftInStep() < 15) await new Promise((resolve) => setTimeout(resolve, secondsLeftInStep() * 1000 + 500));
    const first = await passwordStep(user);
    const second = await passwordStep(user);
    let code = await freshTotp(user.totpSecret!);
    let accepted = await first.verify(code);
    if (accepted.status === 400) {
      // This step's code was already spent by an earlier login: use the next one.
      await new Promise((resolve) => setTimeout(resolve, secondsLeftInStep() * 1000 + 500));
      code = await freshTotp(user.totpSecret!);
      accepted = await first.verify(code);
    }
    expect(accepted.status, `first use: ${accepted.message}`).toBe(200);
    expect((await second.verify(code)).status, "same code on a second login").toBe(400);
    await first.api.post("/logout", {});
    await first.context.dispose();
    await second.context.dispose();
  });
});
