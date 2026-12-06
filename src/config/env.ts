import * as dotenv from "dotenv";
import * as fs from "node:fs";
import * as path from "node:path";

/** Supported targets. Automation runs against QA and staging only (full CRUD). */
export type TestEnvName = "qa" | "staging" | "local";

const ROOT = path.resolve(__dirname, "..", "..");

function loadEnvFiles(): TestEnvName {
  const name = (process.env.TEST_ENV || "qa").trim().toLowerCase() as TestEnvName;
  if (!["qa", "staging", "local"].includes(name)) {
    throw new Error(`TEST_ENV must be qa, staging or local (got "${name}").`);
  }
  // Real environment variables (CI secrets) win; the env-specific file wins over the shared one.
  for (const file of [`.env.${name}`, ".env"]) {
    const full = path.join(ROOT, file);
    if (fs.existsSync(full)) dotenv.config({ path: full, override: false });
  }
  return name;
}

const envName = loadEnvFiles();

function required(key: string): string {
  const value = process.env[key]?.trim();
  if (!value) {
    throw new Error(
      `Missing ${key}. Set it in .env.${envName} (see .env.example) or in the CI environment.`,
    );
  }
  return value;
}

function optional(key: string, fallback = ""): string {
  return process.env[key]?.trim() || fallback;
}

function int(key: string, fallback: number): number {
  const n = Number.parseInt(optional(key), 10);
  return Number.isFinite(n) ? n : fallback;
}

function bool(key: string, fallback: boolean): boolean {
  const v = optional(key).toLowerCase();
  if (!v) return fallback;
  return ["1", "true", "yes", "on"].includes(v);
}

const trimSlash = (url: string) => url.replace(/\/+$/, "");

export const env = {
  name: envName,
  root: ROOT,
  baseUrl: trimSlash(required("BASE_URL")),
  /** Backend API base including the `/api` segment (same as the SPA's VITE_BACKEND_BASE_URL). */
  apiUrl: trimSlash(required("API_URL")),
  orgDomain: required("ORG_DOMAIN"),
  orgBDomain: optional("ORG_B_DOMAIN"),
  /** Machine-wide budget for throttled auth calls (see src/auth/authThrottle.ts). */
  authCallsPerMinute: Math.max(1, int("AUTH_CALLS_PER_MINUTE", int("MFA_LOGINS_PER_MINUTE", 10))),
  workers: int("WORKERS", 4),
  retries: int("RETRIES", 1),
  headless: bool("HEADLESS", true),
  disableAnimations: bool("DISABLE_ANIMATIONS", true),
  authDir: path.join(ROOT, ".auth", envName),
} as const;
