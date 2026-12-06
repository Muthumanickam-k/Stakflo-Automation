import { expect, test } from "@playwright/test";
import { secondsLeftInStep, totpAt } from "../../src/auth/totp";

// RFC 6238 appendix B (SHA-1), secret "12345678901234567890"; 6-digit tail of the 8-digit vectors.
const SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";

test.describe("framework: TOTP generator @framework", () => {
  for (const [seconds, code] of [
    [59, "287082"],
    [1111111109, "081804"],
    [1234567890, "005924"],
    [2000000000, "279037"],
  ] as const) {
    test(`RFC 6238 vector T=${seconds}`, () => {
      expect(totpAt(SECRET, seconds * 1000)).toBe(code);
    });
  }

  test("seconds left in the current step is within 1..30", () => {
    expect(secondsLeftInStep(59_000)).toBe(1);
    expect(secondsLeftInStep(60_000)).toBe(30);
  });
});
