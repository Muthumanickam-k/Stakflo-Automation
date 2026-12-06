import { test } from "@playwright/test";
import { env } from "../../src/config/env";
import { PORTALS } from "../../src/config/portals";
import { findUser, ROLES } from "../../src/config/users";
import { ROLE_REGISTRY } from "../../src/config/roles";

/** `npm run roles`: which roles this environment can test. Tests for the others are skipped. */
test("framework: configured roles @framework @roles", () => {
  const lines = ROLES.map((role) => {
    const { portal } = ROLE_REGISTRY[role];
    const user = findUser(role);
    let state = "ready";
    if (!user) state = "not configured (tests skip)";
    else if (PORTALS[portal].flow === "password-totp" && !user.totpSecret) state = "missing TOTP secret (tests fail)";
    else if (PORTALS[portal].flow === "email-otp") state = "needs a test mailbox";
    return `${role.padEnd(18)} ${portal.padEnd(7)} ${state}`;
  });
  console.log(`\nRoles in "${env.name}":\n${lines.join("\n")}\n`);
});
