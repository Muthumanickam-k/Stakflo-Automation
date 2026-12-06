import { env } from "../../src/config/env";
import { hasUser } from "../../src/config/users";
import { expect, test } from "../../src/fixtures/test";
import { ZERO_UUID } from "../../src/utils/data";

/** Which organizations a signed-in user may switch into, and what happens to removed users. */
test.describe("Organization access @auth @security @api", () => {
  test.use({ role: "admin" });
  test.skip(!hasUser("admin"), "USER_ADMIN_* not configured");

  test("AUTH-035 switching to an organization the user does not belong to is refused @p0 @negative", async ({ api, anonApi }) => {
    await test.step("signed out", async () => {
      const res = await anonApi.get(`/organization/switch-organization/${ZERO_UUID}`, { noRefresh: true });
      expect.soft(res.status).toBe(401);
    });
    await test.step("unknown organization", async () => {
      const res = await api.get(`/organization/switch-organization/${ZERO_UUID}`);
      expect.soft([403, 404], `${res.status} ${res.message ?? ""}`).toContain(res.status);
    });
    await test.step("another real organization (ORG_B_ID)", async () => {
      const other = process.env.ORG_B_ID?.trim();
      if (!other) {
        test.info().annotations.push({ type: "not checked", description: `ORG_B_ID is not set for ${env.name}` });
        return;
      }
      const res = await api.get(`/organization/switch-organization/${other}`);
      expect.soft(res.status, `${res.status} ${res.message ?? ""}`).toBe(403);
    });
  });

  // Removing a user cannot be undone without accepting a new invite email.
  test("AUTH-036 a removed user cannot sign in and loses open sessions @p0 @negative", async () => {
    test.fixme(true, "Needs a test mailbox to invite a throwaway user, remove them, then check login and old tokens.");
  });
});
