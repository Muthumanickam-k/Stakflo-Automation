import { AUTH_API } from "../../src/auth/apiAuth";
import type { Portal } from "../../src/config/portals";
import { expect, test } from "../../src/fixtures/test";
import { strongPassword, uniqueEmail } from "../../src/utils/data";

/**
 * Password policy and reset flow, without real accounts or tokens: nothing is emailed or changed.
 * Policy (PasswordValidation.php): 12-128 characters, upper + lower case, a symbol, no edge
 * spaces, not found in a known breach.
 */
const PORTAL_KEYS = Object.keys(AUTH_API) as Portal[];
const FAKE_TOKEN = "e2e".repeat(20);

const WEAK: [string, string][] = [
  ["11 characters", "Ab#4567890x"],
  ["no uppercase", "lowercase#only#123"],
  ["no lowercase", "UPPERCASE#ONLY#123"],
  ["no symbol", "NoSymbolHere1234"],
  ["leading space", " Valid#Password123x"],
  ["129 characters", `Aa#${"x".repeat(126)}`],
  ["breached password", "Password@123"],
];

for (const portal of PORTAL_KEYS) {
  const update = `${AUTH_API[portal].forgot}/update`;

  test(`AUTH-024 ${portal}: password reset enforces the password policy @auth @security @api @p0 @negative`, async ({ anonApi }) => {
    for (const [label, password] of WEAK) {
      await test.step(label, async () => {
        const res = await anonApi.post(update, { token: FAKE_TOKEN, password, password_confirmation: password }, { noRefresh: true });
        expect.soft(res.status, `${label}: ${res.status} ${res.message ?? ""}`).toBe(422);
      });
    }
  });

  test(`AUTH-025 ${portal}: password reset refuses an unknown token @auth @security @api @p0 @negative`, async ({ anonApi }) => {
    const password = strongPassword();
    const res = await anonApi.post(update, { token: FAKE_TOKEN, password, password_confirmation: password }, { noRefresh: true });
    expect([400, 404, 422], `${res.status} ${res.message ?? ""}`).toContain(res.status);

    const link = await anonApi.get(`${AUTH_API[portal].forgot}/verify-link/${FAKE_TOKEN}`, { noRefresh: true });
    expect(link.status, "reset link check").toBeGreaterThanOrEqual(400);
    expect(link.status).toBeLessThan(500);
  });

  // The vendor endpoint validates "exists:vendor_details,email", so an unknown address is expected
  // to be answered differently from a known one (account enumeration): tagged @suspect.
  const tags = portal === "vendor" ? "@p1 @suspect" : "@p0";
  test(`AUTH-026 ${portal}: forgot password does not reveal whether an account exists @auth @security @api ${tags}`, async ({ anonApi }) => {
    const res = await anonApi.post(AUTH_API[portal].forgot, { email: uniqueEmail("ghost") }, { noRefresh: true });
    expect(res.status, `unknown email -> ${res.status} ${res.message ?? ""}`).toBe(200);
    expect(JSON.stringify(res.body), "no reset link or code in the response").not.toMatch(/_token=|testing purposes/i);
  });
}
