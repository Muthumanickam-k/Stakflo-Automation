import { request as playwrightRequest } from "@playwright/test";
import { ApiClient } from "../../src/api/ApiClient";
import { AUTH_API } from "../../src/auth/apiAuth";
import { PORTALS, type Portal } from "../../src/config/portals";
import { expect, test } from "../../src/fixtures/test";
import { uniqueEmail } from "../../src/utils/data";

/** Credential endpoints of every portal. Uses only made-up accounts, so nothing real gets locked. */
const PORTAL_KEYS = Object.keys(AUTH_API) as Portal[];
const WRONG = "Wrong-Password-123!";

test("AUTH-027 every portal login refuses missing or malformed input @auth @api @p1 @negative", async ({ anonApi }) => {
  const bodies = [{}, { email: uniqueEmail() }, { password: WRONG }, { email: "not-an-email", password: WRONG }];
  for (const portal of PORTAL_KEYS) {
    for (const body of bodies) {
      await test.step(`${portal} ${JSON.stringify(Object.keys(body))}`, async () => {
        const res = await anonApi.post(AUTH_API[portal].login, body, { noRefresh: true });
        expect.soft([400, 401, 422], `${portal} ${JSON.stringify(body)} -> ${res.status}`).toContain(res.status);
      });
    }
  }
});

test("AUTH-028 injection and oversized input never authenticate or crash @auth @security @api @p0 @negative", async ({ anonApi }) => {
  const cases = [
    { name: "SQL in password", body: { email: uniqueEmail(), password: "' OR '1'='1' --" } },
    { name: "SQL in email", body: { email: "admin'--@e2e.invalid", password: WRONG } },
    { name: "array as email", body: { email: ["a@e2e.invalid"], password: WRONG } },
    { name: "100k character password", body: { email: uniqueEmail(), password: "A".repeat(100_000) } },
  ];
  for (const c of cases) {
    await test.step(c.name, async () => {
      const res = await anonApi.post("/login", c.body, { noRefresh: true });
      expect.soft(res.status, `${c.name} -> ${res.status}`).toBeGreaterThanOrEqual(400);
      expect.soft(res.status, `${c.name} -> ${res.status}`).toBeLessThan(500);
      expect.soft(JSON.stringify(res.body), "no internal details in the error").not.toMatch(/SQLSTATE|stack trace|vendor\/laravel/i);
    });
  }
});

test("AUTH-029 an account is locked after 10 failed passwords @auth @security @api @p0 @negative @slow", async ({ anonApi }) => {
  test.setTimeout(5 * 60_000);
  const email = uniqueEmail("lockout");
  for (let attempt = 1; attempt <= 10; attempt += 1) {
    const res = await anonApi.post("/login", { email, password: WRONG }, { noRefresh: true });
    expect(res.status, `attempt ${attempt}`).toBe(401);
  }
  const locked = await anonApi.post("/login", { email, password: WRONG }, { noRefresh: true });
  expect(locked.status, "11th attempt").toBe(429);
  expect(locked.message).toContain("Too many failed sign-in attempts");
});

test("AUTH-030 protected endpoints reject anonymous and forged tokens @auth @security @api @p0 @negative", async ({ anonApi }) => {
  // Unsigned JWT (alg "none") claiming the admin scope.
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const forged = `${part({ alg: "none", typ: "JWT" })}.${part({ sub: "1", scopes: ["2fa:verified"], exp: 4_102_444_800 })}.`;

  for (const portal of PORTAL_KEYS) {
    const path = PORTALS[portal].probe;
    await test.step(`${portal} ${path}`, async () => {
      const anonymous = await anonApi.get(path, { noRefresh: true });
      expect.soft(anonymous.status, `anonymous GET ${path}`).toBe(401);
      for (const [label, headers] of [
        ["forged bearer", { Authorization: `Bearer ${forged}` }],
        ["forged cookie", { Cookie: `access_token=${forged}` }],
      ] as const) {
        const res = await anonApi.get(path, { headers, noRefresh: true });
        expect.soft(res.status, `${label} GET ${path}`).toBe(401);
      }
    });
  }
});

test("AUTH-031 refresh without a valid refresh token issues nothing @auth @security @api @p0 @negative", async () => {
  for (const cookie of [undefined, "refresh_token=not-a-real-token"]) {
    const context = await playwrightRequest.newContext({ extraHTTPHeaders: cookie ? { Cookie: cookie } : {} });
    const res = await new ApiClient(context).post("/refresh-token", { portal: "admin" }, { noRefresh: true });
    expect.soft(res.status, cookie ?? "no cookie").toBe(401);
    const issued = (await context.storageState()).cookies.filter((c) => c.value && c.name.endsWith("_token"));
    expect.soft(issued, "no token cookies issued").toEqual([]);
    await context.dispose();
  }
});
