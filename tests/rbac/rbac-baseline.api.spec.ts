import * as fs from "node:fs";
import * as path from "node:path";
import { env } from "../../src/config/env";
import { ADMIN_PORTAL_ROLES, hasUser } from "../../src/config/users";
import { expect, test } from "../../src/fixtures/test";

/**
 * Captures each role's live permission set from GET /me into reports/rbac-baseline/<env>/<role>.json.
 * Used to (a) confirm the seeded matrix is what QA/staging actually run, and (b) document the roles
 * the seeder does not define (sq1_admin, sq1_user, auditor) for product review.
 */
test("RBAC baseline: capture live permissions per role @rbac @api @baseline", async ({ apiAs }) => {
  const roles = ADMIN_PORTAL_ROLES.filter((r) => hasUser(r));
  test.skip(roles.length === 0, "no admin-portal users configured");
  const dir = path.join(env.root, "reports", "rbac-baseline", env.name);
  fs.mkdirSync(dir, { recursive: true });

  for (const role of roles) {
    await test.step(role, async () => {
      const res = await (await apiAs(role)).get("/me");
      expect.soft(res.status, `${role} /me`).toBe(200);
      expect.soft(res.data?.user?.role, `${role}: role reported by /me`).toBeTruthy();

      const granted: string[] = [];
      for (const [group, actions] of Object.entries<any>(res.data?.permissions ?? {})) {
        if (actions && typeof actions === "object") {
          for (const [action, value] of Object.entries(actions)) if (value === true) granted.push(`${group}.${action}`);
        }
      }
      granted.sort();
      fs.writeFileSync(path.join(dir, `${role}.json`), JSON.stringify({ role, granted, raw: res.data }, null, 2));
      await test.info().attach(`${role}-permissions`, { body: granted.join("\n"), contentType: "text/plain" });
      expect.soft(granted.length, `${role} has no permissions at all`).toBeGreaterThan(0);
    });
  }
});
