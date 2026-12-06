import type { Browser, BrowserContext, Page } from "@playwright/test";
import { loginUi } from "../auth/login";
import { prepareContext, type SessionManager } from "../auth/sessions";
import { env } from "../config/env";
import { getUser, type RoleKey } from "../config/users";

export interface OwnedSession {
  context: BrowserContext;
  page: Page;
  close: () => Promise<void>;
}

/**
 * A brand-new login in its own context, independent of the worker's cached session.
 * Use for tests that log out, revoke or tamper with the session. Costs one throttled MFA call
 * for admin-portal roles, so prefer `copyOfRoleSession` when the test does not need a new token.
 */
export async function freshLogin(browser: Browser, role: RoleKey): Promise<OwnedSession> {
  // Explicitly empty, so the test's own session is not handed to this new context.
  const context = await browser.newContext({ baseURL: env.baseUrl, reducedMotion: "reduce", storageState: { cookies: [], origins: [] } });
  await prepareContext(context);
  const page = await context.newPage();
  await loginUi(page, getUser(role));
  return { context, page, close: () => context.close() };
}

/**
 * A context seeded from the worker's cached session that is NOT written back afterwards.
 * Safe only when the test makes the copied tokens unusable before the SPA can refresh them
 * (e.g. tampering with both cookies before the first navigation); otherwise use the `role`
 * fixture or `pageAs`, which persist rotated tokens.
 */
export async function copyOfRoleSession(
  browser: Browser,
  sessions: SessionManager,
  role: RoleKey,
): Promise<OwnedSession> {
  const context = await browser.newContext({
    baseURL: env.baseUrl,
    reducedMotion: "reduce",
    storageState: await sessions.stateFor(role),
  });
  const page = await context.newPage();
  return { context, page, close: () => context.close() };
}

/** Replaces the value of the named cookies (any domain) in the context. */
export async function tamperCookies(
  context: BrowserContext,
  names: string[],
  value: (old: string) => string = () => "tampered.e2e.token",
): Promise<void> {
  const cookies = await context.cookies();
  const targets = cookies.filter((c) => names.includes(c.name));
  if (targets.length === 0) throw new Error(`No cookies named ${names.join(", ")} in the context.`);
  await context.addCookies(targets.map((c) => ({ ...c, value: value(c.value) })));
}
