import type { Portal } from "./portals";

/**
 * The one place a test role is defined. Admin-portal keys match the backend role slugs in
 * `stackflo-backend/app/Support/DefaultRoleNames.php`.
 *
 * To add a role: add a line here, add USER_<ROLE>_* to the env file, and, if the role has seeded
 * permissions, add its set to ROLE_PERMISSIONS in src/data/rbac-matrix.ts.
 */
export interface RoleDefinition {
  portal: Portal;
  /** Platform operators bypass `user.permission` on the backend and have no tenant onboarding. */
  platformOperator?: boolean;
  /** Reserved for destructive session tests; never part of role-based coverage. */
  disposable?: boolean;
}

const definitions = {
  super_admin: { portal: "admin", platformOperator: true },
  sq1_admin: { portal: "admin", platformOperator: true },
  sq1_user: { portal: "admin", platformOperator: true },
  admin: { portal: "admin" },
  grc: { portal: "admin" },
  user: { portal: "admin" },
  viewer: { portal: "admin" },
  auditor: { portal: "admin" },
  auth_disposable: { portal: "admin", disposable: true },
  external_auditor: { portal: "audit" },
  vendor: { portal: "vendor" },
  employee: { portal: "policy" },
} satisfies Record<string, RoleDefinition>;

export type RoleKey = keyof typeof definitions;

export const ROLE_REGISTRY: Readonly<Record<RoleKey, RoleDefinition>> = definitions;

export const ROLES = Object.keys(definitions) as RoleKey[];

/** Admin-portal roles that appear in role-based coverage. */
export const ADMIN_PORTAL_ROLES: RoleKey[] = ROLES.filter(
  (r) => ROLE_REGISTRY[r].portal === "admin" && !ROLE_REGISTRY[r].disposable,
);
