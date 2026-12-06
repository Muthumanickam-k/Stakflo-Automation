import { createHmac } from "node:crypto";

const STEP_SECONDS = 30;
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32Decode(secret: string): Buffer {
  const normalized = secret.replace(/=+$/g, "").replace(/\s+/g, "").toUpperCase();
  let bits = "";
  for (const ch of normalized) {
    const value = BASE32.indexOf(ch);
    if (value < 0) throw new Error("TOTP secret is not valid base32.");
    bits += value.toString(2).padStart(5, "0");
  }
  const bytes = Buffer.alloc(Math.floor(bits.length / 8));
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(bits.slice(i * 8, i * 8 + 8), 2);
  }
  return bytes;
}

/** RFC 6238 TOTP (SHA-1, 6 digits, 30 s) — what Google2FA on the backend verifies. */
export function totpAt(secret: string, epochMs: number): string {
  const counter = Math.floor(epochMs / 1000 / STEP_SECONDS);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac("sha1", base32Decode(secret)).update(msg).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const code =
    ((digest[offset] & 0x7f) << 24) |
    (digest[offset + 1] << 16) |
    (digest[offset + 2] << 8) |
    digest[offset + 3];
  return String(code % 1_000_000).padStart(6, "0");
}

export const totpNow = (secret: string) => totpAt(secret, Date.now());

/** Code for an earlier or later time step (negative tests; the backend allows 1 step of drift). */
export const totpOffset = (secret: string, steps: number) =>
  totpAt(secret, Date.now() + steps * STEP_SECONDS * 1000);

export function secondsLeftInStep(now = Date.now()): number {
  return STEP_SECONDS - (Math.floor(now / 1000) % STEP_SECONDS);
}

/**
 * Avoids submitting a code that is about to roll over. Waits for the next step when fewer than `minSeconds` remain.
 */
export async function freshTotp(secret: string, minSeconds = 5): Promise<string> {
  const left = secondsLeftInStep();
  if (left < minSeconds) {
    await new Promise((resolve) => setTimeout(resolve, left * 1000 + 250));
  }
  return totpNow(secret);
}
