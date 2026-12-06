import type { BrowserContext } from "@playwright/test";
import * as fs from "node:fs";
import * as path from "node:path";
import { env } from "../config/env";

/**
 * Cross-worker sliding-window limiter for the backend's throttled auth endpoints.
 *
 * The backend counts every login route separately (AppServiceProvider: auth-login, vendor-login,
 * auditor-login, ...), so each route has its own budget here too: AUTH_CALLS_PER_MINUTE (default 10,
 * the lowest per-account login cap) per route, and 5 for forgot-password. Budgets are shared by all
 * workers through a lock file in `.auth/`.
 */
const WINDOW_MS = 60_000;
const SAFETY_MS = 1_500;
const dir = env.authDir;
const logFile = path.join(dir, "auth-throttle.json");
const lockFile = path.join(dir, "auth-throttle.lock");

/** API paths (relative to API_URL) that count against the shared throttle bucket. */
const THROTTLED_PATH =
  /^\/(login|verify-2fa|forgot-password|(vendor|auditor)\/(check-email|login|forgot-password)|employee\/(login|login\/send-otp|login\/verify-otp|forgot-password))$/;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The route's budget name ("login", "vendor/login", ...), or null when it is not throttled. */
export function throttleBucket(urlOrPath: string): string | null {
  let p = urlOrPath;
  if (/^https?:\/\//.test(urlOrPath)) {
    if (!urlOrPath.startsWith(env.apiUrl)) return null;
    p = new URL(urlOrPath).pathname.slice(new URL(env.apiUrl).pathname.replace(/\/+$/, "").length);
  }
  const route = `/${p.replace(/^\/+/, "").replace(/[?#].*$/, "")}`;
  return THROTTLED_PATH.test(route) ? route.slice(1) : null;
}

const budgetFor = (bucket: string) =>
  bucket.endsWith("forgot-password") ? Math.min(5, env.authCallsPerMinute) : env.authCallsPerMinute;

async function withLock<T>(fn: () => T): Promise<T> {
  fs.mkdirSync(dir, { recursive: true });
  const started = Date.now();
  for (;;) {
    try {
      const fd = fs.openSync(lockFile, "wx");
      try {
        return fn();
      } finally {
        fs.closeSync(fd);
        fs.rmSync(lockFile, { force: true });
      }
    } catch (error: any) {
      if (error?.code !== "EEXIST") throw error;
      // Break a lock left behind by a crashed worker.
      try {
        if (Date.now() - fs.statSync(lockFile).mtimeMs > 10_000) fs.rmSync(lockFile, { force: true });
      } catch {
        /* lock vanished meanwhile */
      }
      if (Date.now() - started > 120_000) throw new Error("Timed out waiting for the auth-throttle lock.");
      await sleep(50 + Math.random() * 100);
    }
  }
}

type ThrottleLog = Record<string, number[]>;

function readLog(): ThrottleLog {
  try {
    const log = JSON.parse(fs.readFileSync(logFile, "utf8"));
    return log && !Array.isArray(log) ? (log as ThrottleLog) : {};
  } catch {
    return {};
  }
}

/** Blocks until one more call to this route may be sent from this machine, then records it. */
export async function acquireAuthSlot(bucket: string): Promise<void> {
  for (;;) {
    const waitMs = await withLock(() => {
      const now = Date.now();
      const log = readLog();
      const recent = (log[bucket] ?? []).filter((t) => now - t < WINDOW_MS);
      if (recent.length < budgetFor(bucket)) {
        log[bucket] = [...recent, now];
        fs.writeFileSync(logFile, JSON.stringify(log));
        return 0;
      }
      return WINDOW_MS - (now - Math.min(...recent)) + SAFETY_MS;
    });
    if (waitMs <= 0) return;
    await sleep(waitMs);
  }
}

const reserved = new WeakMap<BrowserContext, Map<string, number>>();

/**
 * Takes a slot now for the context's next request to that route. Use before time-sensitive input
 * (TOTP codes), so the code does not expire while the request waits in the throttle.
 */
export async function reserveAuthSlot(context: BrowserContext, bucket: string): Promise<void> {
  await acquireAuthSlot(bucket);
  const slots = reserved.get(context) ?? new Map<string, number>();
  slots.set(bucket, (slots.get(bucket) ?? 0) + 1);
  reserved.set(context, slots);
}

/** Holds every throttled auth request the browser makes until a slot is free (or one is reserved). */
export async function installAuthThrottle(context: BrowserContext): Promise<void> {
  await context.route(
    (url) => throttleBucket(url.toString()) !== null,
    async (route) => {
      if (route.request().method() === "OPTIONS") return route.continue();
      const bucket = throttleBucket(route.request().url())!;
      const slots = reserved.get(context);
      const prepaid = slots?.get(bucket) ?? 0;
      if (prepaid > 0) slots!.set(bucket, prepaid - 1);
      else await acquireAuthSlot(bucket);
      await route.continue();
    },
  );
}
