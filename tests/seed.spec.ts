import { test } from "../src/fixtures/test";

/**
 * Starting point for the Playwright agents (planner, generator, healer): opens the app signed in
 * as admin, using the framework's own login and saved session.
 */
test.use({ role: "admin" });

test("seed", async ({ page, shell }) => {
  await page.goto("/dashboard");
  await shell.waitForReady();
});
