import { defineConfig, devices } from "@playwright/test";
import { env } from "./src/config/env";

/**
 * Stakflo E2E — black-box suite for QA / staging.
 *   TEST_ENV=qa npx playwright test
 *   TEST_ENV=staging npx playwright test --grep @smoke
 *
 * Projects:
 *   framework — tests/framework: self-checks (TOTP, role matrix drift). No environment traffic.
 *   api      — *.api.spec.ts: HTTP-only (RBAC matrix, tenant isolation). No browser page.
 *   chrome   — UI specs in installed Google Chrome.
 * Sessions are per worker per role (see src/auth/sessions.ts), so all projects run fully parallel.
 */
export default defineConfig({
  testDir: "./tests",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  workers: env.workers,
  retries: env.retries,
  // Generous: a test (or its session fixture) may queue up to a minute for an auth-throttle slot.
  timeout: 150_000,
  expect: { timeout: 15_000 },
  outputDir: "reports/test-results",
  reporter: [
    ["list"],
    ["html", { outputFolder: "reports/html", open: "never" }],
    ["junit", { outputFile: "reports/junit.xml" }],
    ["json", { outputFile: "reports/results.json" }],
    ["./src/reporters/plane-reporter.ts"], // no-op unless PLANE_ENABLED=true (see .env.example)
  ],
  use: {
    baseURL: env.baseUrl,
    headless: env.headless,
    testIdAttribute: "data-testid",
    reducedMotion: "reduce",
    timezoneId: "Asia/Kolkata",
    locale: "en-US",
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
    ignoreHTTPSErrors: env.name !== "staging",
  },
  projects: [
    {
      // Real Google Chrome (installed browser), not Playwright's bundled Chromium.
      name: "chrome",
      testIgnore: [/.*\.api\.spec\.ts$/, /framework[\\/]/],
      use: { ...devices["Desktop Chrome"], channel: "chrome", viewport: { width: 1440, height: 900 } },
    },
    {
      name: "api",
      testMatch: /.*\.api\.spec\.ts$/,
      testIgnore: /framework[\\/]/,
    },
    // Listed last: tools such as the Playwright agents treat the first project as the default.
    { name: "framework", testMatch: /framework[\\/].*\.spec\.ts$/ },
  ],
  metadata: { environment: env.name, baseUrl: env.baseUrl, apiUrl: env.apiUrl },
});
