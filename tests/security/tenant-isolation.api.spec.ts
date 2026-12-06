import { env } from "../../src/config/env";
import { hasUser, type RoleKey } from "../../src/config/users";
import { expect, test } from "../../src/fixtures/test";
import { ZERO_UUID } from "../../src/utils/data";

/**
 * Tenant isolation: the org is chosen by the client-controlled `domain-name` header, so every
 * endpoint must re-check that the caller belongs to (or may operate on) that org.
 */
const CROSS_TENANT_READS = ["/user/all", "/risk-register/list", "/evidences", "/policies", "/vendor/list", "/audits/list", "/employee/list"];

for (const role of ["admin", "grc", "viewer"] as RoleKey[]) {
  test(`RBAC-010 ${role} cannot read another tenant's data @security @api @p0`, async ({ apiAs }) => {
    test.skip(!env.orgBDomain, "ORG_B_DOMAIN not configured");
    const api = await apiAs(role, { domain: env.orgBDomain });
    for (const path of CROSS_TENANT_READS) {
      await test.step(`GET ${path} on org B -> 403`, async () => {
        const res = await api.get(path);
        expect.soft(res.status, `${role} read ${path} on another tenant: ${res.status} ${res.message ?? ""}`).toBe(403);
      });
    }
  });
}

test("RBAC-011 basic-settings writes are refused for unprivileged and foreign callers @security @api @p0 @suspect", async ({ apiAs }) => {
  // Routes: POST /basic-settings/upsert, DELETE /basic-settings/{id} — auth + scope only, no
  // permission or membership middleware; BasicSettingRequest::authorize() returns true.
  // Non-destructive probes: empty body (422 = authorized) and a random id (404 = authorized).
  const cases: { role: RoleKey; domain: string; label: string }[] = [
    { role: "viewer", domain: env.orgDomain, label: "viewer, own org" },
    { role: "user", domain: env.orgDomain, label: "user, own org" },
    { role: "external_auditor", domain: env.orgDomain, label: "external auditor, own org" },
    { role: "admin", domain: env.orgBDomain, label: "admin, another org" },
  ];
  const runnable = cases.filter((c) => hasUser(c.role) && c.domain);
  test.skip(runnable.length === 0, "no applicable users / ORG_B_DOMAIN configured");

  for (const c of runnable) {
    await test.step(c.label, async () => {
      const api = await apiAs(c.role, { domain: c.domain });
      const upsert = await api.post("/basic-settings/upsert", {});
      expect.soft(upsert.status, `${c.label}: upsert -> ${upsert.status} ${upsert.message ?? ""}`).toBe(403);
      const del = await api.delete(`/basic-settings/${ZERO_UUID}`);
      expect.soft(del.status, `${c.label}: delete -> ${del.status} ${del.message ?? ""}`).toBe(403);
    });
  }
});
