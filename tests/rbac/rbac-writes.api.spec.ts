import type { RoleKey } from "../../src/config/users";
import { expect, test } from "../../src/fixtures/test";
import { ZERO_UUID } from "../../src/utils/data";

/**
 * Write-side RBAC without creating data: requests carry empty/invalid bodies.
 *   403 -> blocked by authorization (correct for these roles).
 *   422 -> request passed authorization and reached validation (= missing guard).
 *   404 on DELETE of a random id -> passed authorization (= missing guard).
 * One test per check group; each call is a soft-asserted step.
 */
type Call = [method: string, path: string];

const groups: { id: string; title: string; role: RoleKey; tags: string; calls: Call[] }[] = [
  {
    id: "RBAC-001",
    title: "viewer cannot write",
    role: "viewer",
    tags: "@p0",
    calls: [
      ["POST", "/risk-register/create"],
      ["POST", "/evidence/create"],
      ["POST", "/tasks/create"],
      ["POST", "/vendor/store"],
      ["POST", "/user/invite"],
      ["POST", "/policy-create-initialized"],
      ["POST", "/audits/create"],
      ["DELETE", `/risk-register/${ZERO_UUID}`],
      ["DELETE", `/evidence/delete/${ZERO_UUID}`],
    ],
  },
  {
    id: "RBAC-003",
    title: "GRC cannot manage access or platform settings",
    role: "grc",
    tags: "@p0",
    calls: [
      ["POST", "/user/invite"],
      ["POST", "/smtp-settings"],
      ["POST", "/organization/invite"],
      ["PUT", `/roles/${ZERO_UUID}/permissions`],
    ],
  },
  {
    id: "RBAC-004",
    title: "tenant admin cannot use platform endpoints",
    role: "admin",
    tags: "@p0",
    calls: [
      ["GET", "/organization/all"],
      ["POST", "/organization/invite"],
      ["POST", "/roles"],
      ["POST", "/policy-template"],
      ["PUT", "/platform-schedule"],
    ],
  },
  {
    // EnforceUserPermission returns early for non-User principals (Auditor), so these may be open.
    id: "RBAC-017",
    title: "external auditor cannot write via user.permission routes",
    role: "external_auditor",
    tags: "@p0 @suspect",
    calls: [
      ["POST", "/evidence/create"],
      ["POST", "/risk-register/create"],
      ["POST", "/tasks/create"],
      ["POST", "/vendor/store"],
    ],
  },
];

for (const g of groups) {
  test(`${g.id} ${g.title} @rbac @api ${g.tags}`, async ({ apiAs }) => {
    const api = await apiAs(g.role);
    for (const [method, path] of g.calls) {
      await test.step(`${method} ${path} -> 403`, async () => {
        const res = await api.send(method, path, method === "GET" ? undefined : {});
        expect.soft(res.status, `${g.role} ${method} ${path} returned ${res.status} ${res.message ?? ""}`).toBe(403);
      });
    }
  });
}
