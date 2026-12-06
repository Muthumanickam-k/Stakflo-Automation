import type { Browser, BrowserContext } from "@playwright/test";
import { request as playwrightRequest } from "@playwright/test";
import * as fs from "node:fs";
import * as path from "node:path";
import { ApiClient } from "../api/ApiClient";
import { env } from "../config/env";
import { PORTALS } from "../config/portals";
import { getUser, type RoleKey, type TestUser } from "../config/users";
import { installAuthThrottle } from "./authThrottle";
import { loginUi } from "./login";

type StorageState = Awaited<ReturnType<BrowserContext["storageState"]>>;

/** Refresh proactively once the access token is this old (backend TTL defaults to 15 min). */
const REFRESH_AFTER_MS =
  Number.parseInt(process.env.ACCESS_TOKEN_TTL_MINUTES || "15", 10) * 60_000 * 0.6;

interface Entry {
  file: string;
  issuedAt: number;
}

/**
 * Worker-scoped session cache: one token chain per (worker slot, role), persisted in
 * `.auth/<env>/worker-<n>/<role>.json` and reused across runs via refresh (refresh token = 7 days).
 *
 * Why not one shared storageState for all workers? POST /refresh-token uses Passport's
 * refresh_token grant, which revokes the old access AND refresh token (league/oauth2-server
 * default; proven by AUTH-019), and the SPA refreshes ~2 s after every page load. A shared state
 * would be revoked under the other workers by whichever worker refreshed first. Each worker
 * therefore owns its chain, tests in a worker run sequentially, and the rotated cookies are
 * written back after every test (see `save` / `saveCookies`).
 */
export class SessionManager {
  private readonly entries = new Map<RoleKey, Entry>();
  private readonly dir: string;

  constructor(
    private readonly browser: Browser,
    workerIndex: number,
  ) {
    this.dir = path.join(env.authDir, `worker-${workerIndex}`);
    fs.mkdirSync(this.dir, { recursive: true });
  }

  /** Path to a valid storageState for `role`, logging in or refreshing as needed. */
  async stateFor(role: RoleKey): Promise<string> {
    const user = getUser(role);
    let entry = this.entries.get(role);
    if (!entry) {
      // Reuse the state a previous run left for this worker slot: the refresh token lives 7 days,
      // so a refresh is usually enough and no (MFA-throttled) login is needed.
      const file = path.join(this.dir, `${role}.json`);
      if (fs.existsSync(file)) {
        entry = { file, issuedAt: 0 };
        this.entries.set(role, entry);
      }
    }
    if (entry && (await this.ensureFresh(user, entry))) return entry.file;
    return this.login(user);
  }

  /** Persists the latest cookies/localStorage after a test used the session. */
  async save(role: RoleKey, state: StorageState): Promise<void> {
    const entry = this.entries.get(role);
    if (!entry) return;
    fs.writeFileSync(entry.file, JSON.stringify(state));
  }

  /** Merges cookies rotated by an API-only context into the role's saved state. */
  async saveCookies(role: RoleKey, cookies: StorageState["cookies"]): Promise<void> {
    const entry = this.entries.get(role);
    if (!entry || !fs.existsSync(entry.file)) return;
    const saved = JSON.parse(fs.readFileSync(entry.file, "utf8")) as StorageState;
    fs.writeFileSync(entry.file, JSON.stringify({ ...saved, cookies }));
  }

  /** Marks a role's session as unusable (e.g. a test logged it out). */
  invalidate(role: RoleKey): void {
    const entry = this.entries.get(role);
    if (entry) fs.rmSync(entry.file, { force: true });
    this.entries.delete(role);
  }

  private async login(user: TestUser): Promise<string> {
    // Explicitly empty: during a test Playwright otherwise gives new contexts the test's own session (for example the
    // admin's), and signing in to another portal with it ends on a blank page or a 403.
    const context = await this.browser.newContext({ baseURL: env.baseUrl, storageState: { cookies: [], origins: [] } });
    await prepareContext(context);
    try {
      const page = await context.newPage();
      await loginUi(page, user);
      const file = path.join(this.dir, `${user.role}.json`);
      await settleAndSave(context, file);
      this.entries.set(user.role, { file, issuedAt: Date.now() });
      return file;
    } finally {
      await context.close();
    }
  }

  /** Probes the session; refreshes when old or rejected. Returns false when a re-login is needed. */
  private async ensureFresh(user: TestUser, entry: Entry): Promise<boolean> {
    if (!fs.existsSync(entry.file)) return false;
    const ctx = await playwrightRequest.newContext({ storageState: entry.file });
    try {
      const api = new ApiClient(ctx, user.portal, user.orgDomain);
      if (Date.now() - entry.issuedAt > REFRESH_AFTER_MS) {
        if (!(await api.refresh())) return false;
        entry.issuedAt = Date.now();
      } else {
        const probe = await api.get(PORTALS[user.portal].probe, { noRefresh: true });
        if (probe.status === 401) {
          if (!(await api.refresh())) return false;
          entry.issuedAt = Date.now();
        } else if (!probe.ok) {
          return false;
        }
      }
      // Keep browser localStorage, take the (possibly rotated) cookies from the API context.
      const saved = JSON.parse(fs.readFileSync(entry.file, "utf8")) as StorageState;
      const fresh = await ctx.storageState();
      fs.writeFileSync(entry.file, JSON.stringify({ ...saved, cookies: fresh.cookies }));
      return true;
    } finally {
      await ctx.dispose();
    }
  }
}

/**
 * Captures a context's state without racing the SPA's token refresh: new refresh calls are
 * blocked (they never reach the server, so nothing is revoked) and in-flight ones are awaited.
 */
export async function settleAndSave(context: BrowserContext, file?: string): Promise<StorageState> {
  await context.route("**/refresh-token", (route) => route.abort());
  const pending = (context as any).__pendingRefresh as Set<Promise<unknown>> | undefined;
  if (pending?.size) await Promise.allSettled([...pending]);
  const state = await context.storageState(file ? { path: file } : undefined);
  return state;
}

/** Every test context: auth-throttle pacing + refresh tracking for safe state capture. */
export async function prepareContext(context: BrowserContext): Promise<void> {
  trackRefreshRequests(context);
  await installAuthThrottle(context);
}

/** Tracks in-flight /refresh-token requests so `settleAndSave` can wait for them. */
function trackRefreshRequests(context: BrowserContext): void {
  const pending = new Set<Promise<unknown>>();
  (context as any).__pendingRefresh = pending;
  context.on("request", (req) => {
    if (!req.url().includes("/refresh-token")) return;
    const done = req.response().catch(() => null);
    pending.add(done);
    void done.finally(() => pending.delete(done));
  });
}
