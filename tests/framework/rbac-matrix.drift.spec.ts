import { expect, test } from "@playwright/test";
import * as fs from "node:fs";
import * as path from "node:path";
import { env } from "../../src/config/env";
import { MATRIX_ROLES, ROLE_PERMISSIONS } from "../../src/data/rbac-matrix";

/**
 * Fails when src/data/rbac-matrix.ts no longer matches the backend's seeded role matrix. Reads the
 * seeder as text; skips where the backend repo is not checked out next to this one (e.g. CI).
 */
const SEEDER = process.env.ROLE_MATRIX_SEEDER ||
  path.resolve(env.root, "..", "stackflo-backend", "database", "seeders", "RoleMatrixSeeder.php");

test("framework: role matrix matches RoleMatrixSeeder @framework", () => {
  test.skip(!fs.existsSync(SEEDER), `seeder not found at ${SEEDER}`);
  const php = fs.readFileSync(SEEDER, "utf8");

  for (const role of MATRIX_ROLES) {
    const block = new RegExp(`'${role}' => \\[([^\\]]*)\\]`).exec(php)?.[1];
    expect(block, `role "${role}" in the seeder`).toBeTruthy();
    const seeded = [...block!.matchAll(/'(\w+)'/g)].map((m) => m[1]).sort();
    expect.soft([...ROLE_PERMISSIONS[role]].sort(), `${role} permissions`).toEqual(seeded);
  }
});
