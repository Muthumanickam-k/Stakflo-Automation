import { expect, test } from "../../src/fixtures/policy";
import { dashboardSummary, PolicyOverviewPage, STAT_CARDS } from "../../src/pages/policy/PolicyOverviewPage";

/** The Overview tab: status cards, charts and the tabs. The API (/policy-dashboard) is the oracle for the numbers. */
test.describe("Policy overview @policy", () => {
  // API reads come before page.goto: they race the app's token refresh otherwise.
  const readSummary = async (policies: { api: { get: (p: string) => Promise<{ ok: boolean; status: number; data?: unknown }> } }) => {
    const res = await policies.api.get("/policy-dashboard");
    expect(res.ok, `GET /policy-dashboard -> ${res.status}`).toBe(true);
    return dashboardSummary(res.data);
  };

  test("POL-050 the status cards show the counts of the dashboard API @p0 @smoke", async ({ page, policies }) => {
    const summary = await readSummary(policies);
    const overview = await new PolicyOverviewPage(page).open();
    for (const { label, summary: key } of STAT_CARDS) {
      expect.soft(await overview.count(label), `${label} card`).toBe(summary[key] ?? 0);
    }
  });

  test("POL-051 each status card opens All Policies filtered by that status @p1", async ({ page }) => {
    const overview = await new PolicyOverviewPage(page).open();
    for (const { label, key } of STAT_CARDS) {
      await overview.open();
      await overview.card(label).click();
      const expected = key === "total" ? /\/policies\/all-policies(\?.*)?$/ : new RegExp(`/policies/all-policies\\?.*status=${key}`);
      await expect(page, `${label} card`).toHaveURL(expected);
    }
  });

  test("POL-052 the chart cards are shown and the status donut adds up @p1", async ({ page }) => {
    const overview = await new PolicyOverviewPage(page).open();
    for (const title of ["Policy Status", "Approval Workflow", "Acceptance Rate", "Framework Coverage", "Workforce Assignment"]) {
      await expect.soft(overview.chart(title), title).toBeVisible();
    }
    // Donut: the centre number is the sum of the legend values ("Name: value").
    const donut = overview.chart("Policy Status");
    const legend = await donut.getByText(/^[^:]+: \d+$/).allTextContents();
    const sum = legend.reduce((total, text) => total + Number(text.split(":").pop()), 0);
    expect(legend.length, "the donut has a legend").toBeGreaterThan(0);
    await expect(donut.getByText(String(sum), { exact: true }).first(), "centre total = sum of legend").toBeVisible();
  });

  test("POL-053 the tabs switch between Overview, All Policies, Policy Library and My Approvals @p1", async ({ page }) => {
    const overview = await new PolicyOverviewPage(page).open();
    await expect(overview.tab("Overview")).toHaveAttribute("aria-selected", "true");
    for (const [name, path] of [
      ["All Policies", "/policies/all-policies"],
      ["Policy Library", "/policies/library"],
      ["My Approvals", "/policies/my-approvals"],
      ["Overview", "/policies/overview"],
    ] as const) {
      await overview.tab(name).click();
      await expect(page, name).toHaveURL(new RegExp(`${path}(\\?.*)?$`));
      await expect(overview.tab(name), name).toHaveAttribute("aria-selected", "true");
    }
  });

  test("POL-054 a new policy raises the Policies count on the overview @p0 @slow", async ({ page, policies, importPolicy }) => {
    test.setTimeout(12 * 60_000);
    const before = (await readSummary(policies)).total ?? 0;
    await importPolicy();
    const after = (await readSummary(policies)).total ?? 0;
    expect(after, "dashboard total after the import").toBe(before + 1);

    const overview = await new PolicyOverviewPage(page).open();
    expect(await overview.count("Policies"), "Policies card after the import").toBe(after);
  });
});
