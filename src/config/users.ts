import { env } from "./env";
import { PORTALS, type Portal } from "./portals";
import { ROLE_REGISTRY, type RoleKey } from "./roles";

export type { Portal } from "./portals";
export { ADMIN_PORTAL_ROLES, ROLES, type RoleKey } from "./roles";

export interface TestUser {
  role: RoleKey;
  portal: Portal;
  email: string;
  password: string;
  /** Base32 TOTP secret (admin portal only). */
  totpSecret?: string;
  /** Org domain this user logs in to. */
  orgDomain: string;
}

function read(role: RoleKey): TestUser | null {
  const prefix = `USER_${role.toUpperCase()}`;
  const email = process.env[`${prefix}_EMAIL`]?.trim();
  const password = process.env[`${prefix}_PASSWORD`] ?? "";
  const { portal } = ROLE_REGISTRY[role];
  // Email-OTP portals have no password.
  if (!email || (!password && PORTALS[portal].flow !== "email-otp")) return null;
  const totpSecret = process.env[`${prefix}_TOTP`]?.trim() || undefined;
  return {
    role,
    portal,
    email,
    password,
    totpSecret,
    orgDomain: process.env[`${prefix}_ORG`]?.trim() || env.orgDomain,
  };
}

const cache = new Map<RoleKey, TestUser | null>();

const overrides = new Map<RoleKey, TestUser>();

/** Replaces a role's identity for this worker process (a user created during the run); null restores it. */
export function overrideUser(role: RoleKey, creds: { email: string; password: string } | null): void {
  if (creds) overrides.set(role, { role, portal: ROLE_REGISTRY[role].portal, orgDomain: env.orgDomain, ...creds });
  else overrides.delete(role);
}

/** The configured user for a role, or null when the env does not provide one. */
export function findUser(role: RoleKey): TestUser | null {
  const override = overrides.get(role);
  if (override) return override;
  if (!cache.has(role)) cache.set(role, read(role));
  return cache.get(role) ?? null;
}

/** The configured user for a role; throws with setup guidance when missing. */
export function getUser(role: RoleKey): TestUser {
  const user = findUser(role);
  if (!user) {
    throw new Error(
      `No credentials for role "${role}". Set USER_${role.toUpperCase()}_EMAIL / _PASSWORD` +
        (ROLE_REGISTRY[role].portal === "admin" ? " / _TOTP" : "") +
        ` in .env.${env.name}.`,
    );
  }
  if (user.portal === "admin" && !user.totpSecret) {
    throw new Error(`Role "${role}" logs in to the admin portal and needs USER_${role.toUpperCase()}_TOTP.`);
  }
  return user;
}

export const hasUser = (role: RoleKey) => findUser(role) !== null;
