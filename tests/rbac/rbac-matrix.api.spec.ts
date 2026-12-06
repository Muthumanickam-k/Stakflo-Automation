import { expectedApi, FEATURES, MATRIX_ROLES } from "../../src/data/rbac-matrix";
import { expect, test } from "../../src/fixtures/test";

/**
 * RBAC-API — one test per role; every feature's read endpoint is a step with soft assertions.
 *   expected allowed -> anything but 401/403 (list endpoints may legitimately 200/204/422 on params);
 *   expected denied  -> 403.
 * Cells that depend on behaviour flagged for dev review are checked in a separate @suspect test,
 * so known issues never hide real regressions in the main test.
 */
const API_FEATURES = FEATURES.filter((f) => f.api);

for (const role of MATRIX_ROLES) {
  const cells = API_FEATURES.map((feature) => ({ feature, expectation: expectedApi(role, feature) }));
  const groups = [
    { name: "matches the role matrix", tags: "@p0", cells: cells.filter((c) => !c.expectation.suspect) },
    { name: "suspect cells (flagged for dev review)", tags: "@p1 @suspect", cells: cells.filter((c) => c.expectation.suspect) },
  ].filter((g) => g.cells.length > 0);

  for (const group of groups) {
    test(`RBAC-API ${role}: API reads ${group.name} @rbac @api ${group.tags}`, async ({ apiAs }) => {
      const api = await apiAs(role);
      for (const { feature, expectation } of group.cells) {
        await test.step(`GET ${feature.api!.path} ${expectation.allowed ? "allowed" : "403"}`, async () => {
          if (expectation.note) test.info().annotations.push({ type: feature.key, description: expectation.note });
          const res = await api.get(feature.api!.path, { params: feature.api!.params });
          const label = `${role} GET ${feature.api!.path} -> ${res.status} ${res.message ?? ""}`;
          expect.soft(res.status, `${label} (session must be valid)`).not.toBe(401);
          if (expectation.allowed) expect.soft(res.status, `${label} should be allowed`).not.toBe(403);
          else expect.soft(res.status, `${label} should be 403`).toBe(403);
        });
      }
    });
  }
}
