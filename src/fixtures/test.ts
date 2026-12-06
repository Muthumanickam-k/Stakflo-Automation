import { test as base, expect, request as playwrightRequest, type Page } from "@playwright/test";
import { ApiClient } from "../api/ApiClient";
import { prepareContext, SessionManager, settleAndSave } from "../auth/sessions";
import { env } from "../config/env";
import { getUser, hasUser, type RoleKey } from "../config/users";
import { AppShell } from "../pages/AppShell";
import { Cleanup } from "./cleanup";

type WorkerFixtures = {
  sessions: SessionManager;
};

type TestFixtures = {
  /**
   * Role the default `page`/`context` is signed in as. `null` = anonymous.
   * Set per file/describe with `test.use({ role: "admin" })`.
   */
  role: RoleKey | null;
  /** API client signed in as `role` (shares the role's session with `page`). */
  api: ApiClient;
  /** API client for another role, e.g. `await apiAs("viewer")`. */
  apiAs: (role: RoleKey, opts?: { domain?: string }) => Promise<ApiClient>;
  /** Extra browser page signed in as another role (own context, parallel-safe). */
  pageAs: (role: RoleKey) => Promise<Page>;
  /** Anonymous API client (no cookies). */
  anonApi: ApiClient;
  /** Registers teardown steps that run after the test, in reverse order. */
  cleanup: Cleanup;
  shell: AppShell;
};

const ANIMATION_KILL_CSS = `*,*::before,*::after{transition:none!important;animation:none!important;caret-color:transparent!important}`;

export const test = base.extend<TestFixtures, WorkerFixtures>({
  sessions: [
    async ({ browser }, use, workerInfo) => {
      // parallelIndex is stable (0..workers-1) and never shared by two live workers, so a slot's
      // saved token chain can be picked up again by the next run.
      await use(new SessionManager(browser, workerInfo.parallelIndex));
    },
    { scope: "worker" },
  ],

  role: [null, { option: true }],

  storageState: async ({ role, sessions }, use) => {
    if (role && !hasUser(role)) {
      base.skip(true, `No credentials configured for role "${role}" in ${env.name}.`);
    }
    await use(role ? await sessions.stateFor(role) : undefined);
  },

  context: async ({ context, role, sessions }, use) => {
    await prepareContext(context);
    if (env.disableAnimations) {
      await context.addInitScript((css) => {
        const apply = () => {
          const style = document.createElement("style");
          style.setAttribute("data-e2e", "no-animations");
          style.textContent = css;
          document.head.appendChild(style);
        };
        if (document.head) apply();
        else document.addEventListener("DOMContentLoaded", apply);
      }, ANIMATION_KILL_CSS);
    }
    await use(context);
    if (role) await sessions.save(role, await settleAndSave(context));
  },

  shell: async ({ page }, use) => {
    await use(new AppShell(page));
  },

  // Bound to the browser context's request client: page and api share one cookie jar, so a token
  // refresh by either side is seen by the other (a separate copy would be revoked by the rotation).
  api: async ({ role, context }, use) => {
    if (!role) throw new Error('The "api" fixture needs test.use({ role }); use "anonApi" for anonymous calls.');
    const user = getUser(role);
    await use(new ApiClient(context.request, user.portal, user.orgDomain));
  },

  apiAs: async ({ sessions, role: testRole }, use) => {
    const opened: { role: RoleKey; ctx: Awaited<ReturnType<typeof playwrightRequest.newContext>> }[] = [];
    await use(async (role, opts) => {
      if (role === testRole) {
        throw new Error(`apiAs("${role}") would fork the session already used by this test's page; use the "api" fixture instead.`);
      }
      if (!hasUser(role)) base.skip(true, `No credentials configured for role "${role}" in ${env.name}.`);
      const user = getUser(role);
      const ctx = await playwrightRequest.newContext({ storageState: await sessions.stateFor(role) });
      opened.push({ role, ctx });
      return new ApiClient(ctx, user.portal, opts?.domain ?? user.orgDomain);
    });
    for (const { role, ctx } of opened.reverse()) {
      await sessions.saveCookies(role, (await ctx.storageState()).cookies);
      await ctx.dispose();
    }
  },

  pageAs: async ({ browser, sessions }, use) => {
    const opened: { role: RoleKey; context: Awaited<ReturnType<typeof browser.newContext>> }[] = [];
    await use(async (role) => {
      if (!hasUser(role)) base.skip(true, `No credentials configured for role "${role}" in ${env.name}.`);
      const context = await browser.newContext({
        baseURL: env.baseUrl,
        storageState: await sessions.stateFor(role),
        reducedMotion: "reduce",
      });
      await prepareContext(context);
      opened.push({ role, context });
      return context.newPage();
    });
    for (const { role, context } of opened.reverse()) {
      await sessions.save(role, await settleAndSave(context));
      await context.close();
    }
  },

  anonApi: async ({}, use) => {
    // Explicitly empty: Playwright otherwise hands the test's storageState (the role) to new contexts.
    const ctx = await playwrightRequest.newContext({ storageState: { cookies: [], origins: [] } });
    await use(new ApiClient(ctx));
    await ctx.dispose();
  },

  cleanup: async ({}, use, testInfo) => {
    const cleanup = new Cleanup();
    await use(cleanup);
    const errors = await cleanup.run();
    if (errors.length) {
      await testInfo.attach("cleanup-errors", { body: errors.map(String).join("\n"), contentType: "text/plain" });
    }
  },
});

export { expect };
