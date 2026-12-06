import type { Page, Route } from "@playwright/test";
import { expect, test } from "../../src/fixtures/test";

/**
 * SYS: HTTP failure handling (src/service/service.tsx interceptors). A failing page-level GET
 * replaces the page with an error page; writes and background calls only toast.
 * Backend failures are simulated with page.route — no real outage needed.
 */
test.use({ role: "admin" });

/** Fails the dashboard's data request (GET /api/dashboard/frameworks, XHR only). */
async function failDashboardApi(page: Page, handler: (route: Route) => Promise<void>) {
  await page.route(/\/dashboard\/frameworks(\?|$)/, async (route) => {
    if (["xhr", "fetch"].includes(route.request().resourceType())) return handler(route);
    return route.continue();
  });
}

// Titles from src/pages/errorpage/*. The error page is rendered in place (HttpErrorPageHost).
const cases: { status: 500 | 502 | 503 | 504; title: string }[] = [
  { status: 500, title: "Internal Server Error" },
  { status: 502, title: "Bad Gateway" },
  { status: 503, title: "We’re Under Maintenance" },
  { status: 504, title: "Gateway Timeout" },
];

test("SYS-5XX page-level GET failures show the matching error page @p2 @negative", async ({ page }) => {
  for (const c of cases) {
    await test.step(`HTTP ${c.status} -> "${c.title}"`, async () => {
      await page.unrouteAll({ behavior: "ignoreErrors" });
      await failDashboardApi(page, (route) =>
        route.fulfill({ status: c.status, contentType: "application/json", body: JSON.stringify({ success: false, message: "e2e simulated failure" }) }),
      );
      await page.goto("/dashboard");
      await expect.soft(page.getByText(c.title, { exact: true }).first(), `${c.status} page`).toBeVisible();
      await expect.soft(page, `${c.status} must not log the user out`).not.toHaveURL(/\/login/);
    });
  }
});

test("SYS-NET network failure on a page request does not crash the app @p2 @negative", async ({ page, shell }) => {
  await failDashboardApi(page, (route) => route.abort("internetdisconnected"));
  await page.goto("/dashboard");
  // The shell (sidebar) still renders; the user is not logged out.
  await shell.waitForReady();
  await expect(page).not.toHaveURL(/\/login/);
});

test("SYS-404 unknown route shows the not-found page @p2", async ({ page }) => {
  await page.goto(`/this-route-does-not-exist-${Date.now()}`);
  await expect(page.getByText("Page Not Found", { exact: true }).first()).toBeVisible();
});
