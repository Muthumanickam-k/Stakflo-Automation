import type { Page } from "@playwright/test";
import { canView, FEATURES, MATRIX_ROLES, type MatrixRole } from "../../src/data/rbac-matrix";
import { expect, test } from "../../src/fixtures/test";
import type { AppShell } from "../../src/pages";

/**
 * RBAC-UI / RBAC-URL — one test per role; each feature is a step with soft assertions, so a
 * single run lists every mismatch ("viewer: /users should be blocked") without one test per cell.
 *   allowed -> direct navigation renders the page (no 403);
 *   denied  -> direct navigation renders 403 and the top-level sidebar entry is absent.
 * The sidebar is only asserted for denials: visibility also depends on role lists.
 */

/** Navigates and waits until permissions are loaded, so a transient 403 is never mistaken for the result. */
async function openSettled(page: Page, shell: AppShell, route: string): Promise<void> {
  const me = page
    .waitForResponse((r) => new URL(r.url()).pathname.endsWith("/me"), { timeout: 20_000 })
    .catch(() => null);
  await page.goto(route);
  await me;
  await shell.waitForReady();
}

const UI_ROLES = MATRIX_ROLES.filter((r): r is Exclude<MatrixRole, "external_auditor"> => r !== "external_auditor");

for (const role of UI_ROLES) {
  test.describe(() => {
    test.use({ role });

    test(`RBAC-UI ${role}: page access matches the role matrix @rbac @p0`, async ({ page, shell }) => {
      test.setTimeout(FEATURES.length * 20_000);

      for (const feature of FEATURES) {
        const allowed = canView(role, feature);
        await test.step(`${feature.route} ${allowed ? "reachable" : "blocked"}`, async () => {
          await openSettled(page, shell, feature.route);
          await expect.soft(page, `${feature.route}: bounced to login`).not.toHaveURL(/\/login/);
          if (allowed) {
            await expect.soft(shell.unauthorized, `${feature.route} should be reachable`).toHaveCount(0);
          } else {
            await expect.soft(shell.unauthorized, `${feature.route} should be blocked`).toBeVisible();
            if (feature.sidebarLabel) {
              await expect.soft(shell.navItem(feature.sidebarLabel), `sidebar "${feature.sidebarLabel}" should be hidden`).toHaveCount(0);
            }
          }
        });
      }
    });
  });
}
