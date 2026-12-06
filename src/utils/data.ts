import { randomBytes } from "node:crypto";

/** Unique, sweepable prefix for anything a run creates: `e2e-<runId>-w<worker>`. */
export const RUN_ID = process.env.E2E_RUN_ID || new Date().toISOString().replace(/\D/g, "").slice(2, 12);

export function uniqueName(label: string, workerIndex = Number(process.env.TEST_WORKER_INDEX ?? 0)): string {
  return `e2e-${RUN_ID}-w${workerIndex}-${label}-${randomBytes(2).toString("hex")}`;
}

export function uniqueEmail(label = "user"): string {
  return `${uniqueName(label).toLowerCase()}@e2e.invalid`;
}

/** Meets the backend policy: 12–128 chars, mixed case, symbol, not breached, no edge spaces. */
export function strongPassword(): string {
  return `E2e!${randomBytes(9).toString("base64url")}Zq#7`;
}

export const ZERO_UUID = "00000000-0000-4000-8000-000000000000";
