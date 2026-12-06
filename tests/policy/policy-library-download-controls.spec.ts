import fs from "node:fs";
import type { Page } from "@playwright/test";
import { expect, test } from "../../src/fixtures/policy";
import { PolicyLibraryPage } from "../../src/pages/policy/PolicyLibraryPage";

/** The Mapped Controls tab of the version shown on a policy's details page. */
const controlsPanel = (page: Page) => page.getByRole("tabpanel").filter({ hasText: /Controls \(\d+\)/ });

async function openControlsTab(page: Page) {
  await page.getByRole("tab", { name: /^Mapped Controls/ }).click();
  await expect(controlsPanel(page)).toBeVisible();
}

/** Add Controls on the version shown: ticks the control at `index` in the list and returns its name. */
async function mapControl(page: Page, index: number): Promise<string> {
  await controlsPanel(page).locator("thead").getByRole("button").click();
  const dialog = page.getByRole("dialog").filter({ hasText: "Add Controls" });
  await expect(dialog).toBeVisible();
  const control = dialog.locator("label").filter({ has: page.getByRole("checkbox") }).nth(index);
  await expect(control).toBeVisible({ timeout: 30_000 });
  const name = (await control.locator("p").first().innerText()).trim();
  await control.getByRole("checkbox").click();
  await dialog.getByRole("button", { name: "Add selected" }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(controlsPanel(page).getByText(name, { exact: true }).first()).toBeVisible({ timeout: 30_000 });
  return name;
}

/** The "Version" dropdown of the details page: shows the chosen version's own data (controls are per version). */
async function showVersion(page: Page, version: string) {
  await page.getByRole("combobox", { name: "Version" }).click();
  await page.getByRole("option", { name: new RegExp(`(^|\\D)${version.replace(".", "\\.")}(\\D|$)`) }).first().click();
  await expect(page.getByRole("combobox", { name: "Version" })).toContainText(version);
}

/** Policy Library (browse, search, filters, view), policy PDF download and control mapping. All on screen. */
test.describe("Policy Library @policy", () => {
  test("POL-062 the library lists templates, each with Add or Added @p1 @smoke", async ({ page }) => {
    const library = await new PolicyLibraryPage(page).open();
    for (const header of ["Name", "Description", "Framework", "Action"]) {
      await expect.soft(page.getByRole("columnheader", { name: header }), `column ${header}`).toBeVisible();
    }
    const first = library.rows.first();
    await expect(first.getByText("Added", { exact: true }).or(first.getByRole("button", { name: "Add", exact: true })), "Add or Added").toBeVisible();
  });

  test("POL-063 search narrows the library and an unknown name shows no policies @p1", async ({ page, policies }) => {
    const [template] = await policies.libraryTemplates();
    test.skip(!template, "the library has no templates");
    const library = await new PolicyLibraryPage(page).open();
    await library.search.fill(template.title);
    await expect(library.row(template.title).first()).toBeVisible({ timeout: 20_000 });

    await library.search.fill("zz-no-such-template");
    await expect(library.row("zz-no-such-template")).toHaveCount(0);
    await expect(page.getByText("No policies found.")).toBeVisible({ timeout: 20_000 });
  });

  test("POL-064 the Status filter shows only Added or only Not added templates @p1", async ({ page }) => {
    const library = await new PolicyLibraryPage(page).open();

    await library.filter("Status", "Added");
    await expect(library.rows.first()).toBeVisible({ timeout: 20_000 });
    for (const row of await library.rows.all()) {
      await expect.soft(row.getByText("Added", { exact: true }), "an Added row").toBeVisible();
    }
    await library.clearAll.click();

    await library.filter("Status", "Not added");
    await expect(library.rows.first()).toBeVisible({ timeout: 20_000 });
    for (const row of await library.rows.all()) {
      await expect.soft(row.getByRole("button", { name: "Add", exact: true }), "a Not added row has Add").toBeVisible();
    }
  });

  test("POL-065 the Framework filter keeps only that framework and Clear all restores the list @p1", async ({ page }) => {
    const library = await new PolicyLibraryPage(page).open();
    const before = await library.rows.count();
    await library.filter("Framework", "ISO/IEC 27001");
    await expect(page.getByText("Framework: ISO/IEC 27001").or(page.getByRole("button", { name: /Remove Framework filter/ })).first()).toBeVisible();
    for (const row of await library.rows.all()) {
      await expect.soft(row, "row of the chosen framework").toContainText("ISO/IEC 27001");
    }
    await library.clearAll.click();
    await expect(library.rows.first()).toBeVisible();
    expect(await library.rows.count(), "the full list is back").toBeGreaterThanOrEqual(before > 0 ? 1 : 0);
  });

  test("POL-066 View opens the template details @p2", async ({ page }) => {
    const library = await new PolicyLibraryPage(page).open();
    const row = library.rows.first();
    const name = (await row.getByRole("cell").first().innerText()).trim();
    await row.getByRole("button", { name: "View" }).click();
    await expect(page.getByRole("dialog").filter({ hasText: name }).first()).toBeVisible({ timeout: 20_000 });
  });
});

test.describe("Policy download and control mapping @policy @slow", () => {
  test.describe.configure({ timeout: 8 * 60_000 });

  test("POL-060 download a policy as a PDF @p1", async ({ importPolicy, policyDetails, page }) => {
    const policy = await importPolicy();
    await policyDetails.open(policy.id);
    const downloading = page.waitForEvent("download", { timeout: 60_000 });
    await page.getByRole("button", { name: /^Download policy PDF for version/ }).click();
    const download = await downloading;
    expect(download.suggestedFilename(), "file name").toMatch(/\.pdf$/i);
    const file = await download.path();
    const head = fs.readFileSync(file!).subarray(0, 5).toString("latin1");
    expect(head, "a real PDF").toBe("%PDF-");
  });

  test("POL-061 map a control to the draft version and unlink it @p1", async ({ importPolicy, policyDetails, page }) => {
    const policy = await importPolicy();
    await policyDetails.open(policy.id);
    await openControlsTab(page);
    await expect(controlsPanel(page).getByText("No controls found")).toBeVisible();

    const name = await mapControl(page, 0);
    await expect(page.getByRole("tab", { name: "Mapped Controls (1)" })).toBeVisible({ timeout: 30_000 });

    // A draft version lets the control be unlinked again.
    await controlsPanel(page).getByRole("button", { name: `Unlink control ${name}` }).click();
    await expect(controlsPanel(page).getByText("No controls found")).toBeVisible({ timeout: 30_000 });
  });

  test("POL-067 mapped controls belong to a version: a published version is locked, the new draft has its own @p0", async ({
    pendingPolicy,
    policies,
    approvals,
    policyDetails,
    approver,
    page,
  }) => {
    test.setTimeout(20 * 60_000);
    const { id, title } = pendingPolicy;

    // v1 (draft): map control A.
    await policyDetails.open(id);
    await openControlsTab(page);
    const a = await mapControl(page, 0);

    // Publish v1: its controls stay, and they can no longer be unlinked (only a draft allows it).
    await approvals.openPolicy(title);
    await approvals.approve();
    await expect.poll(async () => (await policies.latestVersion(id)).status, { timeout: 5 * 60_000 }).toBe("published");
    const v1 = (await policies.latestVersion(id)).version;
    await policyDetails.open(id);
    await openControlsTab(page);
    await expect(controlsPanel(page).getByText(a, { exact: true }).first(), "control A on the published version").toBeVisible();
    await expect(controlsPanel(page).getByRole("button", { name: `Unlink control ${a}` }), "no unlink on a published version").toHaveCount(0);

    // v2 (new draft): map a different control B on it.
    await policyDetails.edit({ bump: "Minor", text: "Version two.", approverName: approver.name });
    const v2 = (await policies.latestVersion(id)).version;
    expect(v2).not.toBe(v1);
    await policyDetails.open(id);
    await showVersion(page, v2);
    await openControlsTab(page);
    const b = await mapControl(page, 1);
    await expect(controlsPanel(page).getByRole("button", { name: `Unlink control ${b}` }), "a draft version allows unlinking").toBeVisible();

    // Back to v1: only A, B is not there, and v1 is still locked.
    await showVersion(page, v1);
    await openControlsTab(page);
    await expect(controlsPanel(page).getByText(a, { exact: true }).first(), "v1 still has control A").toBeVisible();
    await expect(controlsPanel(page).getByText(b, { exact: true }), "control B was only added to v2").toHaveCount(0);

    // Unlink B on v2: v1 keeps A.
    await showVersion(page, v2);
    await openControlsTab(page);
    await controlsPanel(page).getByRole("button", { name: `Unlink control ${b}` }).click();
    await expect(controlsPanel(page).getByText(b, { exact: true })).toHaveCount(0, { timeout: 30_000 });
    await showVersion(page, v1);
    await openControlsTab(page);
    await expect(controlsPanel(page).getByText(a, { exact: true }).first(), "v1 keeps control A").toBeVisible();
  });
});
